"""Shared helpers for the barber-presence (attendance) routers.

Split out of the former monolithic ``barber_presence.py`` along with the
endpoint groups; see ``barber_presence.py`` (the facade) for the map.
"""

import io
from datetime import datetime, timedelta, date
from typing import Optional

import pandas as pd
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.clock import (
    salon_day_bounds_utc,
    salon_now,
    salon_to_utc_naive,
    utc_to_salon_naive,
)
from app.models.employee import Employee
from app.models.employee_presence_log import EmployeePresenceLog
from app.models.employee_working_hour import EmployeeWorkingHour
from app.models.user import User
from app.services.attendance_service import is_late_for_shift as _is_late_for_shift

def _working_hours_diff(before: dict, after: dict) -> str:
    """Human-readable per-day diff, so the audit log says what actually changed."""
    from app.core.working_hours import DAYS_AR

    parts: list[str] = []
    for day, label in DAYS_AR.items():
        left = before.get(day) or {}
        right = after.get(day) or {}
        if left == right:
            continue
        if left.get("is_open") and not right.get("is_open"):
            parts.append(f"{label}: مغلق")
        elif not left.get("is_open") and right.get("is_open"):
            parts.append(f"{label}: مفتوح {right.get('open_time')}–{right.get('close_time')}")
        else:
            parts.append(
                f"{label}: {left.get('open_time')}–{left.get('close_time')} ← "
                f"{right.get('open_time')}–{right.get('close_time')}"
            )
    before_holidays = before.get("holidays") or {}
    after_holidays = after.get("holidays") or {}
    if before_holidays != after_holidays:
        changed_dates = sorted(
            d for d in set(before_holidays) | set(after_holidays)
            if before_holidays.get(d) != after_holidays.get(d)
        )
        parts.append(f"إجازات: {', '.join(changed_dates)}")
    return "تعديل ساعات العمل: " + ("، ".join(parts) if parts else "بدون تغيير فعلي")

# Fallback constants kept for reference/analytics defaults — the live policy
# values come from BusinessSettings via app.services.attendance_service.

# Staff allowed to view/manage leave requests on behalf of any employee.
# Cashier (front desk) is included because the router exposes /attendance
# (which hosts the Leaves UI) to CASHIER; barbers are scoped to themselves
# only, and approve/reject stays restricted to require_owner_manager_or_accountant.


LEAVE_MANAGE_ROLES = {"admin", "owner", "manager", "accountant", "cashier"}


def _employee_id_for_user(current_user: User) -> Optional[int]:
    return current_user.barber_id or current_user.employee_id


def _require_employee_scope(current_user: User, employee_id: int) -> None:
    if current_user.role in LEAVE_MANAGE_ROLES:
        return
    if current_user.role == "barber" and _employee_id_for_user(current_user) == employee_id:
        return
    raise HTTPException(status_code=403, detail="ليس لديك صلاحية لهذا الموظف")


def _work_days_by_employee(db: Session, employees) -> dict:
    """Scheduled weekdays per employee from ONE query.

    Mirrors `absence_service.employee_work_days` exactly (active rows only,
    valid 0–6, salon default Mon–Thu+Sat+Sun when an employee has none) so
    the absence-today and month-register boards stop re-asking the schedule
    table per employee — the register used to do it per employee PER DAY.
    """
    ids = [emp.id for emp in employees]
    if not ids:
        return {}
    rows = (
        db.query(EmployeeWorkingHour.employee_id, EmployeeWorkingHour.day_of_week)
        .filter(
            EmployeeWorkingHour.employee_id.in_(ids),
            EmployeeWorkingHour.is_active.is_(True),
        )
        .all()
    )
    grouped: dict[int, set] = {}
    for employee_id, day_of_week in rows:
        if day_of_week is not None and 0 <= int(day_of_week) <= 6:
            grouped.setdefault(employee_id, set()).add(int(day_of_week))
    default = [0, 1, 2, 3, 5, 6]  # Monday=0 ... Sunday=6, except Friday(4)
    return {
        emp.id: (sorted(grouped[emp.id]) if grouped.get(emp.id) else default)
        for emp in employees
    }


def _earliest_attendance_date(db: Session):
    """First salon day the system recorded attendance for (presence logs).

    The calendar and archive month navigators start here: months before the
    salon ever recorded a punch are empty by definition, and offering them
    only produced blank grids.
    """
    row = (
        db.query(EmployeePresenceLog.created_at)
        .order_by(EmployeePresenceLog.created_at.asc())
        .first()
    )
    if not row or row[0] is None:
        return None
    return utc_to_salon_naive(row[0]).date()


def _read_sheet_rows(content: bytes, filename: str) -> list[dict]:
    """Parse an uploaded CSV or Excel sheet into plain dicts.

    Both import endpoints used to `content.decode("utf-8")` and parse with
    `csv.DictReader`. An .xlsx file is a ZIP binary — decoding it as text
    raises UnicodeDecodeError *outside* the try block, so every Excel upload
    returned 500 (the UI's file picker advertised .xlsx/.xls). Pandas handles
    both formats and the old legacy endpoint already used it for exactly this.
    """
    lower = (filename or "").lower()
    df = pd.read_excel(io.BytesIO(content)) if lower.endswith((".xlsx", ".xls")) else pd.read_csv(
        io.BytesIO(content), dtype=str
    )
    df.columns = [str(c).strip().lower() for c in df.columns]
    return df.where(pd.notna(df), None).to_dict("records")


