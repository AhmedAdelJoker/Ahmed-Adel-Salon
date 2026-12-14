"""Single source of truth for attendance state, policy and punches.

Three pieces used to live inside `barber_presence.py` while two legacy
endpoints in `attendance.py` re-implemented fragments of them, and the copies
had drifted: a "fingerprint" punch could record a duplicate check-in, skip the
late-reason policy and bypass penalty accounting entirely. Everything the
screen reasons about — an employee's current status, the lateness policy, and
recording one punch — is now defined here and nowhere else.
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import Optional

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.clock import (
    salon_day_bounds_utc,
    salon_now,
    salon_to_utc_naive,
    utc_to_salon_naive,
)
from app.core.working_hours import closing_datetime, day_key, normalize_working_hours
from app.models.business_settings import BusinessSettings
from app.models.employee import Employee
from app.models.employee_presence_log import EmployeePresenceLog, AttendancePenalty
from app.models.month_closure import MonthClosure

# Fallbacks used only when BusinessSettings has no row yet. The live values
# come from the database so the settings dialog and this engine cannot drift.
LATE_THRESHOLD_MINUTES = 15
PENALTY_PER_LATE_MINUTE = 0.5  # Currency per minute late

VALID_STATUSES = ("in", "out", "break", "break_end")

# Two punches of the same type within this window are treated as one. The
# fingerprint device can double-fire on a wet or slow read; without this guard
# the log fills with duplicate-second rows (the live database already contains
# a break_end + out pair stamped 21:09:00 twice).
DUPLICATE_WINDOW_SECONDS = 120


def month_is_locked(db: Session, day) -> bool:
    """True when the archive month-closure covers `day`.

    A closed month freezes everything that creates money obligations: no
    manual penalty, no waiver, no auto penalty from a late punch. The
    lateness itself is still recorded (is_late/late_minutes) so reports
    stay complete; only the deduction is suppressed.

    Behaviour change (today's delivery): a month is automatically archived
    once the calendar rolls past it — closed not only when an operator taps
    "close month" in the archive screen, but also as soon as the month in
    question is no longer the current month. This is the invariant a seeded
    salon needs:

    * September and earlier are read-only once October starts.
    * October's penalties can still be edited while October is open, but the
      moment November arrives, October's penalties are frozen — payroll for
      October already ran (it ran at month end), so nothing legitimate would
      change after the fact.

    Explicit closures (month_closures table) are additive on top of this
    rule: a manually closed month stays closed even while it is still the
    current month.
    """
    today = salon_now().date()
    if (day.year, day.month) < (today.year, today.month):
        return True
    return (
        db.query(MonthClosure)
        .filter(MonthClosure.year == day.year, MonthClosure.month == day.month)
        .first()
        is not None
    )


def attendance_policy(db: Session) -> dict:
    """Late threshold, penalty rate and auto-penalty switch, from settings."""
    settings = db.query(BusinessSettings).first()
    if not settings:
        return {
            "late_threshold_minutes": LATE_THRESHOLD_MINUTES,
            "late_penalty_per_minute": PENALTY_PER_LATE_MINUTE,
            "auto_penalty_enabled": True,
        }
    return {
        "late_threshold_minutes": int(settings.late_threshold_minutes or LATE_THRESHOLD_MINUTES),
        "late_penalty_per_minute": float(settings.late_penalty_per_minute or PENALTY_PER_LATE_MINUTE),
        "auto_penalty_enabled": bool(settings.auto_penalty_enabled) if settings.auto_penalty_enabled is not None else True,
    }


def is_late_for_shift(db: Session, dt: datetime, employee_id: Optional[int] = None) -> tuple:
    """Check if a check-in is late. Returns (is_late, expected_time_str, late_minutes)."""
    settings = db.query(BusinessSettings).first()
    if not settings or not settings.working_hours:
        return False, None, 0

    threshold = int(settings.late_threshold_minutes or LATE_THRESHOLD_MINUTES)

    # Prefer the employee's own working hours when configured; fall back to
    # the salon-wide window so legacy rows still work.
    hours = None
    if employee_id is not None:
        try:
            from app.models.employee_working_hour import EmployeeWorkingHour

            rows = (
                db.query(EmployeeWorkingHour)
                .filter(
                    EmployeeWorkingHour.employee_id == employee_id,
                    EmployeeWorkingHour.is_active == True,
                )
                .all()
            )
            for r in rows:
                if r.day_of_week == dt.weekday() and r.start_time and r.end_time:
                    hours = {
                        day_key(dt): {
                            "is_open": True,
                            "open_time": r.start_time.strftime("%H:%M"),
                            "close_time": r.end_time.strftime("%H:%M"),
                        }
                    }
                    break
        except Exception:
            hours = None
    if hours is None:
        hours = normalize_working_hours(settings.working_hours)

    day_config = hours.get(day_key(dt), {}) if isinstance(hours, dict) else {}
    if not day_config.get("is_open") or not day_config.get("open_time"):
        return False, None, 0

    try:
        start_str = day_config["open_time"]
        start_time = datetime.strptime(start_str, "%H:%M").time()
        current_time = dt.time()
        start_minutes = start_time.hour * 60 + start_time.minute
        current_minutes = current_time.hour * 60 + current_time.minute
        diff = current_minutes - start_minutes

        if diff > threshold:
            return True, start_str, diff
        return False, start_str, 0
    except Exception:
        return False, None, 0


def _log_entry(log: EmployeePresenceLog) -> dict:
    """Serialise one log row the way the API returns it."""
    log_time = log.created_at
    return {
        "id": log.id,
        "status": log.status,
        "is_late": log.is_late,
        "late_minutes": log.late_minutes,
        "late_reason": log.late_reason,
        "source": log.source,
        "created_at": log_time.isoformat() if log_time else None,
    }


def _summarize_day_logs(logs) -> dict:
    """Fold one employee's salon-day logs (ascending) into current status.

    Extracted so the single-employee read and the bulk board read share the
    exact same state machine — the board used to run 2+ queries per employee
    on every refresh.
    """
    status = "out"
    last_log = None
    total_minutes = 0
    current_session_start = None
    logs_data = []

    for log in logs:
        log_time = log.created_at
        logs_data.append(_log_entry(log))

        if log.status == "in":
            status = "in"
            current_session_start = log_time
        elif log.status == "break":
            status = "break"
            if current_session_start:
                total_minutes += (log_time - current_session_start).total_seconds() / 60
                current_session_start = None
        elif log.status == "break_end":
            status = "in"
            current_session_start = log_time
        elif log.status == "out":
            status = "out"
            if current_session_start:
                total_minutes += (log_time - current_session_start).total_seconds() / 60
                current_session_start = None

        last_log = log

    return {
        "current_status": status,
        "last_log": _log_entry(last_log) if last_log else None,
        "total_worked_minutes": round(total_minutes),
        "total_worked_hours": round(total_minutes / 60, 1),
        "logs_today": logs_data,
        "is_late": last_log.is_late if last_log and last_log.status == "in" else False,
        "late_reason": last_log.late_reason if last_log and last_log.is_late else None,
    }


def get_employee_status(db: Session, employee_id: int) -> dict:
    """Get current employee status based on today's logs."""
    today = salon_now().date()
    day_start, day_end = salon_day_bounds_utc(today)
    logs = (
        db.query(EmployeePresenceLog)
        .filter(EmployeePresenceLog.employee_id == employee_id)
        # The column holds naive UTC: `func.date()` would split the shop's
        # day at UTC midnight and lose the first/last hours of the shift.
        .filter(EmployeePresenceLog.created_at >= day_start)
        .filter(EmployeePresenceLog.created_at <= day_end)
        .order_by(EmployeePresenceLog.created_at.asc())
        .all()
    )
    return _summarize_day_logs(logs)


def get_employees_status(db: Session, employee_ids) -> dict:
    """Current status for many employees in ONE query (the board refresh)."""
    ids = [int(eid) for eid in employee_ids]
    if not ids:
        return {}
    today = salon_now().date()
    day_start, day_end = salon_day_bounds_utc(today)
    logs = (
        db.query(EmployeePresenceLog)
        .filter(EmployeePresenceLog.employee_id.in_(ids))
        .filter(EmployeePresenceLog.created_at >= day_start)
        .filter(EmployeePresenceLog.created_at <= day_end)
        .order_by(
            EmployeePresenceLog.employee_id.asc(),
            EmployeePresenceLog.created_at.asc(),
        )
        .all()
    )
    grouped: dict[int, list] = {}
    for log in logs:
        grouped.setdefault(log.employee_id, []).append(log)
    return {eid: _summarize_day_logs(grouped.get(eid, [])) for eid in ids}


def apply_punch(
    db: Session,
    *,
    employee_id: int,
    status_type: str,
    dt: Optional[datetime] = None,
    late_reason: Optional[str] = None,
    source: str = "manual",
    require_late_reason: bool = True,
) -> dict:
    """Validate and persist one attendance punch. Raises HTTPException on error.

    Every write path (manual register, fingerprint device, biometric import)
    must go through this so the state machine, the late policy and the penalty
    accounting cannot drift apart again.

    `require_late_reason=False` is for unattended writers (the fingerprint
    device): they cannot supply a reason, and refusing to record the punch
    would lose the attendance event entirely — the number one thing this table
    must never do. The punch is still marked late and still writes a penalty.
    """
    if status_type not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail="نوع العملية غير صحيح")

    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    if dt is None:
        dt = salon_now()

    # State machine — mirrors today's logs only, exactly as the screen reasons
    # about the employee's status.
    emp_status = get_employee_status(db, employee_id)
    current = emp_status["current_status"]

    if status_type == "in" and current == "in":
        raise HTTPException(
            status_code=400,
            detail="الموظف مسجل حضوره بالفعل. يرجى تسجيل انصراف أولاً.",
        )
    if status_type == "out" and current == "out":
        raise HTTPException(
            status_code=400,
            detail="الموظف مسجل انصرافه بالفعل. يرجى تسجيل حضور أولاً.",
        )
    if status_type == "break" and current != "in":
        raise HTTPException(status_code=400, detail="يجب تسجيل الحضور أولاً.")
    if status_type == "break_end" and current != "break":
        raise HTTPException(status_code=400, detail="الموظف ليس في استراحة.")

    # Late policy. A human-registered late check-in requires a reason; an
    # unattended device cannot provide one, so it records the punch marked
    # late instead of dropping the event.
    is_late, expected_time, late_minutes = is_late_for_shift(db, dt, employee_id=employee_id)
    is_late = is_late and status_type == "in"

    if (
        is_late
        and require_late_reason
        and (not late_reason or not str(late_reason).strip())
    ):
        raise HTTPException(
            status_code=400,
            detail=(
                f"تسجيل متأخر {late_minutes} دقيقة عن الموعد ({expected_time}). "
                "يرجى كتابة سبب التأخير."
            ),
        )

    # Duplicate-punch guard: a same-type punch within the window of an existing
    # log is a bounce, not a real transition. Compared against the punch's own
    # timestamp so back-dated corrections beyond the window stay possible.
    for existing in emp_status.get("logs_today", []) or []:
        if existing.get("status") != status_type:
            continue
        stamp = existing.get("created_at")
        if not stamp:
            continue
        try:
            # The stored stamp is naive UTC; `dt` is the salon wall reading.
            delta = abs(
                (dt - utc_to_salon_naive(datetime.fromisoformat(str(stamp)))).total_seconds()
            )
        except ValueError:
            continue
        if delta <= DUPLICATE_WINDOW_SECONDS:
            raise HTTPException(
                status_code=400,
                detail="نفس العملية مسجلة قبل ثوانٍ. لن يتم تكرار التسجيل.",
            )

    policy = attendance_policy(db)
    penalty_rate = policy["late_penalty_per_minute"]

    log = EmployeePresenceLog(
        employee_id=employee_id,
        status=status_type,
        # `dt` drives the business rules in salon time; the column stores the
        # same instant in the naive UTC convention every report filters on.
        created_at=salon_to_utc_naive(dt),
        is_late=is_late,
        late_minutes=late_minutes if is_late else 0,
        late_reason=str(late_reason).strip() if is_late and late_reason else None,
        source=source,
    )
    db.add(log)

    # The engine honours a salon-wide switch to track lateness without
    # deducting. is_late/late_minutes are recorded either way. A closed
    # archive month suppresses the deduction entirely — penalties written
    # after month close would silently move money inside a frozen period.
    if is_late and late_minutes > 0 and policy["auto_penalty_enabled"]:
        if month_is_locked(db, dt.date()):
            pass  # Locked month: lateness recorded, no penalty row created.
        else:
            db.add(
                AttendancePenalty(
                    employee_id=employee_id,
                    date=dt.date(),
                    late_minutes=late_minutes,
                    reason=str(late_reason).strip() if late_reason else None,
                    penalty_amount=late_minutes * penalty_rate,
                    source="auto",
                )
            )

    db.commit()

    # A late arrival is an operational signal for management: notify every
    # active owner/admin/manager, plus a repeat alert when this punch is
    # the third late arrival inside the rolling window. Best-effort by
    # design — the punch is already committed, so a notification failure
    # must never fail it.
    if is_late and late_minutes > 0:
        try:
            _notify_managers(
                db,
                title="تأخير موظف",
                message=(
                    f"{employee.full_name} تأخر {late_minutes} دقيقة "
                    f"عن موعد {expected_time} اليوم"
                ),
            )
            if _recent_late_count(db, employee.id) == REPEAT_LATE_THRESHOLD:
                _notify_managers(
                    db,
                    title="تكرار تأخير",
                    message=(
                        f"{employee.full_name} تأخر {REPEAT_LATE_THRESHOLD} مرات "
                        f"خلال آخر {REPEAT_LATE_WINDOW_DAYS} يومًا"
                    ),
                )
        except Exception:
            db.rollback()

    return {
        "message": "تم التسجيل بنجاح",
        "is_late": is_late,
        "late_minutes": late_minutes if is_late else 0,
        "employee_name": employee.full_name,
    }


