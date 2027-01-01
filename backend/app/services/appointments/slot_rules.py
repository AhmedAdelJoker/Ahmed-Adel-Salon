"""Appointment slot rules: parsing, conflict detection, shop hours and
the unique-slot integrity translation.

Split from the appointments router; the behaviour is unchanged.
"""
from datetime import date, datetime, timedelta, time
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.core.booking_status import holds_barber_time
from app.core.errors import http_error
from app.core.locking import lock_one
from app.models.employee import Employee
from app.models.appointment import Appointment
from app.models.business_settings import BusinessSettings
from app.core.clock import salon_now
from app.core.working_hours import resolve_window

def parse_patch_date(value) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value))
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=422,
            detail="صيغة تاريخ الموعد غير صحيحة. يرجى استخدام صيغة YYYY-MM-DD.",
        ) from None


def parse_patch_time(value) -> time:
    if isinstance(value, time):
        return value
    try:
        return time.fromisoformat(str(value)[:5])
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=422,
            detail="صيغة وقت الموعد غير صحيحة. يرجى استخدام صيغة HH:MM.",
        ) from None


def coerce_slot_time(value) -> time:
    """Explicit time parsing for slot checks.

    The slot helpers used to swallow parse failures (`except: pass`) and hand
    the raw string to ``datetime.combine`` — a malformed time became a 500
    TypeError instead of a validation answer. Unparseable input is a client
    error, so say so: 422, never a silent pass-through.
    """
    if isinstance(value, time):
        return value
    if isinstance(value, str):
        parts = value.strip().split(":")
        if len(parts) in (2, 3) and all(part.isdigit() for part in parts):
            try:
                hour = int(parts[0])
                minute = int(parts[1])
                second = int(parts[2]) if len(parts) == 3 else 0
                return time(hour, minute, second)
            except ValueError:
                pass
    raise HTTPException(
        status_code=422,
        detail="صيغة وقت الموعد غير صحيحة. يرجى استخدام صيغة HH:MM.",
    )


def is_slot_unique_violation(exc: IntegrityError) -> bool:
    """True when the failure is the partial unique index on the slot itself.

    The app-level overlap check + barber row lock close the race on engines
    with row locks; where they cannot (SQLite), this index is the backstop
    and its violation must surface as a 409 the cashier can act on, not a 500.
    Other integrity failures (FK, check constraints) are not slot conflicts
    and keep their original error.

    PostgreSQL names the index in the message; SQLite only names the columns
    ("UNIQUE constraint failed: appointments.barber_id, ..."), so both shapes
    are matched here.
    """
    evidence = f"{exc} {getattr(exc, 'orig', '')}"
    if "uq_appointments_barber_slot" in evidence:
        return True
    return (
        "UNIQUE constraint failed: appointments.barber_id" in evidence
        and "appointment_date" in evidence
        and "appointment_time" in evidence
    )


def translate_slot_integrity_error(db: Session, exc: IntegrityError) -> None:
    """Rollback, then translate a slot unique-violation to a structured 409."""
    db.rollback()
    if is_slot_unique_violation(exc):
        raise http_error(
            409,
            "APPOINTMENT_SLOT_CONFLICT",
            "يوجد تضارب في المواعيد: تم حجز هذا التوقيت مع الخبير للتو. يرجى اختيار وقت آخر.",
        ) from exc
    raise exc


def commit_or_slot_conflict(db: Session) -> None:
    """Commit, translating a slot unique-violation into a structured 409."""
    try:
        db.commit()
    except IntegrityError as exc:
        translate_slot_integrity_error(db, exc)


def is_within_shop_hours(db: Session, appt_date: date, appt_time: time, duration_minutes: int) -> bool:
    appt_time = coerce_slot_time(appt_time)

    settings = db.query(BusinessSettings).first()
    if not settings or not settings.working_hours:
        return True

    window = resolve_window(settings.working_hours, appt_date)
    if window is None:
        return False

    _day_config, shop_open_dt, shop_close_dt = window
    appt_start_dt = datetime.combine(appt_date, appt_time)
    appt_end_dt = appt_start_dt + timedelta(minutes=duration_minutes)

    return appt_start_dt >= shop_open_dt and appt_end_dt <= shop_close_dt


