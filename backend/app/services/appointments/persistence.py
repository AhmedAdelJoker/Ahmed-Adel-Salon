"""Appointment persistence helpers: optimistic locking, service-line
rebuilds and guarded lookups shared by every write path.

Split from the appointments router.
"""
from decimal import Decimal
from fastapi import HTTPException
from sqlalchemy.orm import Session
from app.core.errors import http_error
from app.core.locking import lock_one
from app.models.employee import Employee
from app.models.service import Service
from app.models.appointment import Appointment
from app.models.appointment_service import AppointmentService
from app.services.appointments.serialization import appointment_eager_options

def ensure_appointment_version(
    db: Session, appointment: Appointment, expected_version: int | None
) -> None:
    """Optimistic-locking gate for staff mutation endpoints.

    When the client sends the version it read, take the appointment row
    lock (serializing concurrent editors on engines with row locks),
    refresh to the latest committed state, and compare. A mismatch means
    someone else changed the booking since the client's screen loaded —
    reject with a structured 409 instead of silently overwriting their
    edit. No expected version = legacy behaviour (the counter still
    advances via `bump_appointment_version` at each mutation site).
    """
    if expected_version is None:
        # Legacy clients (older bundles, scripts) carry no version. The
        # frontend already sends it on every staff mutation it performs;
        # refusing version-less writes outright would break those callers
        # for a lost-update window they cannot act on. The counter still
        # advances at every mutation site, so a version-aware client is
        # protected the moment it reads the row.
        return
    lock_one(db, Appointment, appointment.id)
    db.refresh(appointment)
    current_version = int(getattr(appointment, "version", 1) or 1)
    if current_version != int(expected_version):
        raise http_error(
            409,
            "APPOINTMENT_VERSION_CONFLICT",
            "تم تعديل هذا الحجز من مكان آخر — حدّث الصفحة ثم أعد المحاولة",
            appointment_id=appointment.id,
            current_version=current_version,
        )


def parse_expected_version(payload: dict) -> int | None:
    """Expected-version extraction for the free-form PATCH payload.

    Accepts `version` (canonical) or `expectedVersion` (camelCase clients);
    a non-integer value is a client bug, answered 422 rather than silently
    skipping the optimistic-lock check.
    """
    raw = payload.get("version", payload.get("expectedVersion"))
    if raw is None:
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=422,
            detail="صيغة رقم نسخة الحجز غير صحيحة.",
        ) from None


def rebuild_appointment_services(db: Session, appointment: Appointment, items: list):
    total_price = Decimal("0.00")
    total_duration = 0
    rows = []

    # Phase 2: this loop ran one Service query per item. Fetching the distinct
    # service set first turns a 6-service rebooking from 6 queries into 1.
    service_ids = set()
    for item in items:
        sid = (item.get("serviceId") or item.get("service_id")) if isinstance(item, dict) else (getattr(item, "service_id", None) or getattr(item, "serviceId", None))
        if sid is not None:
            service_ids.add(sid)
    services_by_id = {}
    if service_ids:
        services_by_id = {
            s.id: s for s in db.query(Service).filter(Service.id.in_(service_ids)).all()
        }

    for item in items:
        service_id = (item.get("serviceId") or item.get("service_id")) if isinstance(item, dict) else (getattr(item, "service_id", None) or getattr(item, "serviceId", None))
        quantity = item.get("quantity", 1) if isinstance(item, dict) else getattr(item, "quantity", 1)

        service = services_by_id.get(service_id)
        if not service:
            # Was silently skipped, which created service-less bookings with a
            # 0.00 estimate. The invoice path already rejects this; align.
            raise HTTPException(
                status_code=400,
                detail=f"الخدمة غير موجودة: {service_id}. يرجى اختيار خدمات صالحة من القائمة.",
            )

        qty = quantity or 1
        price = Decimal(str(service.price or 0))
        duration = int(getattr(service, "duration_minutes", 30) or 30)
        total_price += price * qty
        total_duration += duration * qty
        rows.append(AppointmentService(appointment_id=appointment.id, service_id=service.id, service_name_snapshot=service.name, price_snapshot=price, duration_snapshot_minutes=duration, quantity=qty, is_active=True, is_changed=False))

    # Delete only after every item has validated, so an unknown service
    # raises without leaving the appointment with its old rows already gone
    # inside a session the caller might reuse.
    db.query(AppointmentService).filter(AppointmentService.appointment_id == appointment.id).delete()
    db.add_all(rows)
    appointment.total_estimated_price = total_price
    appointment.total_estimated_duration_minutes = total_duration


def get_manageable_appointment(
    db: Session,
    appointment_id: int,
) -> Appointment:
    appointment = (
        db.query(Appointment)
        .options(*appointment_eager_options())
        .filter(Appointment.id == appointment_id)
        .first()
    )
    if not appointment:
        raise HTTPException(status_code=404, detail="الحجز غير موجود")
    return appointment


def ensure_existing_barber(db: Session, barber_id: int | None):
    if not barber_id:
        return None
    barber = db.query(Employee).filter(Employee.id == barber_id).first()
    if not barber:
        raise HTTPException(status_code=404, detail="الخبير غير موجود")
    return barber
