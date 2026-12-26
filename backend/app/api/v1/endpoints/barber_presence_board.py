"""Attendance board reads: absence-today, current board, employee detail,
month register, earliest-date and history. Mounted via barber_presence_core."""

from app.api.deps import require_any_staff, require_cashier_manager_owner
from app.api.v1.endpoints.barber_presence_common import (
    _earliest_attendance_date,
    _require_employee_scope,
    _work_days_by_employee,
)
from app.core.clock import salon_day_bounds_utc, salon_now, utc_to_salon_naive
from app.core.working_hours import current_window, day_key, normalize_working_hours
from app.models.business_settings import BusinessSettings
from app.models.employee import Employee
from app.models.employee_presence_log import AttendancePenalty, EmployeePresenceLog
from app.models.employee_time_off import EmployeeTimeOff
from app.models.leave_request import LeaveRequest
from app.services.absence_service import _hire_date
from app.services.attendance_service import (
    compute_absence_today,
    get_employee_status as _get_employee_status,
    get_employees_status as _get_employees_status,
    month_is_locked,
)

from datetime import datetime, timedelta, date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.models.user import User

router = APIRouter(prefix="/barber-presence", tags=["Attendance"])

@router.get("/absence-today")
def absence_today(db: Session = Depends(get_db), current_user: User = Depends(require_any_staff)):
    """Live absence view for the TODAY tab.

    Computation lives in `attendance_service.compute_absence_today`,
    shared with the scheduler's end-of-day absence digest so the screen
    and the notification can never disagree.
    """
    return compute_absence_today(db)


