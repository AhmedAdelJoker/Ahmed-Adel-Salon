"""Appointment analytics aggregates (range-scoped).

Pure read model over the same date vocabulary as the list and summary, so the
numbers on the board, the KPI strip and the analytics panel can never
disagree about which window they describe.
"""
from decimal import Decimal

from sqlalchemy import extract, func
from sqlalchemy.orm import Session

from app.models.appointment import Appointment
from app.models.appointment_service import AppointmentService
from app.models.employee import Employee
from app.schemas.appointment import (
    AppointmentAnalytics,
    HourBucket,
    NamedCount,
)
from app.services.appointments.date_filters import apply_appointment_date_filter
from app.services.appointments.status import CANCELLED_STATUSES, canonical_status


def get_appointment_analytics(
    db: Session,
    date_filter: str | None,
    start_date,
    end_date,
    barber_id: int | None = None,
) -> AppointmentAnalytics:
    base = apply_appointment_date_filter(
        db.query(Appointment), date_filter, start_date, end_date
    )
    if barber_id is not None:
        base = base.filter(Appointment.barber_id == barber_id)

    total = base.count()
    status_rows = (
        base.with_entities(Appointment.status, func.count(Appointment.id))
        .group_by(Appointment.status)
        .all()
    )
    by_status: dict[str, int] = {}
    for row_status, count in status_rows:
        key = canonical_status(row_status)
        by_status[key] = by_status.get(key, 0) + int(count)

    completed = by_status.get("done", 0) + by_status.get("completed", 0)
    cancelled = by_status.get("cancelled", 0) + by_status.get("auto_cancelled", 0)
    no_show = by_status.get("no_show", 0)
    no_show_rate = round(no_show * 100 / total, 1) if total else 0.0

    estimated_revenue = (
        base.with_entities(
            func.coalesce(func.sum(Appointment.total_estimated_price), 0)
        )
        .filter(Appointment.status.notin_(CANCELLED_STATUSES))
        .scalar()
        or Decimal("0")
    )

    hour_col = extract("hour", Appointment.appointment_time)
    hour_rows = (
        base.with_entities(hour_col, func.count(Appointment.id))
        .group_by(hour_col)
        .all()
    )
    peak_hours = sorted(
        (
            HourBucket(hour=int(hour), count=int(count))
            for hour, count in hour_rows
            if hour is not None
        ),
        key=lambda bucket: bucket.hour,
    )

    service_rows = (
        base.join(
            AppointmentService, AppointmentService.appointment_id == Appointment.id
        )
        .with_entities(
            AppointmentService.service_name_snapshot,
            func.count(AppointmentService.id),
        )
        .group_by(AppointmentService.service_name_snapshot)
        .order_by(func.count(AppointmentService.id).desc())
        .limit(6)
        .all()
    )
    top_services = [
        NamedCount(name=name or "خدمة", count=int(count))
        for name, count in service_rows
    ]

    barber_rows = (
        base.with_entities(Appointment.barber_id, func.count(Appointment.id))
        .group_by(Appointment.barber_id)
        .order_by(func.count(Appointment.id).desc())
        .limit(8)
        .all()
    )
    barber_ids = [row[0] for row in barber_rows if row[0] is not None]
    names: dict[int, str] = {}
    if barber_ids:
        for employee in (
            db.query(Employee).filter(Employee.id.in_(barber_ids)).all()
        ):
            names[employee.id] = employee.display_name or employee.full_name
    barber_load = [
        NamedCount(name=names.get(barber, "غير محدد"), count=int(count))
        for barber, count in barber_rows
    ]

    return AppointmentAnalytics(
        total=total,
        by_status=by_status,
        completed=completed,
        cancelled=cancelled,
        no_show=no_show,
        no_show_rate=no_show_rate,
        estimated_revenue=estimated_revenue,
        peak_hours=peak_hours,
        top_services=top_services,
        barber_load=barber_load,
    )
