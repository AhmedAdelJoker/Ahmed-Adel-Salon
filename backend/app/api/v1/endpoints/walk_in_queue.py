import logging

from fastapi.middleware.cors import CORSMiddleware
from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query, Response
from sqlalchemy.orm import Session, selectinload

from app.api.deps import (
    require_cashier_manager_owner,
    require_cashier_manager_owner_write,
    get_current_active_shift,
)
from app.core.customer_names import compose_customer_name
from app.core.employee_rules import is_service_provider_job_title
from app.core.rate_limit import rate_limit
from app.db.session import get_db
from app.models.customer import Customer, normalize_phone
from app.services.customer_archive_service import find_active_phone_conflict
from app.models.user import User
from app.models.walk_in_counter import WalkInCounter
from app.models.walk_in_queue import WalkInQueue
from app.models.pos_shift import PosShift
from app.models.service_session import ServiceSession
from app.schemas.walk_in_queue import WalkInQueueAssign, WalkInQueueCreate
from app.services.activity_service import log_activity
from app.services.session_service import convert_queue_to_session
from app.services.websocket import manager
from app.core.clock import salon_now, utc_now_naive
from sqlalchemy import func as sa_func
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

logger = logging.getLogger("app.walk_in_queue")

router = APIRouter(prefix="/walk-in-queue", tags=["Walk-in Queue"])

# Queue mutations are operational writes: the read alias admits accountants,
# so each mutation takes the explicit write gate plus a quota.
WALK_IN_WRITE_LIMIT = rate_limit("walk-in-write", max_requests=120, window_seconds=60)


def _ensure_assignable_employee(db: Session, employee_id: int | None) -> None:
    """The queue assigns chairs to people who can actually serve."""
    if employee_id is None:
        return
    from app.models.employee import Employee

    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الخبير غير موجود")
    if not employee.is_active or not (
        is_service_provider_job_title(employee.job_title)
        or str(employee.job_title or "").strip().lower() == "barber_assistant"
    ):
        raise HTTPException(
            status_code=400,
            detail="الموظف المحدد ليس مقدّم خدمة نشطًا",
        )


def _queue_eager_options():
    """Relationships `_serialize_queue_item` touches, loaded in batch.
    Without this the board list paid one lazy-load query per row per
    relationship (customer/service/requested/assigned)."""
    return (
        selectinload(WalkInQueue.customer),
        selectinload(WalkInQueue.service),
        selectinload(WalkInQueue.requested_employee),
        selectinload(WalkInQueue.assigned_employee),
    )


def _publish_walkin_event(row: WalkInQueue, action: str) -> None:
    """Sync publish (these handlers are `def`); a realtime failure must not
    fail the already-committed queue write. No frontend listener keys on a
    walk-in-specific name yet, so `walkin_updated` is the shared name."""
    try:
        manager.publish(
            {
                "event": "walkin_updated",
                "queue_id": row.id,
                "id": row.id,
                "ticket_no": row.ticket_no,
                "status": row.status,
                "action": action,
            }
        )
    except Exception:  # noqa: BLE001 - a failed broadcast must not fail the write
        logger.warning(
            "walk-in realtime event %s for queue %s could not be published",
            action,
            getattr(row, "id", None),
            exc_info=True,
        )


def _serialize_queue_item(db: Session, row: WalkInQueue):
    cust_name = (
        compose_customer_name(row.customer.first_name, row.customer.last_name)
        if row.customer
        else "Unknown"
    )
    return {
        "id": row.id,
        "customer_id": row.customer_id,
        "customer_name": cust_name,
        "ticket_no": row.ticket_no,
        "service_name": row.service.name if row.service else None,
        "requested_employee_id": row.requested_employee_id,
        "assigned_employee_id": row.assigned_employee_id,
        "requested_barber_name": (
            row.requested_employee.display_name if row.requested_employee else None
        ),
        "assigned_barber_name": (
            row.assigned_employee.display_name if row.assigned_employee else None
        ),
        "status": row.status,
        "estimated_wait_minutes": row.estimated_wait_minutes,
        "arrived_at": row.arrived_at,
        "shift_id": row.shift_id
    }


