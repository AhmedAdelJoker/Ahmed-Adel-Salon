from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Sequence

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.booking_status import holds_barber_time
from app.core.clock import salon_now
from app.models.appointment import Appointment
from app.models.employee import Employee
from app.models.employee_working_hour import EmployeeWorkingHour
from app.models.leave_request import LeaveRequest
from app.models.service import Service


@dataclass
class EmployeeDaySchedule:
    employee: Employee
    start_at: datetime
    end_at: datetime
    busy_intervals: list[tuple[datetime, datetime]]
    day_load: int


def list_assignable_barbers(
    db: Session,
    *,
    online_only: bool = False,
    walk_in_only: bool = False,
) -> list[Employee]:
    query = db.query(Employee).filter(
        Employee.is_active == True,
        Employee.status == "active",
    )

    # The HR form toggles `show_in_booking` / `show_in_pos`; the legacy
    # `allow_*` columns were never written by any UI, so filtering on them
    # let a barber hidden from online booking stay assignable here.
    if online_only:
        query = query.filter(Employee.show_in_booking == True)
    if walk_in_only:
        query = query.filter(Employee.show_in_pos == True)

    employees = query.order_by(Employee.display_order.asc(), Employee.id.asc()).all()

    if walk_in_only and not employees:
        employees = (
            db.query(Employee)
            .filter(
                Employee.is_active == True,
                Employee.status == "active",
            )
            .order_by(Employee.display_order.asc(), Employee.id.asc())
            .all()
        )

    return employees


def calculate_total_duration_minutes(db: Session, items: list) -> int:
    total_duration = 0

    for item in items or []:
        service = (
            db.query(Service)
            .filter(Service.id == item.service_id, Service.is_active == True)
            .first()
        )
        if not service:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"الخدمة {item.service_id} غير موجودة",
            )

        quantity = int(item.quantity or 1)
        duration = int(getattr(service, "duration_minutes", 30) or 30)
        total_duration += duration * quantity

    return total_duration or 30


def _build_busy_intervals(
    db: Session,
    *,
    employee_id: int,
    booking_date: date,
) -> tuple[list[tuple[datetime, datetime]], int]:
    appointments = (
        db.query(Appointment)
        .filter(
            Appointment.barber_id == employee_id,
            Appointment.appointment_date == booking_date,
            holds_barber_time(),
        )
        .order_by(Appointment.appointment_time.asc(), Appointment.id.asc())
        .all()
    )

    busy_intervals: list[tuple[datetime, datetime]] = []
    for appointment in appointments:
        start_at = datetime.combine(booking_date, appointment.appointment_time)
        end_at = start_at + timedelta(
            minutes=int(appointment.total_estimated_duration_minutes or 30)
        )
        busy_intervals.append((start_at, end_at))

    return busy_intervals, len(appointments)


def salon_booking_window(db: Session, booking_date: date) -> tuple[datetime, datetime] | None:
    """Absolute open/close window of the salon itself on ``booking_date``.

    ``None`` means "the salon has not published hours" and the caller should not
    restrict anything. A window is keyed by its opening day, so a ``22:00 →
    02:00`` Saturday closes at 02:00 on the Sunday.
    """
    from app.core.working_hours import resolve_window
    from app.models.business_settings import BusinessSettings

    settings = db.query(BusinessSettings).first()
    if settings is None or not settings.working_hours:
        return None
    window = resolve_window(settings.working_hours, booking_date)
    if window is None:
        return None
    _config, opens, closes = window
    return opens, closes


def _intersect_with_salon(
    db: Session,
    schedule: EmployeeDaySchedule,
    booking_date: date,
) -> EmployeeDaySchedule | None:
    """Clamp an employee schedule to the salon's opening hours.

    Every public booking path funnels through ``_build_employee_day_schedule``,
    so clamping here is what stops a customer from booking 03:00 on a day the
    salon closed at 22:00 — without duplicating the check in the slot lister,
    the auto-assigner and the create handler.
    """
    window = salon_booking_window(db, booking_date)
    if window is None:
        return schedule

    opens, closes = window
    start_at = max(schedule.start_at, opens)
    end_at = min(schedule.end_at, closes)
    if end_at <= start_at:
        return None

    schedule.start_at = start_at
    schedule.end_at = end_at
    return schedule


