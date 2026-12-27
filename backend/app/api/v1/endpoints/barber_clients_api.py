"""Barber clients surface: my clients (create/list) and my working hours.

Mounted by the barber facade (``barber.py``).
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy import func, or_
from datetime import date, datetime, timedelta
from typing import Any, List, Optional
from decimal import Decimal, ROUND_HALF_UP
import logging

from app.services.websocket import manager

from app.api import deps
from app.models.invoice import Invoice
from app.models.employee import Employee
from app.models.employee_working_hour import EmployeeWorkingHour
from app.models.appointment import Appointment
from app.models.appointment_tip import AppointmentTip
from app.core.booking_status import (
    bump_appointment_version,
    transition_permission_denied,
)
from app.models.appointment_service import AppointmentService
from app.models.customer import Customer, normalize_phone
from app.services.customer_archive_service import find_active_phone_conflict
from app.models.month_closure import MonthClosure
from app.models.salary_advance import SalaryAdvance
from app.models.employee_presence_log import EmployeePresenceLog
from app.core.clock import as_utc_naive, salon_day_bounds_utc, salon_now, utc_now_naive
from app.core.pos import normalize_payment_method
from app.services.loyalty_service import sweep_expired_points
from app.schemas.dashboard import BarberStatsRead
from app.services import report_cache
from pydantic import BaseModel, ConfigDict
from app.api.v1.endpoints.barber_common import (
    WorkingHoursPayload,
    ClientPayload,
    _get_barber,
    _SUPERVISOR_ROLES,
)
router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/clients")
def get_barber_clients(
    response: Response = None,
    q: Optional[str] = Query(None, description="Name/phone search (server-side)"),
    limit: int = Query(100, ge=1, le=500, description="Max rows this page"),
    offset: int = Query(0, ge=0, description="Rows to skip"),
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Customers who had appointments with this barber.

    Archived customers are excluded. `Customer.is_deleted` is a shop-wide
    soft-delete, and every other customer list in the codebase filters it
    (`customers.py:52`, `dashboard.py:55`) — this one did not, so a customer the
    shop had archived stayed in the barber's client list forever, with their
    history intact, still bookable from this screen.
    """
    barber_id = _get_barber(db, current_user)

    # Was: collect every matching customer id in Python, then
    # `Customer.customer_id.in_(ids)` -- two round trips and a SQL statement whose
    # parameter list grows with the shop's whole client history. SQLite caps
    # bound parameters per statement, so a busy barber eventually hit
    # "too many SQL variables" and the endpoint failed outright. An explicit
    # join has no such ceiling and does it in one query.
    # Bounded and searchable server-side: this used to return the barber's
    # entire history in one payload (thousands of cards for a salon veteran),
    # filtered client-side on the page. `q` matches per word against first /
    # last name or phone; `X-Total-Count` carries the full match count.
    query = (
        db.query(Customer)
        .join(Appointment, Appointment.customer_id == Customer.customer_id)
        .filter(
            Appointment.barber_id == barber_id,
            Customer.is_deleted == False,  # noqa: E712 -- SQL, not Python
        )
        .distinct()
    )

    term = (q or "").strip()
    if term:
        for word in term.split():
            pattern = f"%{word}%"
            query = query.filter(
                or_(
                    Customer.first_name.ilike(pattern),
                    Customer.last_name.ilike(pattern),
                    Customer.phone.contains(word),
                )
            )

    if response is not None:
        response.headers["X-Total-Count"] = str(query.count())

    customers = (
        query.order_by(
            Customer.first_name.asc(),
            Customer.last_name.asc(),
            Customer.customer_id.asc(),
        )
        .offset(offset)
        .limit(limit)
        .all()
    )
    if sweep_expired_points(db, customers):
        db.commit()
    return [
        {
            "id": c.customer_id,
            "name": f"{c.first_name} {c.last_name}".strip(),
            "phone": c.phone or "",
            "email": c.email or "",
            "notes": c.notes or "",
            "visits": c.visits_count or 0,
            "loyalty_points": float(c.loyalty_points or 0),
        }
        for c in customers
    ]




