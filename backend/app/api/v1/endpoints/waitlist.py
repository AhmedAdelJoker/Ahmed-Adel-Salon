from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status, Query, Response
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.db.session import get_db
from app.core.employee_rules import is_service_provider_job_title
from app.core.rate_limit import rate_limit
from app.services.appointments.slot_rules import (
    coerce_slot_time,
    ensure_available_slot,
    translate_slot_integrity_error,
)
from app.models.waitlist_entry import WaitlistEntry
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.service import Service
from app.models.user import User
from app.schemas.waitlist_entry import (
    WaitlistEntryCreate,
    WaitlistEntryRead,
    WaitlistEntryUpdate,
)
from app.api.deps import require_cashier_manager_owner, require_cashier_manager_owner_write

router = APIRouter(prefix="/waitlist", tags=["Waitlist"])

# Writes are throttled and gated by the explicit write role set: the read
# alias admits accountants, who are read/audit only.
WAITLIST_WRITE_LIMIT = rate_limit("waitlist-write", max_requests=120, window_seconds=60)


def waitlist_eager_options() -> tuple:
    """Eager-load options for queries whose rows go through `_waitlist_to_read`.

    A function, not a constant: building the options resolves string-named
    relationships through SQLAlchemy's class registry, which is only fully
    populated once every model module has been imported.

    Same reasoning as the appointments list — the relationships were already
    declared, so two extra queries for the whole page replace two per row. A
    500-entry waitlist went from 1,001 queries to 3.
    """
    return (
        selectinload(WaitlistEntry.customer),
        selectinload(WaitlistEntry.barber),
    )

def _waitlist_to_read(db: Session, entry: WaitlistEntry) -> WaitlistEntryRead:
    """Serialises one entry, reading the relationships instead of querying.

    `db` is retained for call-site compatibility. A caller that has not
    eager-loaded falls back to a lazy load rather than failing; list endpoints
    should use `.options(*waitlist_eager_options())`.
    """
    customer = entry.customer
    barber = entry.barber

    return WaitlistEntryRead(
        id=entry.id,
        customer_id=entry.customer_id,
        barber_id=entry.barber_id,
        preferred_date=entry.preferred_date,
        preferred_time_start=entry.preferred_time_start,
        preferred_time_end=entry.preferred_time_end,
        service_ids=entry.service_ids,
        notes=entry.notes,
        status=entry.status,
        priority=entry.priority,
        notification_sent=entry.notification_sent,
        notification_sent_at=entry.notification_sent_at,
        converted_to_appointment_id=entry.converted_to_appointment_id,
        created_at=entry.created_at,
        updated_at=entry.updated_at,
        customer_name=f"{customer.first_name} {customer.last_name}".strip() if customer else "غير معروف",
        customer_phone=customer.phone if customer else None,
        barber_name=barber.display_name if barber else None,
    )


@router.get("", response_model=List[WaitlistEntryRead])
def list_waitlist_entries(
    response: Response,
    target_date: Optional[date] = None,
    status_filter: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    skip: int = Query(0, ge=0),
    page: Optional[int] = Query(None, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=500),
    sort: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    # Phase 2: was returning ALL entries unbounded
    query = db.query(WaitlistEntry).options(*waitlist_eager_options())

    if target_date:
        query = query.filter(WaitlistEntry.preferred_date == target_date)

    if status_filter:
        query = query.filter(WaitlistEntry.status == status_filter)
    else:
        query = query.filter(WaitlistEntry.status.in_(["waiting", "notified"]))

    if sort:
        sort_field = sort.lstrip("-")
        desc = sort.startswith("-")
        column = getattr(WaitlistEntry, sort_field, None)
        if column is not None:
            query = query.order_by(column.desc() if desc else column.asc())
    else:
        query = query.order_by(
            WaitlistEntry.priority.desc(),
            WaitlistEntry.created_at.asc(),
        )

    eff_offset = offset
    eff_limit = limit
    if page is not None and page_size is not None:
        eff_offset = (page - 1) * page_size
        eff_limit = page_size
    elif skip > 0:
        eff_offset = skip

    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)
    return [_waitlist_to_read(db, entry) for entry in query.offset(eff_offset).limit(eff_limit).all()]


