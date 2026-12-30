"""Appointment serialization and eager-loading.

Split out of the router: every list/detail endpoint serializes through these
helpers, and keeping them here lets the router focus on HTTP concerns.
"""
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.appointment import Appointment
from app.schemas.appointment import AppointmentRead


def appointment_eager_options() -> tuple:
    """Eager-load options for any query whose rows go through `appointment_to_read`.

    A function rather than a module-level constant on purpose. Building the
    options resolves the string-named relationships (`"Customer"`, `"Employee"`),
    which touches SQLAlchemy's class registry. At import time the registry is
    only partly populated and this raises `KeyError` for a model that has not
    been reached yet. Deferring construction to call time means every model is
    loaded and the lookup cannot fail.

    `selectinload` rather than `joinedload` for the two many-to-one
    relationships: joinedload would multiply rows by the number of appointments
    per customer, so the paginated queries would then limit the wrong thing.
    With selectinload the relationship costs two extra queries for the whole
    page instead of two per row — a 500-row page goes from 1,001 queries to 3.

    `invoices` is included because callers count it (the per-barber day view
    reports how many appointments are invoiced). It is a has-many, so it costs
    one batched query for the page; without it that caller would lazy-load per
    row, and `.first()` on a has-many raises when more than one exists.
    """
    return (
        joinedload(Appointment.services),
        selectinload(Appointment.customer),
        selectinload(Appointment.barber),
        selectinload(Appointment.invoices),
    )


def appointment_to_read(db: Session, appointment: Appointment) -> AppointmentRead:
    """Serialises one appointment.

    Reads `customer` and `barber` off the relationship rather than issuing a
    query per row. The relationships were already declared; the serializer was
    simply ignoring them, so every list endpoint paid two extra round trips per
    appointment — up to a thousand on a 500-row page, and repeated at nine call
    sites.

    `db` is kept in the signature because it is part of a wider call-site
    contract, and because a caller that has not eager-loaded will fall back to
    SQLAlchemy's lazy load rather than erroring. List endpoints must use
    `.options(*appointment_eager_options())` to get the batched behaviour.
    """
    customer = appointment.customer
    barber = appointment.barber
    return AppointmentRead(
        id=appointment.id,
        customer_id=appointment.customer_id,
        barber_id=appointment.barber_id,
        appointment_date=appointment.appointment_date,
        appointment_time=appointment.appointment_time,
        status=appointment.status,
        version=getattr(appointment, "version", 1) or 1,
        notes=appointment.notes,
        cancellation_reason=appointment.cancellation_reason,
        booking_source=appointment.booking_source or "shop",
        total_estimated_price=appointment.total_estimated_price,
        total_estimated_duration_minutes=appointment.total_estimated_duration_minutes,
        confirmation_sent=appointment.confirmation_sent,
        reminder_24h_sent=appointment.reminder_24h_sent,
        reminder_2h_sent=appointment.reminder_2h_sent,
        created_at=appointment.created_at,
        updated_at=appointment.updated_at,
        started_at=getattr(appointment, "started_at", None),
        checked_in_at=getattr(appointment, "checked_in_at", None),
        customer_name=(f"{customer.first_name or ''} {customer.last_name or ''}".strip() if customer else "عميل مجهول"),
        customer_phone=customer.phone if customer else None,
        barber_name=(barber.display_name or barber.full_name) if barber else "غير محدد",
        services=appointment.services or [],
    )


def appointment_duration_minutes(appointment: Appointment) -> int:
    """Estimated duration, falling back to the service snapshots then 30 min."""
    total = getattr(appointment, "total_estimated_duration_minutes", None)
    if total:
        return int(total)
    services_total = sum(
        (getattr(s, "duration_snapshot_minutes", 0) or 0) * (getattr(s, "quantity", 1) or 1)
        for s in (getattr(appointment, "services", None) or [])
    )
    return services_total or 30