def validate_future_datetime(appt_date: date, appt_time: time):
    appt_time = coerce_slot_time(appt_time)
            
    now = salon_now()
    today = salon_now().date()
    
    # 1. Block past dates
    if appt_date < today:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="عذراً، لا يمكن تسجيل حجز في تاريخ مضى. يرجى اختيار تاريخ اليوم أو مستقبلي."
        )
    
    # 2. Block past times for today
    if appt_date == today:
        buffer = timedelta(minutes=5)
        target_dt = datetime.combine(appt_date, appt_time)
        if target_dt < (now - buffer):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="عذراً، لا يمكن تسجيل حجز في وقت مضى. يرجى اختيار موعد يبدأ من الوقت الحالي."
            )


def handle_shop_hours_and_status(db: Session, appt_date: date, appt_time: time, duration: int, current_status: str):
    """
    Check if booking is within shop hours. If outside, auto-cancel.
    """
    if not is_within_shop_hours(db, appt_date, appt_time, duration):
        return "cancelled", "تم الإلغاء آلياً لتجاوزه ساعات عمل المحل الرسمية"
    return current_status, None


def find_slot_conflict(
    db: Session,
    *,
    barber_id: int,
    appointment_date: date,
    start_dt: datetime,
    end_dt: datetime,
    exclude_appointment_id: int | None = None,
) -> tuple[Appointment, datetime, datetime] | None:
    """The one overlap scan shared by slot enforcement and the read-only
    conflict probe. Returns the first overlapping appointment and its
    window, or None. `holds_barber_time()` alone decides what occupies the
    chair, so the probe and the write paths can never disagree on busy."""
    query = db.query(Appointment).filter(
        Appointment.barber_id == barber_id,
        Appointment.appointment_date == appointment_date,
        holds_barber_time(),
    )
    if exclude_appointment_id is not None:
        query = query.filter(Appointment.id != exclude_appointment_id)

    for appt in query.all():
        duration = appt.total_estimated_duration_minutes or 30
        exist_start_dt = datetime.combine(appt.appointment_date, appt.appointment_time)
        exist_end_dt = exist_start_dt + timedelta(minutes=duration)
        # Overlap logic: (StartA < EndB) and (EndA > StartB)
        if start_dt < exist_end_dt and end_dt > exist_start_dt:
            return appt, exist_start_dt, exist_end_dt
    return None


def ensure_available_slot(
    db: Session,
    *,
    barber_id: int,
    appointment_date: date,
    appointment_time: time,
    duration_minutes: int,
    exclude_appointment_id: int | None = None,
) -> None:
    appointment_time = coerce_slot_time(appointment_time)

    # Serialize slot allocation on the barber's row before the overlap query.
    # Without this, two concurrent creates both read "free" and both insert:
    # the partial unique index only rejects an identical start time, not an
    # overlapping interval. `lock_one` takes SELECT ... FOR UPDATE on engines
    # that support it (held until the caller's transaction commits, so the
    # loser re-checks against the winner's committed row) and degrades to a
    # plain read on SQLite, where the unique index + the 409 translation at
    # commit time are the backstop. This function is only called from write
    # paths; the read-only GET /check-conflict shares `find_slot_conflict`
    # without the lock (it is advisory — the save re-checks under lock).
    lock_one(db, Employee, barber_id)

    # 1. Check shop hours first
    if not is_within_shop_hours(db, appointment_date, appointment_time, duration_minutes):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="الموعد المطلوب خارج ساعات عمل المحل الرسمية لهذا اليوم."
        )

    # 2. Check for overlaps with other appointments
    new_start_dt = datetime.combine(appointment_date, appointment_time)
    new_end_dt = new_start_dt + timedelta(minutes=duration_minutes)

    conflict = find_slot_conflict(
        db,
        barber_id=barber_id,
        appointment_date=appointment_date,
        start_dt=new_start_dt,
        end_dt=new_end_dt,
        exclude_appointment_id=exclude_appointment_id,
    )
    if conflict is not None:
        appt, exist_start_dt, exist_end_dt = conflict
        barber = db.query(Employee).filter(Employee.id == barber_id).first()
        barber_name = barber.display_name if barber else "الخبير"
        raise http_error(
            409,
            "APPOINTMENT_SLOT_CONFLICT",
            f"يوجد تضارب في المواعيد: الخبير {barber_name} لديه حجز آخر في هذا التوقيت ({exist_start_dt.strftime('%H:%M')} - {exist_end_dt.strftime('%H:%M')}).",
            barber_id=barber_id,
            conflicting_appointment_id=appt.id,
            conflicting_start=exist_start_dt.isoformat(),
            conflicting_end=exist_end_dt.isoformat(),
        )