@router.post(
    "",
    response_model=WaitlistEntryRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(WAITLIST_WRITE_LIMIT)],
)
def create_waitlist_entry(
    payload: WaitlistEntryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    # Validate customer exists
    customer = db.query(Customer).filter(Customer.customer_id == payload.customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")

    # Validate barber if provided
    if payload.barber_id:
        barber = db.query(Employee).filter(Employee.id == payload.barber_id).first()
        if not barber:
            raise HTTPException(status_code=404, detail="الخبير غير موجود")
        if not barber.is_active or not is_service_provider_job_title(barber.job_title):
            raise HTTPException(
                status_code=400,
                detail="الموظف المحدد ليس مقدّم خدمة نشطًا",
            )

    # Validate services if provided
    if payload.service_ids:
        for sid in payload.service_ids:
            service = db.query(Service).filter(Service.id == sid).first()
            if not service:
                raise HTTPException(status_code=404, detail=f"الخدمة {sid} غير موجودة")

    import json
    entry = WaitlistEntry(
        customer_id=payload.customer_id,
        barber_id=payload.barber_id,
        preferred_date=payload.preferred_date,
        preferred_time_start=payload.preferred_time_start,
        preferred_time_end=payload.preferred_time_end,
        service_ids=json.dumps(payload.service_ids) if payload.service_ids else None,
        notes=payload.notes,
        priority=payload.priority,
        status="waiting",
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    return _waitlist_to_read(db, entry)


@router.get("/{entry_id}", response_model=WaitlistEntryRead)
def get_waitlist_entry(
    entry_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    entry = db.query(WaitlistEntry).options(*waitlist_eager_options()).filter(WaitlistEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="القيد غير موجود في قائمة الانتظار")
    return _waitlist_to_read(db, entry)


@router.patch(
    "/{entry_id}",
    response_model=WaitlistEntryRead,
    dependencies=[Depends(WAITLIST_WRITE_LIMIT)],
)
def update_waitlist_entry(
    entry_id: int,
    payload: WaitlistEntryUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    entry = db.query(WaitlistEntry).options(*waitlist_eager_options()).filter(WaitlistEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="القيد غير موجود في قائمة الانتظار")

    if payload.status is not None:
        entry.status = payload.status
    if payload.priority is not None:
        entry.priority = payload.priority
    if payload.notes is not None:
        entry.notes = payload.notes
    if payload.barber_id is not None:
        barber = db.query(Employee).filter(Employee.id == payload.barber_id).first()
        if not barber:
            raise HTTPException(status_code=404, detail="الخبير غير موجود")
        if not barber.is_active or not is_service_provider_job_title(barber.job_title):
            raise HTTPException(
                status_code=400,
                detail="الموظف المحدد ليس مقدّم خدمة نشطًا",
            )
        entry.barber_id = payload.barber_id

    db.commit()
    db.refresh(entry)

    return _waitlist_to_read(db, entry)


@router.delete(
    "/{entry_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(WAITLIST_WRITE_LIMIT)],
)
def delete_waitlist_entry(
    entry_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    entry = db.query(WaitlistEntry).options(*waitlist_eager_options()).filter(WaitlistEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="القيد غير موجود في قائمة الانتظار")

    entry.status = "cancelled"
    db.commit()


class ConvertToAppointmentPayload(BaseModel):
    barber_id: int
    appointment_date: date
    appointment_time: str


@router.post(
    "/{entry_id}/convert",
    response_model=dict,
    dependencies=[Depends(WAITLIST_WRITE_LIMIT)],
)
def convert_waitlist_to_appointment(
    entry_id: int,
    payload: ConvertToAppointmentPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    """Convert a waitlist entry to an actual appointment."""
    entry = db.query(WaitlistEntry).options(*waitlist_eager_options()).filter(WaitlistEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="القيد غير موجود في قائمة الانتظار")

    if entry.status not in ["waiting", "notified"]:
        raise HTTPException(status_code=400, detail="لا يمكن تحويل هذا القيد")

    # Create the appointment
    #
    # This line used to be:
    #     from app.api.v1.endpoints.appointments import _create_recurring_instances
    # That symbol does not exist anywhere in the repository, and it was never used
    # in this function either — so the waitlist-to-appointment conversion raised
    # ImportError before it could create anything. Recurrence is still a stub
    # (`RecurrencePattern` in booking_enums.py is referenced by no code); when it
    # is built it belongs here, after `db.flush()` and alongside the
    # AppointmentService rows below.
    from app.models.appointment import Appointment
    from app.models.appointment_service import AppointmentService
    
    import json
    service_ids = json.loads(entry.service_ids) if entry.service_ids else []

    # Calculate total duration and price
    total_duration = 0
    total_price = 0
    services_to_add = []
    for sid in service_ids:
        service = db.query(Service).filter(Service.id == sid).first()
        if service:
            total_duration += service.duration_minutes or 30
            total_price += float(service.price or 0)
            services_to_add.append(service)

    if total_duration == 0:
        total_duration = 30

    # The entry only says "wants these services": the chair, the slot and the
    # shop hours were never checked on conversion, so a waiting ticket could
    # land on top of a busy barber or outside opening hours (and a race
    # surfaced as a 500). Same rules as every other booking write path.
    barber = db.query(Employee).filter(Employee.id == payload.barber_id).first()
    if barber is None:
        raise HTTPException(status_code=404, detail="الخبير غير موجود")
    if not barber.is_active or not (
        is_service_provider_job_title(barber.job_title)
        or str(barber.job_title or "").strip().lower() == "barber_assistant"
    ):
        raise HTTPException(
            status_code=400,
            detail="الموظف المحدد ليس مقدّم خدمة نشطًا ولا يمكن إسناد الموعد إليه",
        )
    appointment_time = coerce_slot_time(payload.appointment_time)
    ensure_available_slot(
        db,
        barber_id=barber.id,
        appointment_date=payload.appointment_date,
        appointment_time=appointment_time,
        duration_minutes=total_duration,
    )

    appointment = Appointment(
        customer_id=entry.customer_id,
        barber_id=payload.barber_id,
        appointment_date=payload.appointment_date,
        appointment_time=appointment_time,
        status="pending",
        notes=entry.notes,
        booking_source="shop",
        total_estimated_price=total_price,
        total_estimated_duration_minutes=total_duration,
        created_by_user_id=getattr(current_user, "id", None),
        updated_by_user_id=getattr(current_user, "id", None),
    )
    db.add(appointment)
    db.flush()

    # Add services
    for service in services_to_add:
        db.add(AppointmentService(
            appointment_id=appointment.id,
            service_id=service.id,
            service_name_snapshot=service.name,
            price_snapshot=service.price,
            duration_snapshot_minutes=service.duration_minutes or 30,
            quantity=1,
            is_active=True,
            is_changed=False,
        ))

    # Update waitlist entry
    entry.status = "booked"
    entry.converted_to_appointment_id = appointment.id

    try:
        db.commit()
    except IntegrityError as exc:
        translate_slot_integrity_error(db, exc)

    return {
        "message": "تم تحويل القيد إلى حجز بنجاح",
        "appointment_id": appointment.id,
    }