@router.get("/month-register")
def month_register(
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Per-day attendance register for the archive month view.

    For every day of the requested month (up to today) the endpoint reports
    scheduled staff, who punched, who was late, who was on leave and who was
    absent — with punch times and penalty impact per employee. Days where the
    salon is closed and days in the future are returned as closed/placeholder
    rows so the calendar renders a full month grid.
    """
    import calendar as _calendar

    today = salon_now().date()
    days_in_month = _calendar.monthrange(year, month)[1]
    settings = db.query(BusinessSettings).first()
    wh = normalize_working_hours(getattr(settings, "working_hours", None)) if settings and settings.working_hours else {}
    closed_keys = {k for k, v in wh.items() if v and v.get("is_open") is False}

    # `created_at` is stored naive UTC; the salon's month opens and closes at
    # salon midnights (21:00/22:00 UTC). Filtering with naive salon datetimes
    # shifted the window by the offset and dropped edge-of-month punches.
    month_start_utc = salon_day_bounds_utc(date(year, month, 1))[0]
    month_end_utc = salon_day_bounds_utc(date(year, month, days_in_month) + timedelta(days=1))[0]

    punches = (
        db.query(EmployeePresenceLog)
        .filter(EmployeePresenceLog.created_at >= month_start_utc, EmployeePresenceLog.created_at < month_end_utc)
        .all()
    )
    # Bucket once by the *salon* day each punch belongs to. created_at.date()
    # is the UTC day: a 01:00 Cairo check-in is still yesterday in UTC and
    # used to land on the wrong register row (and read as an absence).
    punches_by_day: dict[date, dict[int, list[EmployeePresenceLog]]] = {}
    for p in punches:
        punches_by_day.setdefault(utc_to_salon_naive(p.created_at).date(), {}).setdefault(
            p.employee_id, []
        ).append(p)
    penalties = (
        db.query(AttendancePenalty)
        .filter(AttendancePenalty.date >= date(year, month, 1), AttendancePenalty.date <= date(year, month, days_in_month))
        .all()
    )
    penalty_map: dict[tuple[int, date], "AttendancePenalty"] = {
        (p.employee_id, p.date): p for p in penalties
    }

    # Time-off (admin-recorded single days) and approved HR leaves both put a
    # person out of the salon that day — neither counts as absence.
    time_offs = (
        db.query(EmployeeTimeOff)
        .filter(EmployeeTimeOff.off_date >= date(year, month, 1), EmployeeTimeOff.off_date <= date(year, month, days_in_month))
        .all()
    )
    leave_days: set[tuple[int, date]] = {(r.employee_id, r.off_date) for r in time_offs}
    for lr in (
        db.query(LeaveRequest)
        .filter(
            LeaveRequest.status == "approved",
            LeaveRequest.start_date <= date(year, month, days_in_month),
            LeaveRequest.end_date >= date(year, month, 1),
        )
        .all()
    ):
        cursor = max(lr.start_date, date(year, month, 1))
        last = min(lr.end_date, date(year, month, days_in_month))
        while cursor <= last:
            leave_days.add((lr.employee_id, cursor))
            cursor += timedelta(days=1)

    employees = db.query(Employee).filter(Employee.is_active == True).all()
    # Hoisted out of the day loop: the register used to re-ask the schedule
    # table (and hire date) for every employee on every day of the month —
    # hundreds of queries for one month view. One bulk load serves all days.
    hire_by_emp = {emp.id: _hire_date(emp) for emp in employees}
    work_days_by_emp = _work_days_by_employee(db, employees)
    employees = [e for e in employees if (hire_by_emp[e.id] or date(1900, 1, 1)) <= date(year, month, days_in_month)]

    days = []
    totals = {"present": 0, "absent": 0, "late": 0, "leave": 0, "penalty_amount": 0.0}
    for day in range(1, days_in_month + 1):
        d = date(year, month, day)
        if d > today:
            days.append({
                "date": d.isoformat(), "weekday": d.weekday(),
                "closed": True, "future": True,
                "present": 0, "absent": 0, "late": 0, "leave": 0, "scheduled": 0,
                "penalty_amount": 0.0, "rows": [],
            })
            continue

        closed = day_key(d) in closed_keys
        day_punches = punches_by_day.get(d, {})

        rows = []
        counts = {"present": 0, "absent": 0, "late": 0, "leave": 0, "scheduled": 0}
        day_penalty_total = 0.0
        for emp in employees:
            if d.weekday() not in work_days_by_emp[emp.id]:
                continue
            hire = hire_by_emp[emp.id]
            if hire and d < hire:
                continue
            counts["scheduled"] += 1
            pen = penalty_map.get((emp.id, d))
            pen_amount = float(pen.penalty_amount or 0) if pen else 0.0
            day_penalty_total += pen_amount
            if (emp.id, d) in leave_days:
                counts["leave"] += 1
                rows.append({
                    "employee_id": emp.id,
                    "employee_name": emp.full_name,
                    "state": "leave",
                    "in_time": None, "out_time": None,
                    "late_minutes": 0, "penalty_amount": 0.0,
                })
                continue
            logs = day_punches.get(emp.id)
            if not logs:
                counts["absent"] += 1
                rows.append({
                    "employee_id": emp.id,
                    "employee_name": emp.full_name,
                    "state": "absent",
                    "in_time": None, "out_time": None,
                    "late_minutes": int(pen.late_minutes or 0) if pen else 0,
                    "penalty_amount": pen_amount,
                })
                continue
            ins = [p for p in logs if p.status == "in"]
            outs = [p for p in logs if p.status == "out"]
            first_in = min((p.created_at for p in ins), default=None) if ins else None
            last_out = max((p.created_at for p in outs), default=None) if outs else None
            late_min = sum(int(p.late_minutes or 0) for p in ins)
            if late_min:
                counts["late"] += 1
            counts["present"] += 1
            rows.append({
                "employee_id": emp.id,
                "employee_name": emp.full_name,
                "state": "late" if late_min else "present",
                "in_time": first_in.isoformat() if first_in else None,
                "out_time": last_out.isoformat() if last_out else None,
                "late_minutes": late_min,
                "penalty_amount": pen_amount,
            })

        days.append({
            "date": d.isoformat(), "weekday": d.weekday(),
            "closed": closed, "future": False,
            **counts,
            "penalty_amount": round(day_penalty_total, 2),
            "rows": rows,
        })
        for k in ("present", "absent", "late", "leave"):
            totals[k] += counts[k]
        totals["penalty_amount"] += day_penalty_total

    totals["penalty_amount"] = round(totals["penalty_amount"], 2)
    earliest = _earliest_attendance_date(db)
    return {
        "year": year,
        "month": month,
        "generated_at": salon_now().isoformat(),
        "month_locked": month_is_locked(db, date(year, month, 1)),
        "earliest_date": earliest.isoformat() if earliest else None,
        "days": days,
        "totals": totals,
    }


@router.get("/earliest-date")
def get_earliest_attendance_date(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """First salon day with recorded attendance — the month navigators'
    lower bound in the calendar and archive register."""
    earliest = _earliest_attendance_date(db)
    return {"earliest_date": earliest.isoformat() if earliest else None}


@router.get("/current")
def get_current_presence(db: Session = Depends(get_db), current_user: User = Depends(require_any_staff)):
    """Get all employees with their current status today.

    One bulk query for the whole board: the per-employee loop used to run
    get_employee_status (2+ queries) for every active employee on every
    refresh — and the attendance page refetches on every punch.
    """
    employees = db.query(Employee).filter(Employee.is_active == True).all()
    statuses = _get_employees_status(db, [emp.id for emp in employees])
    result = []

    for emp in employees:
        emp_status = statuses[emp.id]
        result.append({
            "employee_id": emp.id,
            "employee_name": emp.full_name,
            "current_status": emp_status["current_status"],
            "last_log": emp_status["last_log"],
            # Full ordered today-logs: the Today timeline renders the day's
            # punch stream from these (already computed by the summarizer).
            "logs_today": emp_status["logs_today"],
            "total_worked_hours": emp_status["total_worked_hours"],
            "total_worked_minutes": emp_status["total_worked_minutes"],
            "is_late": emp_status["is_late"],
            "late_reason": emp_status["late_reason"],
        })
    
    return result


@router.get("/employee/{employee_id}")
def get_employee_details(employee_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_any_staff)):
    """Get detailed status for a specific employee."""
    # require_any_staff alone let any barber read any colleague's presence
    # detail (including phone). Barbers are scoped to themselves; the roles
    # that manage staff day-to-day see everyone.
    _require_employee_scope(current_user, employee_id)
    emp = db.query(Employee).filter(Employee.id == employee_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")
    
    status = _get_employee_status(db, employee_id)
    
    # Calculate remaining shift time
    remaining_shift = None
    settings = db.query(BusinessSettings).first()
    if settings and settings.working_hours:
        now = salon_now()
        hours = normalize_working_hours(settings.working_hours)
        window = current_window(hours, now)
        if window:
            closes_at = window[2]
            diff = int((closes_at - now).total_seconds() / 60)
            if diff > 0:
                h, m = divmod(diff, 60)
                remaining_shift = f"{h}س {m}د"
            else:
                remaining_shift = "انتهت"
    
    return {
        "employee": {
            "id": emp.id,
            "full_name": emp.full_name,
            "job_title": emp.job_title,
            "phone": emp.phone_primary,
        },
        "remaining_shift_time": remaining_shift,
        **status,
    }


@router.get("/history")
def get_attendance_history(
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    employee_id: Optional[int] = Query(None),
    limit: int = Query(2000, ge=1, le=20000),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Historical attendance logs for the archive, calendar and monthly views.

    The screen used to build all three of those tabs from `/current`, which
    returns only *today's* logs — the archive ignored its date filter, the
    calendar showed empty days, and the monthly analytics showed today's data
    labelled as a month. This endpoint answers with the requested window.
    """
    query = db.query(EmployeePresenceLog).options(joinedload(EmployeePresenceLog.employee))
    # Salon-day bounds in the column's UTC terms (same convention as
    # month-register): naive salon midnights shifted the window by the UTC
    # offset and dropped the first/last hours of the requested days.
    if start_date:
        query = query.filter(
            EmployeePresenceLog.created_at >= salon_day_bounds_utc(start_date)[0]
        )
    if end_date:
        query = query.filter(
            EmployeePresenceLog.created_at < salon_day_bounds_utc(end_date + timedelta(days=1))[0]
        )
    if employee_id:
        query = query.filter(EmployeePresenceLog.employee_id == employee_id)

    logs = query.order_by(EmployeePresenceLog.created_at.desc()).limit(limit).all()

    return [
        {
            "id": log.id,
            "employee_id": log.employee_id,
            "employee_name": log.employee.full_name if log.employee else "موظف غير معروف",
            "status": log.status,
            "is_late": bool(log.is_late),
            "late_minutes": min(int(log.late_minutes or 0), 120),  # cap absurd values (e.g. 616 min) at 2h
            "late_reason": log.late_reason,
            "source": log.source,
            "created_at": log.created_at.isoformat() if log.created_at else None,
        }
        for log in logs
    ]