# ---------------------------------------------------------------------------
# Punch correction / removal
#
# A wrong punch (forgotten check-in, tapped "out" instead of "break", a
# mis-stamped hour) used to be fixable only by hand-editing the database.
# Corrections now go through the same engine rules as recording: the
# resulting day must still satisfy the state machine, lateness is
# recomputed from the corrected stamp, and the auto-penalty the original
# punch created is healed (created / resized / removed) so payroll, the
# penalties tab and analytics keep reading one consistent ledger. A
# reason is mandatory, the endpoint audit-logs a before/after snapshot,
# and locked months stay frozen.
# ---------------------------------------------------------------------------


def _require_correction_reason(reason) -> str:
    text = str(reason or "").strip()
    if len(text) < 5:
        raise HTTPException(
            status_code=400,
            detail="سبب التصحيح مطلوب (5 أحرف على الأقل) — التصحيح يُسجَّل في سجل النشاط",
        )
    return text


def _log_snapshot(log: EmployeePresenceLog) -> dict:
    return {
        "status": log.status,
        "at": utc_to_salon_naive(log.created_at).isoformat() if log.created_at else None,
        "is_late": bool(log.is_late),
        "late_minutes": int(log.late_minutes or 0),
        "late_reason": log.late_reason,
    }


def _validate_sequence(pairs, day) -> None:
    """Replay apply_punch's guards over one salon day's resulting punches."""
    current = "out"
    for status, _stamp in pairs:
        if status == "in" and current == "in":
            problem = "حضور مكرر"
        elif status == "out" and current == "out":
            problem = "انصراف بدون حضور"
        elif status == "break" and current != "in":
            problem = "استراحة بدون حضور"
        elif status == "break_end" and current != "break":
            problem = "نهاية استراحة بدون استراحة"
        else:
            problem = None
        if problem:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"التصحيح يجعل تسجيلات يوم {day} غير متسقة ({problem}). "
                    "راجع ترتيب البصمات قبل التصحيح."
                ),
            )
        current = status