def _build_employee_day_schedule(
    db: Session,
    *,
    employee: Employee,
    booking_date: date,
    strict_schedule: bool,
) -> EmployeeDaySchedule | None:
    # Approved leave blocks the day. (The legacy employee_time_off table was
    # drained into leave_requests and dropped; checking only it left a barber
    # on approved vacation bookable.)
    on_leave = (
        db.query(LeaveRequest.id)
        .filter(
            LeaveRequest.employee_id == employee.id,
            LeaveRequest.status == "approved",
            LeaveRequest.start_date <= booking_date,
            LeaveRequest.end_date >= booking_date,
        )
        .first()
    )
    if on_leave:
        return None

    working_hour = (
        db.query(EmployeeWorkingHour)
        .filter(
            EmployeeWorkingHour.employee_id == employee.id,
            EmployeeWorkingHour.day_of_week == booking_date.weekday(),
            EmployeeWorkingHour.is_active == True,
        )
        .first()
    )

    start_time = None
    end_time = None

    if working_hour:
        start_time = working_hour.start_time
        end_time = working_hour.end_time
    else:
        from app.models.business_settings import BusinessSettings
        from app.core.working_hours import (
            DEFAULT_FALLBACK_HOURS,
            closing_datetime,
            day_key,
            normalize_working_hours,
            opening_datetime,
        )
        settings_row = db.query(BusinessSettings).first()
        salon_hours = settings_row.working_hours if settings_row else None

        hours_dict = normalize_working_hours(salon_hours) if salon_hours else dict(DEFAULT_FALLBACK_HOURS)
        day_name = day_key(booking_date)
        # Per-date holiday override wins over the weekday pattern.
        day_config = (hours_dict.get("holidays") or {}).get(booking_date.isoformat()) or hours_dict.get(day_name)

        if not day_config or not day_config.get("is_open"):
            if strict_schedule:
                return None
            else:
                start_time = time(0, 0)
                end_time = time(23, 59)
        else:
            start_dt = opening_datetime(booking_date, day_config)
            end_dt = closing_datetime(booking_date, day_config)
            start_time = start_dt.time() if start_dt else time(10, 0)
            end_time = end_dt.time() if end_dt else time(22, 0)

    busy_intervals, day_load = _build_busy_intervals(
        db,
        employee_id=employee.id,
        booking_date=booking_date,
    )

    start_dt = datetime.combine(booking_date, start_time)
    end_dt = datetime.combine(booking_date, end_time)
    
    if end_dt <= start_dt:
        end_dt += timedelta(days=1)

    return _intersect_with_salon(
        db,
        EmployeeDaySchedule(
            employee=employee,
            start_at=start_dt,
            end_at=end_dt,
            busy_intervals=busy_intervals,
            day_load=day_load,
        ),
        booking_date,
    )


def _slot_fits(
    schedule: EmployeeDaySchedule,
    *,
    slot_start: datetime,
    duration_minutes: int,
) -> bool:
    slot_end = slot_start + timedelta(minutes=max(int(duration_minutes or 30), 1))
    if slot_start < schedule.start_at or slot_end > schedule.end_at:
        return False

    for busy_start, busy_end in schedule.busy_intervals:
        if slot_start < busy_end and slot_end > busy_start:
            return False

    return True