_SHEET_COLUMN_ALIASES = {
    "الاسم": "name",
    "اسم الموظف": "name",
    "employee_name": "name",
    "emp_name": "name",
    "الحالة": "status",
    "STATUS": "status",
    "التاريخ": "date",
    "DATE": "date",
    "الوقت": "time",
    "TIME": "time",
    "الرقم": "employee_id",
    "emp_id": "employee_id",
    "رقم الموظف": "employee_id",
    "timestamp": "datetime",
    "created_at": "datetime",
}


_STATUS_ALIASES = {
    "in": "in", "حضور": "in", "دخول": "in", "check-in": "in", "checkin": "in",
    "out": "out", "انصراف": "out", "خروج": "out", "check-out": "out", "checkout": "out",
    "break": "break", "استراحة": "break",
    "break_end": "break_end", "نهاية الاستراحة": "break_end",
}


_DATE_FORMATS = ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d", "%d-%m-%Y %H:%M", "%d/%m/%Y %H:%M")


def _parse_punch_time(row: dict) -> datetime:
    """Resolve the punch timestamp from a sheet row. Falls back to salon now."""
    # A single combined column wins over separate date/time columns.
    combined = row.get("datetime")
    if combined:
        parsed = pd.to_datetime(str(combined), errors="coerce", dayfirst=True)
        if pd.notna(parsed):
            return parsed.to_pydatetime().replace(tzinfo=None)
    date_str, time_str = row.get("date"), row.get("time")
    if date_str:
        for fmt in _DATE_FORMATS:
            try:
                return datetime.strptime(f"{date_str} {time_str or ''}".strip(), fmt)
            except ValueError:
                continue
        parsed = pd.to_datetime(str(date_str), errors="coerce", dayfirst=True)
        if pd.notna(parsed):
            return parsed.to_pydatetime().replace(tzinfo=None)
    # Salon wall clock, not the server default (UTC) — a UTC row written at
    # 00:30 Cairo landed on the previous day in every "today" filter.
    return salon_now()


def _normalize_sheet_status(raw: object) -> str:
    text = str(raw or "in").strip().lower()
    if text in _STATUS_ALIASES:
        return _STATUS_ALIASES[text]
    if "حض" in text or "in" in text:
        return "in"
    if "انص" in text or "خروج" in text or "out" in text:
        return "out"
    if "استراحة" in text:
        return "break"
    return "in"


def _bulk_import_rows(
    db: Session,
    rows: list[dict],
    *,
    source: str,
) -> tuple[int, list[str]]:
    """Import parsed sheet rows with employee-name/id resolution and dedup.

    Re-uploading the same file used to duplicate every row: nothing compared
    the incoming punches against what was already stored. Existing logs for the
    touched days are loaded once and matched on (employee, status, timestamp),
    so a repeat upload is an idempotent no-op.
    """
    employees = db.query(Employee).all()
    emp_by_name = {emp.full_name.strip().lower(): emp.id for emp in employees}
    emp_by_id = {str(emp.id): emp.id for emp in employees}

    punches: list[tuple[int, str, datetime]] = []
    errors: list[str] = []

    for index, row in enumerate(rows, start=2):
        raw_id = row.get("employee_id")
        name = str(row.get("name") or "").strip().lower()
        emp_id = None
        if raw_id not in (None, ""):
            emp_id = emp_by_id.get(str(raw_id).strip())
        if emp_id is None and name:
            emp_id = emp_by_name.get(name)
        if emp_id is None:
            label = name or str(raw_id or "—")
            errors.append(f"السطر {index}: الموظف '{label}' غير موجود")
            continue

        status_type = _normalize_sheet_status(row.get("status"))
        dt = _parse_punch_time(row)
        punches.append((emp_id, status_type, dt))

    if not punches:
        return 0, errors

    # One query for the affected days instead of one per row. Sheet times are
    # salon wall times; the column stores their UTC instant (the convention
    # apply_punch writes), so the lookup window is the salon day expressed in
    # UTC bounds and the dedup key is the UTC stamp — comparing salon stamps
    # against stored UTC stamps made re-uploads look new and displaced every
    # imported punch by the offset in salon-day reports.
    days = sorted({dt.date() for _, _, dt in punches})
    existing_keys: set[tuple[int, str, str]] = set()
    for day in days:
        day_start, day_end = salon_day_bounds_utc(day)
        for log in (
            db.query(EmployeePresenceLog)
            .filter(
                EmployeePresenceLog.created_at >= day_start,
                EmployeePresenceLog.created_at < day_end,
            )
            .all()
        ):
            existing_keys.add((log.employee_id, log.status, str(log.created_at)))

    imported = 0
    seen_this_run: set[tuple[int, str, str]] = set()
    for emp_id, status_type, dt in punches:
        utc_dt = salon_to_utc_naive(dt)
        stamp = str(utc_dt)
        key = (emp_id, status_type, stamp)
        if key in existing_keys or key in seen_this_run:
            continue
        seen_this_run.add(key)

        is_late, _, late_minutes = _is_late_for_shift(db, dt)
        is_late = is_late and status_type == "in"
        log = EmployeePresenceLog(
            employee_id=emp_id,
            status=status_type,
            created_at=utc_dt,
            is_late=is_late,
            late_minutes=late_minutes if is_late else 0,
            source=source,
        )
        db.add(log)
        imported += 1

    if imported:
        db.commit()
    return imported, errors