def _salon_day_logs(db: Session, employee_id: int, day) -> list:
    day_start, day_end = salon_day_bounds_utc(day)
    return (
        db.query(EmployeePresenceLog)
        .filter(EmployeePresenceLog.employee_id == employee_id)
        .filter(EmployeePresenceLog.created_at >= day_start)
        .filter(EmployeePresenceLog.created_at <= day_end)
        .order_by(EmployeePresenceLog.created_at.asc())
        .all()
    )


def _find_auto_penalty(db: Session, employee_id: int, day, late_minutes: int):
    candidates = (
        db.query(AttendancePenalty)
        .filter(
            AttendancePenalty.employee_id == employee_id,
            AttendancePenalty.date == day,
            AttendancePenalty.source == "auto",
        )
        .order_by(AttendancePenalty.id.asc())
        .all()
    )
    for cand in candidates:
        if int(cand.late_minutes or 0) == int(late_minutes):
            return cand
    return candidates[0] if candidates else None


def _heal_auto_penalty(
    db: Session,
    *,
    employee_id: int,
    old_day,
    old_late_minutes: int,
    new_day,
    new_late_minutes: int,
    reason,
    policy: dict,
) -> str:
    """Bring the auto-penalty a punch created in line with its correction.

    Only a punch that was itself late can own a penalty row; when it was
    not late we never touch another punch's row from the same day.
    """
    penalty = None
    if old_late_minutes > 0:
        penalty = _find_auto_penalty(db, employee_id, old_day, old_late_minutes)

    if penalty is not None:
        if new_late_minutes <= 0:
            note = f"حذف جزاء #{penalty.id} ({penalty.penalty_amount})"
            db.delete(penalty)
            db.flush()
            return note
        if new_late_minutes == old_late_minutes and new_day == old_day:
            return f"جزاء #{penalty.id} بدون تغيير"
        # Preserve the row's effective per-minute rate (it may carry a
        # PIN-approved amount edit); fall back to the policy rate.
        if penalty.penalty_amount:
            rate = float(penalty.penalty_amount) / old_late_minutes
        else:
            rate = policy["late_penalty_per_minute"]
        penalty.late_minutes = new_late_minutes
        penalty.date = new_day
        penalty.penalty_amount = round(new_late_minutes * rate, 2)
        if reason:
            penalty.reason = reason
        db.flush()
        return f"تعديل جزاء #{penalty.id} إلى {penalty.penalty_amount}"

    if new_late_minutes > 0 and policy["auto_penalty_enabled"]:
        created = AttendancePenalty(
            employee_id=employee_id,
            date=new_day,
            late_minutes=new_late_minutes,
            reason=reason,
            penalty_amount=round(
                new_late_minutes * policy["late_penalty_per_minute"], 2
            ),
            source="auto",
        )
        db.add(created)
        db.flush()
        return f"إنشاء جزاء #{created.id} ({created.penalty_amount})"
    return "بدون جزاء"


