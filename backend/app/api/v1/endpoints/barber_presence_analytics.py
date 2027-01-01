"""Analytics aggregates and the working-hours/late-policy settings endpoints.
Mounted via barber_presence_core."""

from app.api.deps import require_any_staff, require_cashier_manager_owner, require_working_hours_editor
from app.api.v1.endpoints.barber_presence_common import _working_hours_diff
from app.core.clock import salon_day_bounds_utc, salon_now, utc_to_salon_naive
from app.core.config import settings as app_settings
from app.core.rate_limit import rate_limit
from app.core.security import get_password_hash
from app.core.working_hours import (
    WorkingHoursError,
    normalize_working_hours,
    validate_working_hours,
)
from app.models.business_settings import BusinessSettings
from app.models.employee import Employee
from app.models.employee_presence_log import AttendancePenalty, EmployeePresenceLog
from app.schemas.attendance import WorkingHoursUpdateRequest
from app.services.activity_log_service import log_activity
from app.services.attendance_service import attendance_policy as _attendance_policy
from sqlalchemy import func

from datetime import datetime, timedelta, date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.models.user import User

router = APIRouter(prefix="/barber-presence", tags=["Attendance"])

@router.get("/analytics")
def get_analytics(
    year_month: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Get attendance analytics for a specific month.

    Phase 2 fix: replaced N+1 (one query per employee) with a single
    bulk query + Python-side grouping. With 100 employees this goes
    from 101 queries to 1.
    """
    if not year_month:
        year_month = salon_now().strftime("%Y-%m")

    year, month = map(int, year_month.split("-"))

    employees = db.query(Employee).filter(Employee.is_active == True).all()
    employee_map = {emp.id: emp for emp in employees}

    # Salon-month window in the column's UTC terms. extract() on the UTC
    # column split the month at UTC midnight — hours away from the salon's
    # own midnight — misattributing edge punches to the neighbouring month.
    first_day = date(year, month, 1)
    next_month = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
    window_start = salon_day_bounds_utc(first_day)[0]
    window_end = salon_day_bounds_utc(next_month)[0]
    all_logs = (
        db.query(EmployeePresenceLog)
        .filter(EmployeePresenceLog.created_at >= window_start)
        .filter(EmployeePresenceLog.created_at < window_end)
        .order_by(EmployeePresenceLog.created_at.asc())
        .all()
    )

    logs_by_emp: dict[int, list[EmployeePresenceLog]] = {}
    for log in all_logs:
        logs_by_emp.setdefault(log.employee_id, []).append(log)

    # Penalty money comes from the ledger — the same AttendancePenalty rows
    # payroll deducts — not minutes × rate recomputed here. Recomputing
    # ignored PIN-edited amounts and waivers, so this report disagreed
    # with the penalties tab and with payroll on the same screen.
    penalty_sums: dict[int, float] = {}
    for pen_emp_id, pen_total in (
        db.query(AttendancePenalty.employee_id, func.sum(AttendancePenalty.penalty_amount))
        .filter(AttendancePenalty.date >= first_day)
        .filter(AttendancePenalty.date < next_month)
        .filter(AttendancePenalty.is_excused.is_(False))
        .group_by(AttendancePenalty.employee_id)
        .all()
    ):
        penalty_sums[pen_emp_id] = float(pen_total or 0)

    analytics = []

    for emp_id, emp in employee_map.items():
        logs = logs_by_emp.get(emp_id, [])

        # Calculate stats
        work_days = set()
        total_work_minutes = 0
        late_count = 0
        total_late_minutes = 0

        daily_logs = {}
        for log in logs:
            # Salon day, not the UTC date (see month_register).
            day_key = utc_to_salon_naive(log.created_at).strftime("%Y-%m-%d")
            if day_key not in daily_logs:
                daily_logs[day_key] = []
                work_days.add(day_key)
            daily_logs[day_key].append(log)

        for day, day_logs in daily_logs.items():
            session_start = None
            day_minutes = 0
            for log in day_logs:
                if log.status == "in":
                    session_start = log.created_at
                    if log.is_late:
                        late_count += 1
                        total_late_minutes += log.late_minutes
                elif log.status == "out" and session_start:
                    day_minutes += (log.created_at - session_start).total_seconds() / 60
                    session_start = None
            total_work_minutes += day_minutes

        avg_daily = (total_work_minutes / len(work_days)) if work_days else 0

        analytics.append({
            "employee_id": emp.id,
            "employee_name": emp.full_name,
            "work_days": len(work_days),
            "total_work_hours": round(total_work_minutes / 60, 1),
            "total_work_minutes": round(total_work_minutes),
            "late_count": late_count,
            "total_late_minutes": total_late_minutes,
            "avg_daily_hours": round(avg_daily / 60, 1),
            "penalty_amount": round(penalty_sums.get(emp.id, 0.0), 2),
        })

    return {
        "year_month": year_month,
        "employee_count": len(analytics),
        "total_work_hours": sum(a["total_work_hours"] for a in analytics),
        "total_late_count": sum(a["late_count"] for a in analytics),
        "total_penalties": sum(a["penalty_amount"] for a in analytics),
        "employees": analytics,
    }


@router.get("/working-hours")
def get_working_hours(db: Session = Depends(get_db), current_user: User = Depends(require_any_staff)):
    settings = db.query(BusinessSettings).first()
    policy = _attendance_policy(db)
    return {
        "working_hours": normalize_working_hours(settings.working_hours if settings else None),
        # The attendance screen needs the same policy numbers the engine uses —
        # the payroll view used to hardcode 2 EGP/minute while the backend
        # applied 0.5, so the monthly view and /analytics disagreed 4x.
        "late_threshold_minutes": policy["late_threshold_minutes"],
        "late_penalty_per_minute": policy["late_penalty_per_minute"],
        "auto_penalty_enabled": policy["auto_penalty_enabled"],
        # Hash only; the PIN itself is never returned anywhere.
        "penalty_cancel_pin_configured": bool(settings and settings.penalty_cancel_pin_hash),
    }


@router.post(
    "/working-hours",
    dependencies=[
        Depends(
            rate_limit(
                "working_hours_write",
                max_requests=app_settings.SETTINGS_WRITE_RATE_LIMIT_MAX_REQUESTS,
                window_seconds=app_settings.RATE_LIMIT_WINDOW_SECONDS,
            )
        )
    ],
)
def update_working_hours(
    payload: WorkingHoursUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_working_hours_editor),
):
    try:
        validated = validate_working_hours(payload.working_hours or {})
    except WorkingHoursError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    settings = db.query(BusinessSettings).first()
    if not settings:
        settings = BusinessSettings(id=1, salon_name="SalonPro", currency="EGP")
        db.add(settings)
        db.commit()
        db.refresh(settings)

    previous = normalize_working_hours(settings.working_hours)
    settings.working_hours = validated

    # Persist the late policy the dialog sends. The dialog used to include a
    # late-threshold field that was silently dropped — the engine kept its
    # hardcoded 15 minutes whatever the user typed.
    late_threshold = payload.late_threshold
    if late_threshold is not None:
        try:
            threshold_value = int(late_threshold)
        except (TypeError, ValueError):
            raise HTTPException(status_code=422, detail="حد التأخير يجب أن يكون رقماً") from None
        if not 0 <= threshold_value <= 240:
            raise HTTPException(status_code=422, detail="حد التأخير يجب أن يكون بين 0 و 240 دقيقة")
        settings.late_threshold_minutes = threshold_value

    late_penalty = payload.late_penalty_per_minute
    if late_penalty is not None:
        try:
            penalty_value = float(late_penalty)
        except (TypeError, ValueError):
            raise HTTPException(status_code=422, detail="قيمة جزاء الدقيقة يجب أن تكون رقماً") from None
        if not 0 <= penalty_value <= 100:
            raise HTTPException(status_code=422, detail="قيمة جزاء الدقيقة يجب أن تكون بين 0 و 100")
        settings.late_penalty_per_minute = penalty_value

    auto_penalty = payload.auto_penalty_enabled
    if auto_penalty is not None:
        if not isinstance(auto_penalty, bool):
            raise HTTPException(status_code=422, detail="auto_penalty_enabled يجب أن يكون true أو false")
        settings.auto_penalty_enabled = auto_penalty

    # 4-digit cancellation PIN — hash once here, never store or return the
    # plain value. Only a full 4-digit change is accepted; the old hash is
    # replaced.
    pin = payload.penalty_cancel_pin
    if pin is not None:
        if not isinstance(pin, str) or len(pin) not in (4, 6) or not pin.isdigit():
            raise HTTPException(status_code=422, detail="رقم الإلغاء يجب أن يكون 4 أو 6 أرقام")
        settings.penalty_cancel_pin_hash = get_password_hash(pin)
        # A fresh PIN starts with a clean brute-force slate.
        settings.penalty_pin_failed_attempts = 0
        settings.penalty_pin_locked_until = None

    # Same row the versioned PUT writes: bump the version here too, or the
    # settings editors' optimistic lock is blind to this path (a lost update
    # with no 409). Audit rides the same transaction.
    settings.version = int(getattr(settings, "version", 1) or 1) + 1
    log_activity(
        db,
        user_id=current_user.id,
        action="UPDATE_WORKING_HOURS",
        entity_type="BusinessSettings",
        entity_id=str(settings.id),
        description=_working_hours_diff(previous, normalize_working_hours(validated)),
        commit=False,
    )

    db.commit()
    db.refresh(settings)

    return {
        "working_hours": settings.working_hours,
        "late_threshold_minutes": int(settings.late_threshold_minutes or 15),
        "late_penalty_per_minute": float(settings.late_penalty_per_minute or 0.5),
        "auto_penalty_enabled": bool(settings.auto_penalty_enabled),
        "penalty_cancel_pin_configured": bool(settings.penalty_cancel_pin_hash),
        "message": "تم حفظ الإعدادات بنجاح",
    }