@router.post("/clients")
def create_barber_client(
    payload: ClientPayload,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Create a new customer record."""
    phone = (payload.phone or "").strip()
    if phone:
        # Canonical normalized identity, same precheck as the customers
        # endpoints: without it a spelling variant of an existing number
        # inserted a duplicate and collided with the phone_norm unique
        # index at commit as an opaque 500.
        conflict = find_active_phone_conflict(
            db, phone=phone, normalized_phone=normalize_phone(phone)
        )
        if conflict:
            raise HTTPException(
                status_code=409,
                detail=(
                    "رقم الهاتف مسجل بالفعل للعميل "
                    f"{conflict.first_name} {conflict.last_name}"
                ),
            )
    parts = (payload.name or "").strip().split(maxsplit=1)
    first_name = parts[0] if parts else payload.name or "عميل"
    last_name = parts[1] if len(parts) > 1 else ""
    customer = Customer(
        first_name=first_name,
        last_name=last_name,
        phone=payload.phone or "",
        email=payload.email,
        notes=payload.notes,
    )
    db.add(customer)
    db.commit()
    db.refresh(customer)
    return {
        "id": customer.customer_id,
        "name": f"{customer.first_name} {customer.last_name}".strip(),
        "phone": customer.phone or "",
        "email": customer.email or "",
        "notes": customer.notes or "",
        "visits": customer.visits_count or 0,
        "loyalty_points": float(customer.loyalty_points or 0),
    }




@router.put("/clients/{client_id}")
def update_barber_client(
    client_id: int,
    payload: ClientPayload,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Update an existing customer record.

    ## Ownership

    `Customer` is a **shop-wide** record, not a per-barber one. The previous
    guard only asked "has this barber ever had an appointment with this
    customer?" — a *read* relationship — and then let the barber **write** to the
    shared row. So any barber who had served someone once could permanently
    rewrite that customer's name, phone and email, corrupting the address book
    for every other barber and the cashier, with no audit trail.

    Editing shared identity data is therefore manager-only. A barber who needs to
    correct a customer's details gets a 403 explaining who to ask, rather than
    silently editing a record three other people depend on.

    ## Name handling

    The name used to be split with `split(maxsplit=1)` and `last_name` was set
    to `""` whenever the result had only one part — so typing a single-word name
    into the dialog **silently erased the customer's surname**. A field the
    client did not intend to change was being cleared.
    """
    customer = db.query(Customer).filter(Customer.customer_id == client_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")

    is_supervisor = getattr(current_user, "role", None) in _SUPERVISOR_ROLES
    if not is_supervisor:
        # Managers own the shop and may correct the shared record.
        raise HTTPException(
            status_code=403,
            detail="تعديل بيانات العميل يتم من الإدارة فقط، تواصل مع المدير لتعديل الاسم أو رقم الهاتف.",
        )

    new_name = (payload.name or "").strip()
    if new_name:
        parts = new_name.split(maxsplit=1)
        customer.first_name = parts[0]
        # Only overwrite the surname when the payload actually carries one, so a
        # single-word edit does not blank an existing surname.
        if len(parts) > 1:
            customer.last_name = parts[1]

    if payload.phone is not None:
        new_phone = payload.phone.strip()
        if new_phone:
            # Same canonical precheck as create: renaming onto a taken
            # number used to surface as an unhandled IntegrityError (500)
            # instead of the customers endpoint's 409.
            conflict = find_active_phone_conflict(
                db,
                phone=new_phone,
                normalized_phone=normalize_phone(new_phone),
                exclude_ids=(customer.customer_id,),
            )
            if conflict:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "رقم الهاتف مسجل بالفعل للعميل "
                        f"{conflict.first_name} {conflict.last_name}"
                    ),
                )
        customer.phone = payload.phone
    if payload.email is not None:
        customer.email = payload.email
    if payload.notes is not None:
        customer.notes = payload.notes

    sweep_expired_points(db, [customer])
    db.commit()
    db.refresh(customer)
    return {
        "id": customer.customer_id,
        "name": f"{customer.first_name} {customer.last_name or ''}".strip(),
        "phone": customer.phone or "",
        "email": customer.email or "",
        "notes": customer.notes or "",
        "visits": customer.visits_count or 0,
        "loyalty_points": float(customer.loyalty_points or 0),
    }




@router.get("/working-hours")
def get_my_working_hours(
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Get working hours for the logged-in barber, keyed by day name."""
    barber_id = _get_barber(db, current_user)
    hours = db.query(EmployeeWorkingHour).filter(
        EmployeeWorkingHour.employee_id == barber_id
    ).order_by(EmployeeWorkingHour.day_of_week.asc()).all()

    # Python weekday() order (Monday=0) — the convention every reader of
    # employee_working_hours uses (late engine, absence, payroll metrics).
    # This list used to start at "sunday", so hours saved here were read
    # against the wrong day by the punch engine.
    day_names = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    result = {}
    for i, name in enumerate(day_names):
        result[name] = {"is_open": False, "open_time": "09:00", "close_time": "22:00"}
    for h in hours:
        name = day_names[h.day_of_week] if 0 <= h.day_of_week <= 6 else "saturday"
        result[name] = {
            "is_open": h.is_active,
            "open_time": h.start_time.strftime("%H:%M") if h.start_time else "09:00",
            "close_time": h.end_time.strftime("%H:%M") if h.end_time else "22:00",
        }
    return {"working_hours": result}




@router.post("/working-hours")
def save_my_working_hours(
    payload: WorkingHoursPayload,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Replace the working hours for the logged-in barber."""
    from datetime import time as dtime
    barber_id = _get_barber(db, current_user)
    # Python weekday() order (Monday=0) — the convention every reader of
    # employee_working_hours uses (late engine, absence, payroll metrics).
    # This list used to start at "sunday", so hours saved here were read
    # against the wrong day by the punch engine.
    day_names = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    db.query(EmployeeWorkingHour).filter(EmployeeWorkingHour.employee_id == barber_id).delete()

    days = payload.working_hours
    if isinstance(days, dict):
        days = [dict(item, **{"day_name": name}) for name, item in days.items()]

    for item in days or []:
        day_name = item.get("day_name") or item.get("day")
        day_of_week = day_names.index(day_name) if day_name in day_names else 0
        def _parse_t(v):
            try:
                return dtime.fromisoformat(str(v)[:5])
            except Exception:
                return dtime(9, 0)
        is_open = item.get("is_open", True)
        if is_open is False:
            continue
        db.add(EmployeeWorkingHour(
            employee_id=barber_id,
            day_of_week=day_of_week,
            start_time=_parse_t(item.get("open_time", item.get("start_time", "09:00"))),
            end_time=_parse_t(item.get("close_time", item.get("end_time", "22:00"))),
            is_active=True,
        ))
    db.commit()
    return {"message": "تم حفظ ساعات العمل"}