def get_available_barbers_for_slot(
    db: Session,
    *,
    booking_date: date,
    appointment_time: time,
    total_duration_minutes: int,
    barbers: Sequence[Employee],
    strict_schedule: bool,
) -> list[Employee]:
    slot_start = datetime.combine(booking_date, appointment_time)
    available_schedules: list[EmployeeDaySchedule] = []

    for employee in barbers:
        schedule = _build_employee_day_schedule(
            db,
            employee=employee,
            booking_date=booking_date,
            strict_schedule=strict_schedule,
        )
        if schedule and _slot_fits(
            schedule,
            slot_start=slot_start,
            duration_minutes=total_duration_minutes,
        ):
            available_schedules.append(schedule)

    available_schedules.sort(
        key=lambda schedule: (
            schedule.day_load,
            schedule.employee.display_order,
            schedule.employee.id,
        )
    )
    return [schedule.employee for schedule in available_schedules]


def auto_assign_barber(
    db: Session,
    *,
    booking_date: date,
    appointment_time: time,
    total_duration_minutes: int,
    barbers: Sequence[Employee],
    strict_schedule: bool,
    no_barber_detail: str,
) -> Employee:
    available_barbers = get_available_barbers_for_slot(
        db,
        booking_date=booking_date,
        appointment_time=appointment_time,
        total_duration_minutes=total_duration_minutes,
        barbers=barbers,
        strict_schedule=strict_schedule,
    )

    if not available_barbers:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=no_barber_detail,
        )

    return available_barbers[0]


def list_available_slots(
    db: Session,
    *,
    booking_date: date,
    total_duration_minutes: int,
    barbers: Sequence[Employee],
    strict_schedule: bool,
    slot_step_minutes: int = 30,
) -> list[str]:
    schedules = [
        schedule
        for employee in barbers
        if (
            schedule := _build_employee_day_schedule(
                db,
                employee=employee,
                booking_date=booking_date,
                strict_schedule=strict_schedule,
            )
        )
    ]

    if not schedules:
        return []

    # A slot is offered when it fits *some* barber's day, so the earliest start
    # across schedules bounds the walk and the latest close ends it. Returning
    # strings keeps this aligned with the public booking picker, which splits on
    # ":". The admin endpoint wraps them as `{time, available}` for the form.
    current = min(schedule.start_at for schedule in schedules)
    last_end = max(schedule.end_at for schedule in schedules)
    available_slots: list[str] = []

    # Today's already-passed slots are not bookable: the save path rejects
    # them (400), so offering them only produced a guaranteed failure.
    now = salon_now()
    is_today = booking_date == now.date()

    while current + timedelta(minutes=total_duration_minutes) <= last_end:
        if is_today and current < now:
            current += timedelta(minutes=slot_step_minutes)
            continue
        if any(
            _slot_fits(
                schedule,
                slot_start=current,
                duration_minutes=total_duration_minutes,
            )
            for schedule in schedules
        ):
            available_slots.append(current.strftime("%H:%M"))

        current += timedelta(minutes=slot_step_minutes)

    return available_slots


def get_available_slots_for_barber(
    db: Session,
    barber_id: int,
    booking_date: date,
    strict_schedule: bool = True,
    slot_step_minutes: int = 30,
    total_duration_minutes: int = 30,
) -> list[str]:
    """Get available slots for a single barber on a specific date.
    
    This is the same logic used by the public booking flow, ensuring the admin
    and public surfaces agree on availability.
    """
    from app.models.employee import Employee

    barber = db.query(Employee).filter(Employee.id == barber_id).first()
    if not barber:
        return []

    # No window for this date means the salon is closed (or has never published
    # hours). Either way there is nothing to offer, and a malformed entry
    # normalises to a closed day instead of raising.
    if salon_booking_window(db, booking_date) is None:
        return []

    # Duration comes from the caller's actual basket; 30 is only the fallback.
    return list_available_slots(
        db,
        booking_date=booking_date,
        total_duration_minutes=max(int(total_duration_minutes or 30), 1),
        barbers=[barber],
        strict_schedule=strict_schedule,
        slot_step_minutes=slot_step_minutes,
    )