def correct_punch(
    db: Session,
    log_id: int,
    *,
    new_status=None,
    new_dt=None,
    late_reason=None,
    reason=None,
) -> dict:
    """Correct one recorded punch (status and/or stamp), healing its penalty.

    The row keeps its identity; the caller audit-logs the before/after
    snapshot returned here. Validations (month lock, resulting day
    sequences, duplicate window, late-reason policy) all run BEFORE any
    write, so a rejected correction changes nothing.
    """
    _require_correction_reason(reason)
    log = (
        db.query(EmployeePresenceLog)
        .filter(EmployeePresenceLog.id == log_id)
        .first()
    )
    if not log:
        raise HTTPException(status_code=404, detail="البصمة غير موجودة")
    employee = db.query(Employee).filter(Employee.id == log.employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    before = _log_snapshot(log)
    old_dt = utc_to_salon_naive(log.created_at)
    old_day = old_dt.date()

    eff_status = new_status or log.status
    if eff_status not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail="نوع العملية غير صحيح")
    eff_dt = new_dt or old_dt
    new_day = eff_dt.date()

    if month_is_locked(db, old_day) or month_is_locked(db, new_day):
        raise HTTPException(
            status_code=409,
            detail="الشهر مقفول في الأرشيف — لا يمكن تصحيح بصمات عليه",
        )

    # Every affected salon day must still satisfy the state machine.
    for day in {old_day, new_day}:
        pairs = []
        for row in _salon_day_logs(db, log.employee_id, day):
            if row.id == log.id:
                if day == new_day:
                    pairs.append((eff_status, eff_dt))
            else:
                pairs.append((row.status, utc_to_salon_naive(row.created_at)))
        pairs.sort(key=lambda p: p[1])
        _validate_sequence(pairs, day)

    # Duplicate window, only when the identity of the punch changes
    # (pre-existing imported pairs must not block unrelated edits).
    if eff_status != log.status or eff_dt != old_dt:
        for row in _salon_day_logs(db, log.employee_id, new_day):
            if row.id == log.id or row.status != eff_status:
                continue
            delta = abs(
                (utc_to_salon_naive(row.created_at) - eff_dt).total_seconds()
            )
            if delta <= DUPLICATE_WINDOW_SECONDS:
                raise HTTPException(
                    status_code=400,
                    detail="نفس العملية مسجلة قبل ثوانٍ في اليوم نفسه. لن يتم التصحيح.",
                )

    is_late, _expected, late_minutes = is_late_for_shift(
        db, eff_dt, employee_id=log.employee_id
    )
    is_late = bool(is_late and eff_status == "in")
    eff_reason = (
        str(late_reason).strip()
        if late_reason and str(late_reason).strip()
        else (log.late_reason if is_late and log.is_late else None)
    )
    if is_late and not eff_reason:
        raise HTTPException(
            status_code=400,
            detail=(
                f"تسجيل متأخر {late_minutes} دقيقة بعد التصحيح. "
                "يرجى كتابة سبب التأخير."
            ),
        )

    old_late_minutes = int(log.late_minutes or 0) if log.is_late else 0
    log.status = eff_status
    log.created_at = salon_to_utc_naive(eff_dt)
    log.is_late = is_late
    log.late_minutes = late_minutes if is_late else 0
    log.late_reason = eff_reason if is_late else None
    db.flush()

    penalty_note = _heal_auto_penalty(
        db,
        employee_id=log.employee_id,
        old_day=old_day,
        old_late_minutes=old_late_minutes,
        new_day=new_day,
        new_late_minutes=late_minutes if is_late else 0,
        reason=eff_reason,
        policy=attendance_policy(db),
    )
    db.commit()

    return {
        "message": "تم تصحيح البصمة",
        "log_id": log.id,
        "employee_id": log.employee_id,
        "employee_name": employee.full_name,
        "before": before,
        "after": _log_snapshot(log),
        "penalty": penalty_note,
        "reason": str(reason).strip(),
    }