def _ensure_queue_customer(db: Session, payload: WalkInQueueCreate) -> Customer:
    if payload.customer_id is not None:
        customer = (
            db.query(Customer)
            .filter(Customer.customer_id == payload.customer_id)
            .first()
        )
        if not customer:
            raise HTTPException(status_code=404, detail="العميل غير موجود")
        return customer

    if not payload.customer_phone or not payload.customer_first_name:
        raise HTTPException(
            status_code=400,
            detail="الاسم ورقم الهاتف مطلوبان لإضافة عميل جديد إلى الطابور",
        )

    raw_phone = payload.customer_phone.strip()
    customer = find_active_phone_conflict(
        db, phone=raw_phone, normalized_phone=normalize_phone(raw_phone)
    )
    if customer:
        customer.first_name = payload.customer_first_name.strip()
        customer.last_name = (payload.customer_last_name or "").strip()
        customer.notes = payload.queue_note or customer.notes
        db.add(customer)
        db.flush()
        return customer

    customer = Customer(
        first_name=payload.customer_first_name.strip(),
        last_name=(payload.customer_last_name or "").strip(),
        phone=payload.customer_phone.strip(),
        email=payload.customer_email,
        notes=payload.queue_note,
    )
    db.add(customer)
    db.flush()
    return customer