def remove_punch(db: Session, log_id: int, *, reason=None) -> dict:
    """Remove one punch outright (it never happened), healing its penalty.

    The remaining punches of the day must still satisfy the state machine,
    so removing e.g. a lone check-in whose check-out remains is refused —
    correct the status instead, or remove the pair.
    """
    _require_correction_reason(reason)
    log = (
        db.query(EmployeePresenceLog)
        .filter(EmployeePresenceLog.id == log_id)
        .first()
    )
    if not log:
        raise HTTPException(status_code=404, detail="البصمة غير موجودة")
    employee = db.query(Employee).filter(Employee.id == log.employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    before = _log_snapshot(log)
    old_day = utc_to_salon_naive(log.created_at).date()
    if month_is_locked(db, old_day):
        raise HTTPException(
            status_code=409,
            detail="الشهر مقفول في الأرشيف — لا يمكن حذف بصمات منه",
        )

    pairs = [
        (row.status, utc_to_salon_naive(row.created_at))
        for row in _salon_day_logs(db, log.employee_id, old_day)
        if row.id != log.id
    ]
    _validate_sequence(pairs, old_day)

    old_late_minutes = int(log.late_minutes or 0) if log.is_late else 0
    employee_id = log.employee_id
    employee_name = employee.full_name
    db.delete(log)
    db.flush()

    penalty_note = _heal_auto_penalty(
        db,
        employee_id=employee_id,
        old_day=old_day,
        old_late_minutes=old_late_minutes,
        new_day=old_day,
        new_late_minutes=0,
        reason=None,
        policy=attendance_policy(db),
    )
    db.commit()

    return {
        "message": "تم حذف البصمة",
        "log_id": log_id,
        "employee_id": employee_id,
        "employee_name": employee_name,
        "before": before,
        "penalty": penalty_note,
        "reason": str(reason).strip(),
    }


def compute_absence_today(db: Session) -> dict:
    """Today's roster states — the TODAY tab payload and the scheduler digest.

    An employee scheduled to work today who has produced zero punches is
    "pending" while the door is still open and flips to "absent" once the
    shop closes. Employees on leave or not scheduled are labelled
    accordingly and never count as absent.
    """
    from app.models.employee_time_off import EmployeeTimeOff
    from app.models.employee_working_hour import EmployeeWorkingHour
    from app.models.leave_request import LeaveRequest
    from app.services.absence_service import _hire_date

    today = salon_now().date()
    now = salon_now()

    settings = db.query(BusinessSettings).first()
    wh = normalize_working_hours(getattr(settings, "working_hours", None)) if settings else {}
    cfg = wh.get(day_key(today)) or {}
    day_open = bool(cfg.get("is_open"))
    closes_at = closing_datetime(today, cfg) if day_open else None
    day_ended = bool(closes_at is not None and now >= closes_at)

    leaves_today = {
        r[0]
        for r in db.query(EmployeeTimeOff.employee_id)
        .filter(EmployeeTimeOff.off_date == today)
        .all()
    }
    approved_leaves = (
        db.query(LeaveRequest)
        .filter(
            LeaveRequest.start_date <= today,
            LeaveRequest.end_date >= today,
            LeaveRequest.status == "approved",
        )
        .all()
    )
    leaves_today.update(r.employee_id for r in approved_leaves)

    punched_today = {
        r[0]
        for r in db.query(EmployeePresenceLog.employee_id)
        .filter(
            EmployeePresenceLog.created_at >= salon_day_bounds_utc(today)[0],
            EmployeePresenceLog.created_at < salon_day_bounds_utc(today + timedelta(days=1))[0],
        )
        .distinct()
        .all()
    }

    employees = db.query(Employee).filter(Employee.is_active == True).all()
    # Bulk schedule load — same semantics as absence_service.employee_work_days
    # (active rows only, valid 0-6, salon default Mon-Thu+Sat+Sun).
    ids = [emp.id for emp in employees]
    grouped: dict[int, set] = {}
    if ids:
        for emp_id, dow in (
            db.query(EmployeeWorkingHour.employee_id, EmployeeWorkingHour.day_of_week)
            .filter(
                EmployeeWorkingHour.employee_id.in_(ids),
                EmployeeWorkingHour.is_active.is_(True),
            )
            .all()
        ):
            if dow is not None and 0 <= int(dow) <= 6:
                grouped.setdefault(emp_id, set()).add(int(dow))
    default_days = [0, 1, 2, 3, 5, 6]

    rows = []
    for emp in employees:
        hire = _hire_date(emp)
        work_days = sorted(grouped[emp.id]) if grouped.get(emp.id) else default_days
        scheduled = today.weekday() in work_days
        if hire is not None and today < hire:
            scheduled = False
        if not scheduled:
            state = "off"
        elif emp.id in leaves_today:
            state = "leave"
        elif emp.id in punched_today:
            state = "present"
        elif not day_open or not day_ended:
            state = "pending"
        else:
            state = "absent"
        rows.append(
            {
                "employee_id": emp.id,
                "employee_name": emp.full_name,
                "scheduled": scheduled,
                "state": state,
            }
        )

    return {
        "day_open": day_open,
        "day_ended": day_ended if day_open else None,
        "closes_at": closes_at.isoformat() if closes_at else None,
        "rows": rows,
    }


def notify_todays_absent(db: Session) -> dict:
    """Notify management once today's salon day has ended with absentees.

    Notification-only: absence *penalties* stay owned by payroll and the
    compute-absence endpoint. Deduped per salon date so the hourly
    scheduler pass (and restarts) cannot double-notify.
    """
    payload = compute_absence_today(db)
    absent_names = [
        r["employee_name"] for r in payload["rows"] if r["state"] == "absent"
    ]
    today_str = salon_now().date().isoformat()
    if not absent_names:
        return {"date": today_str, "absent": [], "notified": False}

    from app.models.notification import Notification

    already = (
        db.query(Notification)
        .filter(
            Notification.title == "غياب اليوم",
            Notification.message.contains(today_str),
        )
        .first()
    )
    if already:
        return {"date": today_str, "absent": absent_names, "notified": False}

    notified = _notify_managers(
        db,
        title="غياب اليوم",
        message=(
            f"غياب اليوم {today_str}: {len(absent_names)} موظف — "
            f"{', '.join(absent_names)}"
        ),
    )
    return {"date": today_str, "absent": absent_names, "notified": notified > 0}


REPEAT_LATE_THRESHOLD = 3
REPEAT_LATE_WINDOW_DAYS = 30


def _recent_late_count(db: Session, employee_id: int) -> int:
    """Late check-ins inside the rolling window (including the just-committed one)."""
    today = salon_now().date()
    start = salon_day_bounds_utc(today - timedelta(days=REPEAT_LATE_WINDOW_DAYS - 1))[0]
    return (
        db.query(func.count(EmployeePresenceLog.id))
        .filter(
            EmployeePresenceLog.employee_id == employee_id,
            EmployeePresenceLog.is_late.is_(True),
            EmployeePresenceLog.created_at >= start,
        )
        .scalar()
        or 0
    )


def _notify_managers(db: Session, *, title: str, message: str) -> int:
    """Create one notification per active owner/admin/manager; returns count."""
    from app.models.user import User as _User
    from app.services.notification_service import create_notification

    managers = (
        db.query(_User)
        .filter(_User.is_active.is_(True))
        .filter(func.lower(_User.role).in_(["owner", "admin", "manager"]))
        .all()
    )
    for mgr in managers:
        create_notification(
            db, user_id=mgr.id, title=title, message=message, commit=False
        )
    if managers:
        db.commit()
    return len(managers)


def notify_open_shifts(db: Session) -> dict:
    """Notify management about employees still clocked in after close.

    A forgotten check-out silently inflates worked hours and breaks the
    next day's state machine, so once the salon day has ended we name
    everyone whose current status is still in/break. Notification-only
    (no auto check-out is invented — a human decides), deduped per date.
    """
    payload = compute_absence_today(db)
    today_str = salon_now().date().isoformat()
    if not payload["day_open"] or not payload["day_ended"]:
        return {"date": today_str, "open": [], "notified": False}

    names_by_id = {
        r["employee_id"]: r["employee_name"] for r in payload["rows"]
    }
    present_ids = [
        r["employee_id"] for r in payload["rows"] if r["state"] == "present"
    ]
    if not present_ids:
        return {"date": today_str, "open": [], "notified": False}

    statuses = get_employees_status(db, present_ids)
    open_names = [
        names_by_id[eid]
        for eid in present_ids
        if statuses[eid]["current_status"] in ("in", "break", "break_end")
    ]
    if not open_names:
        return {"date": today_str, "open": [], "notified": False}

    from app.models.notification import Notification

    already = (
        db.query(Notification)
        .filter(
            Notification.title == "ورديات مفتوحة",
            Notification.message.contains(today_str),
        )
        .first()
    )
    if already:
        return {"date": today_str, "open": open_names, "notified": False}

    notified = _notify_managers(
        db,
        title="ورديات مفتوحة",
        message=(
            f"ورديات مفتوحة بعد الإغلاق {today_str}: {len(open_names)} موظف — "
            f"{', '.join(open_names)}"
        ),
    )
    return {"date": today_str, "open": open_names, "notified": notified > 0}