@router.get("")
def list_queue(
    response: Response,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    skip: int = Query(0, ge=0),
    page: Optional[int] = Query(None, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=500),
    sort: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    # Phase 2: was returning ALL queue items unbounded
    query = db.query(WalkInQueue).options(*_queue_eager_options()).filter(
        WalkInQueue.status.in_(["waiting", "called", "in_service"])
    )

    if sort:
        sort_field = sort.lstrip("-")
        desc = sort.startswith("-")
        column = getattr(WalkInQueue, sort_field, None)
        if column is not None:
            query = query.order_by(column.desc() if desc else column.asc())
    else:
        query = query.order_by(WalkInQueue.id.asc())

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
    rows = query.offset(eff_offset).limit(eff_limit).all()
    return [_serialize_queue_item(db, r) for r in rows]


def _next_ticket_no(db: Session) -> str:
    """Atomic per-day ticket number via walk_in_counters (mirrors the
    invoice counter in invoices.py). ticket_no is globally unique, so the
    day counter is seeded from the highest number already issued across
    all rows — numbers keep their global `T-NNN` shape and never collide
    or repeat after deletes, unlike the old COUNT(*)+1."""
    counter_date = salon_now().date()
    last_existing = 0
    for (ticket_no,) in db.query(WalkInQueue.ticket_no).filter(
        WalkInQueue.ticket_no.like("T-%")
    ).all():
        try:
            last_existing = max(last_existing, int(str(ticket_no).rsplit("-", 1)[1]))
        except (TypeError, ValueError, IndexError):
            continue

    dialect_name = db.get_bind().dialect.name
    if dialect_name == "sqlite":
        statement = sqlite_insert(WalkInCounter).values(
            counter_date=counter_date,
            next_ticket=last_existing + 1,
        )
        statement = statement.on_conflict_do_update(
            index_elements=["counter_date"],
            set_={
                "next_ticket": sa_func.max(
                    WalkInCounter.__table__.c.next_ticket,
                    last_existing,
                )
                + 1
            },
        )
        db.execute(statement)
    elif dialect_name == "postgresql":
        statement = postgresql_insert(WalkInCounter).values(
            counter_date=counter_date,
            next_ticket=last_existing + 1,
        )
        statement = statement.on_conflict_do_update(
            index_elements=["counter_date"],
            set_={
                "next_ticket": sa_func.greatest(
                    WalkInCounter.__table__.c.next_ticket,
                    last_existing,
                )
                + 1
            },
        )
        db.execute(statement)
    else:
        counter = (
            db.query(WalkInCounter)
            .filter(WalkInCounter.counter_date == counter_date)
            .with_for_update()
            .first()
        )
        if counter is None:
            counter = WalkInCounter(
                counter_date=counter_date,
                next_ticket=last_existing,
            )
            db.add(counter)
        counter.next_ticket = max(counter.next_ticket, last_existing) + 1
        db.add(counter)

    db.flush()
    counter = (
        db.query(WalkInCounter)
        .filter(WalkInCounter.counter_date == counter_date)
        .first()
    )
    return f"T-{counter.next_ticket:03d}"


@router.post("", dependencies=[Depends(WALK_IN_WRITE_LIMIT)])
def add_to_queue(
    payload: WalkInQueueCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
    active_shift: PosShift = Depends(get_current_active_shift)
):
    # ERP Rule: Walk-ins must happen during an active shift
    _ensure_assignable_employee(db, payload.requested_barber_id)
    _ensure_assignable_employee(db, payload.assigned_barber_id)
    ticket_no = _next_ticket_no(db)
    customer = _ensure_queue_customer(db, payload)
    
    row = WalkInQueue(
        customer_id=customer.customer_id,
        service_id=payload.service_id,
        requested_employee_id=payload.requested_barber_id,
        assigned_employee_id=payload.assigned_barber_id,
        ticket_no=ticket_no,
        status="waiting",
        queue_note=payload.queue_note,
        estimated_wait_minutes=payload.estimated_wait_minutes,
        shift_id=active_shift.id,
        created_by_user_id=current_user.id
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    _publish_walkin_event(row, "created")
    return _serialize_queue_item(db, row)


@router.post("/{queue_id}/convert", dependencies=[Depends(WALK_IN_WRITE_LIMIT)])
def convert_to_session_route(
    queue_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write)
):
    row = db.query(WalkInQueue).filter(WalkInQueue.id == queue_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Queue item not found")
    
    if row.status == "converted":
        raise HTTPException(status_code=400, detail="Already converted")

    # Link session to the same shift
    session = convert_queue_to_session(db, queue_id, current_user.id)
    session.shift_id = row.shift_id
    
    row.status = "converted"
    row.converted_session_id = session.id
    
    log_activity(
        db,
        user_id=current_user.id,
        action="walk_in_converted",
        entity_type="walk_in_queue",
        entity_id=row.id,
        description=f"Walk-in ticket {row.ticket_no} converted to session {session.id}",
    )
    db.commit()
    db.refresh(row)
    _publish_walkin_event(row, "converted")
    return {
        "queue": _serialize_queue_item(db, row),
        "session_id": session.id,
        "appointment_id": session.appointment_id,
    }


@router.patch("/{queue_id}/call", dependencies=[Depends(WALK_IN_WRITE_LIMIT)])
def call_queue_ticket(
    queue_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    row = db.query(WalkInQueue).filter(WalkInQueue.id == queue_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Queue item not found")
    if row.status not in {"waiting", "called"}:
        raise HTTPException(status_code=400, detail="لا يمكن نداء هذه التذكرة في حالتها الحالية")

    row.status = "called"
    row.called_at = utc_now_naive()
    db.add(row)
    db.commit()
    db.refresh(row)
    _publish_walkin_event(row, "called")
    return _serialize_queue_item(db, row)


@router.patch("/{queue_id}/assign", dependencies=[Depends(WALK_IN_WRITE_LIMIT)])
def assign_queue_ticket(
    queue_id: int,
    payload: WalkInQueueAssign,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    row = db.query(WalkInQueue).filter(WalkInQueue.id == queue_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Queue item not found")
    if row.status in {"converted", "cancelled"}:
        raise HTTPException(status_code=400, detail="لا يمكن تعديل تذكرة مؤرشفة أو ملغاة")

    _ensure_assignable_employee(db, payload.assigned_barber_id)
    row.assigned_employee_id = payload.assigned_barber_id
    db.add(row)
    db.commit()
    db.refresh(row)
    _publish_walkin_event(row, "assigned")
    return _serialize_queue_item(db, row)


@router.patch("/{queue_id}/cancel", dependencies=[Depends(WALK_IN_WRITE_LIMIT)])
def cancel_queue_ticket(
    queue_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    row = db.query(WalkInQueue).filter(WalkInQueue.id == queue_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Queue item not found")
    if row.status == "converted":
        raise HTTPException(status_code=400, detail="لا يمكن إلغاء تذكرة تم تحويلها إلى جلسة")

    row.status = "cancelled"
    db.add(row)
    db.commit()
    db.refresh(row)
    _publish_walkin_event(row, "cancelled")
    return _serialize_queue_item(db, row)


@router.post("/{queue_id}/start-service", dependencies=[Depends(WALK_IN_WRITE_LIMIT)])
def start_queue_service(
    queue_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    row = db.query(WalkInQueue).filter(WalkInQueue.id == queue_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Queue item not found")
    if row.status in {"converted", "cancelled"}:
        raise HTTPException(status_code=400, detail="لا يمكن بدء الخدمة لهذه التذكرة")

    row.status = "in_service"
    row.service_started_at = utc_now_naive()
    db.add(row)
    db.commit()
    db.refresh(row)
    _publish_walkin_event(row, "in_service")
    return _serialize_queue_item(db, row)



