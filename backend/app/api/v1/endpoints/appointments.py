import logging
from pathlib import Path
from datetime import date, datetime, timedelta, time
from decimal import Decimal
from typing import List, Optional, Union
import io

from fastapi import APIRouter, Depends, HTTPException, Response, status, Query
from fastapi.responses import FileResponse, StreamingResponse
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from sqlalchemy import func, or_
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.db.session import get_db
from app.core.booking_status import (
    bump_appointment_version,
    holds_barber_time,
)
from app.core.errors import http_error
from app.core.locking import lock_one
from app.core.rate_limit import rate_limit
from app.models.user import User
from app.models.employee import Employee
from app.models.customer import Customer, normalize_phone as normalize_customer_phone
from app.models.service import Service
from app.models.appointment import Appointment
from app.models.appointment_service import AppointmentService
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.invoice_counter import InvoiceCounter
from app.models.business_settings import BusinessSettings
from app.core.clock import salon_now
from app.core.pos import normalize_payment_instrument
from app.core.employee_rules import SERVICE_PROVIDER_JOB_TITLES, normalize_phone
from app.core.working_hours import day_key, resolve_window, window_minutes
from app.services.appointments import status as appointment_status_rules
from app.services.appointments.date_filters import apply_appointment_date_filter
from app.services.appointments.serialization import (
    appointment_duration_minutes,
    appointment_eager_options,
    appointment_to_read,
)
from app.services.appointments.status import (
    CANCELLED_STATUSES,
    EARLY_STATUSES,
    OPEN_STATUSES,
    apply_cancellation_count,
    canonical_status,
    cancellation_count_delta,
)
from app.models.service_session import ServiceSession
from app.utils.arabic_pdf import fix_arabic, ensure_pdf_font

# Backwards-compatible alias: bookings.py and reception_board.py still import
# the serializer under its pre-refactor name.
_appointment_to_read = appointment_to_read

from app.schemas.appointment import (
    AppointmentAssignBarberPayload,
    AppointmentCreate,
    AppointmentFastWalkinCreate,
    AppointmentListEnvelope,
    AppointmentMovePayload,
    AppointmentRead,
    AppointmentServiceItemCreate,
    AppointmentStatusHistoryRead,
    AppointmentStatusUpdate,
    AppointmentSummary,
    AppointmentUpdate,
    BarberAppointmentsResponse,
    BarberAppointmentStats,
    validate_booking_source,
)
from app.schemas.invoice import (
    InvoiceItemManualCreate,
    InvoiceManualCreate,
    IssueInvoiceResponse,
)

from app.api.deps import (
    ensure_page_access,
    require_any_staff,
    require_cashier_manager_owner_write,
    require_owner,
    require_roles,
)
from app.services.activity_service import log_activity
from app.services.invoice_number_service import generate_invoice_no
from app.services.meta_whatsapp_service import (
    send_appointment_reminder_24h_template,
    send_appointment_reminder_2h_template,
    send_text_message,
)
from app.services.pdf_service import generate_invoice_pdf
from app.services.inventory_service import deduct_stock_for_invoice
from app.services.loyalty_service import update_customer_loyalty
from app.services.websocket import manager
from app.core.roles import normalize_role
from app.services.expense_governance import ensure_month_open
from app.services.financial_policy import get_financial_policy
from app.services.manager_approval_service import (
    PURPOSE_INVOICE_CREATE,
    consume_manager_approval,
)
from app.services.pos_checkout_service import (
    PosCheckoutService,
    current_shift_for,
    ensure_appointment_not_invoiced,
    existing_invoice_for_appointment,
    line_commission_amount,
    raise_appointment_already_invoiced,
)

import json

logger = logging.getLogger("app.appointments")


def log_booking_change(db: Session, appointment_id: int, user_id: int | None, action: str, old_val: dict = None, new_val: dict = None):
    # Canonical audit sink is activity_logs (the table /activity-logs reads).
    # This used to write the separate booking_audit_logs table that nothing
    # ever read back — booking changes were invisible in the audit page.
    from app.models.activity_log import ActivityLog

    changes = {}
    if old_val and new_val:
        changes = {k: {"old": old_val.get(k), "new": new_val.get(k)} for k in new_val if new_val.get(k) != old_val.get(k)}
    elif new_val:
        changes = {"created": new_val}
    elif old_val:
        changes = {"deleted": old_val}

    log = ActivityLog(
        user_id=user_id,
        action=action,
        entity_type="appointment",
        entity_id=appointment_id,
        description=f"changes: {json.dumps(changes, ensure_ascii=False, default=str)}"[:1000],
    )
    db.add(log)

router = APIRouter(prefix="/appointments", tags=["Appointments"])

# Write gates: `require_cashier_manager_owner` is the *read* gate and admits
# accountants (read/audit only). Every appointment mutation must use an
# explicit write gate instead; the status move additionally has to stay open
# to a barber working their own chair (scoped inside the handler).
require_appointment_status_writer = require_roles(
    "cashier", "barber", "manager", "admin", "owner"
)

# Resource limits on the write surface. A stolen session or a runaway client
# loop could otherwise rewrite the calendar (and its audit trail) without
# bound. Generous enough for a busy desk; the limiter is per client address.
APPOINTMENT_WRITE_LIMIT = rate_limit(
    "appointments-write", max_requests=300, window_seconds=60
)
APPOINTMENT_STATUS_LIMIT = rate_limit(
    "appointments-status", max_requests=600, window_seconds=60
)

# The status vocabulary and transition table live in
# app.services.appointments.status; this module keeps only aliases so the
# router, bulk actions, waitlist and board cannot drift apart (REC-20).
# `APPOINTMENT_STATUSES` stays importable from here for existing callers.
APPOINTMENT_STATUSES = appointment_status_rules.APPOINTMENT_STATUSES
STATUS_CANONICAL = appointment_status_rules.STATUS_CANONICAL
_canonical_status = canonical_status

# Transition helpers: aliases of the shared domain rules (see above).
_RELEASED_STATUSES = appointment_status_rules.RELEASED_STATUSES
_DONE_STATUSES = appointment_status_rules.DONE_STATUSES
_EARLY_STATUSES = appointment_status_rules.EARLY_STATUSES
_READY_STATUSES = appointment_status_rules.READY_STATUSES
_allowed_status_transitions = appointment_status_rules.allowed_status_transitions
_ensure_transition_permission = appointment_status_rules.ensure_transition_permission
_ensure_status_transition = appointment_status_rules.ensure_status_transition


def _publish_appointment_event(event: str, appointment_id: int, **extra) -> None:
    """Sync publish for `def` endpoints (worker thread, no running loop).

    Mirrors invoices.py: the write is already committed, so a realtime
    failure must not turn a successful booking into a 500 the cashier
    retries. It is logged instead of silently swallowed.
    """
    try:
        manager.publish({"event": event, "appointment_id": appointment_id, **extra})
    except Exception:  # noqa: BLE001 - a failed broadcast must not fail the write
        logger.warning(
            "appointment realtime event %s for %s could not be published",
            event,
            appointment_id,
            exc_info=True,
        )


async def _broadcast_appointment_event(event: str, appointment_id: int, **extra) -> None:
    """Async counterpart of `_publish_appointment_event` for `async def`
    handlers, matching how the status endpoint broadcast before."""
    try:
        await manager.broadcast({"event": event, "appointment_id": appointment_id, **extra})
    except Exception:  # noqa: BLE001 - a failed broadcast must not fail the write
        logger.warning(
            "appointment realtime event %s for %s could not be broadcast",
            event,
            appointment_id,
            exc_info=True,
        )


def _parse_patch_date(value) -> date:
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


def _parse_patch_time(value) -> time:
    if isinstance(value, time):
        return value
    try:
        return time.fromisoformat(str(value)[:5])
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=422,
            detail="صيغة وقت الموعد غير صحيحة. يرجى استخدام صيغة HH:MM.",
        ) from None


def _coerce_slot_time(value) -> time:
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


def _is_slot_unique_violation(exc: IntegrityError) -> bool:
    """True when the failure is the partial unique index on the slot itself.

    The app-level overlap check + barber row lock close the race on engines
    with row locks; where they cannot (SQLite), this index is the backstop
    and its violation must surface as a 409 the cashier can act on, not a 500.
    Other integrity failures (FK, check constraints) are not slot conflicts
    and keep their original error.
    """
    text = f"{exc} {getattr(exc, 'orig', '')}"
    return "uq_appointments_barber_slot" in text


def _is_appointment_check_violation(exc: IntegrityError) -> bool:
    """True for the status/source CHECK constraints on appointments.

    The API validates both vocabularies before writing, so reaching the CHECK
    means a caller bypassed the schema (free-form patch, legacy client). That
    is a client error and must answer 422, not a 500 with a stack trace.
    """
    evidence = f"{exc} {getattr(exc, 'orig', '')}".lower()
    return (
        "ck_appointments_status" in evidence
        or "ck_appointments_booking_source" in evidence
    )


def _translate_slot_integrity_error(db: Session, exc: IntegrityError) -> None:
    """Rollback, then translate a slot unique-violation to a structured 409."""
    db.rollback()
    if _is_slot_unique_violation(exc):
        raise http_error(
            409,
            "APPOINTMENT_SLOT_CONFLICT",
            "يوجد تضارب في المواعيد: تم حجز هذا التوقيت مع الخبير للتو. يرجى اختيار وقت آخر.",
        ) from exc
    if _is_appointment_check_violation(exc):
        raise http_error(
            422,
            "APPOINTMENT_INVALID_VALUE",
            "قيمة غير صالحة في بيانات الحجز (الحالة أو مصدر الحجز).",
        ) from exc
    raise exc


def _commit_or_slot_conflict(db: Session) -> None:
    """Commit, translating a slot unique-violation into a structured 409."""
    try:
        db.commit()
    except IntegrityError as exc:
        _translate_slot_integrity_error(db, exc)


def _ensure_appointment_version(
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


def _parse_expected_version(payload: dict) -> int | None:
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


def _rebuild_appointment_services(db: Session, appointment: Appointment, items: list):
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

def _is_within_shop_hours(db: Session, appt_date: date, appt_time: time, duration_minutes: int) -> bool:
    appt_time = _coerce_slot_time(appt_time)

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

def _validate_future_datetime(appt_date: date, appt_time: time):
    appt_time = _coerce_slot_time(appt_time)
            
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

def _handle_shop_hours_and_status(db: Session, appt_date: date, appt_time: time, duration: int, current_status: str):
    """
    Check if booking is within shop hours. If outside, auto-cancel.
    """
    if not _is_within_shop_hours(db, appt_date, appt_time, duration):
        return "cancelled", "تم الإلغاء آلياً لتجاوزه ساعات عمل المحل الرسمية"
    return current_status, None

def _find_slot_conflict(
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


def _ensure_available_slot(
    db: Session,
    *,
    barber_id: int,
    appointment_date: date,
    appointment_time: time,
    duration_minutes: int,
    exclude_appointment_id: int | None = None,
) -> None:
    appointment_time = _coerce_slot_time(appointment_time)

    # Serialize slot allocation on the barber's row before the overlap query.
    # Without this, two concurrent creates both read "free" and both insert:
    # the partial unique index only rejects an identical start time, not an
    # overlapping interval. `lock_one` takes SELECT ... FOR UPDATE on engines
    # that support it (held until the caller's transaction commits, so the
    # loser re-checks against the winner's committed row) and degrades to a
    # plain read on SQLite, where the unique index + the 409 translation at
    # commit time are the backstop. This function is only called from write
    # paths; the read-only GET /check-conflict shares `_find_slot_conflict`
    # without the lock (it is advisory — the save re-checks under lock).
    lock_one(db, Employee, barber_id)

    # 1. Check shop hours first
    if not _is_within_shop_hours(db, appointment_date, appointment_time, duration_minutes):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="الموعد المطلوب خارج ساعات عمل المحل الرسمية لهذا اليوم."
        )

    # 2. Check for overlaps with other appointments
    new_start_dt = datetime.combine(appointment_date, appointment_time)
    new_end_dt = new_start_dt + timedelta(minutes=duration_minutes)

    conflict = _find_slot_conflict(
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

def _get_manageable_appointment(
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

def _ensure_existing_barber(
    db: Session, barber_id: int | None, *, allow_assistant: bool = False
):
    """Resolve an assignable employee, or explain why they are not one.

    Existence alone used to be enough, so an appointment could be assigned to
    a cashier or an accountant -- a chair with no service behind it. Same rule
    the fast walk-in already enforced, now shared by every assignment path.
    """
    if not barber_id:
        return None
    barber = db.query(Employee).filter(Employee.id == barber_id).first()
    if not barber:
        raise HTTPException(status_code=404, detail="الخبير غير موجود")
    if not getattr(barber, "is_active", True):
        raise HTTPException(
            status_code=400,
            detail="الموظف المحدد غير نشط ولا يمكن إسناد الموعد إليه",
        )
    allowed_titles = list(SERVICE_PROVIDER_JOB_TITLES)
    if allow_assistant:
        allowed_titles.append("barber_assistant")
    if str(barber.job_title or "").strip().lower() not in allowed_titles:
        raise HTTPException(
            status_code=400,
            detail="الموظف المحدد لا يمكنه تقديم الخدمات",
        )
    return barber

def _generate_invoice_no(db: Session) -> str:
    # Delegates to the shared counter service (single implementation for
    # both issuing paths; format unchanged: INV-YYYYMMDD-NNNN salon date).
    return generate_invoice_no(db)

# --- GET ENDPOINTS ---

APPOINTMENT_SORTABLE_FIELDS = frozenset(
    {
        "id",
        "appointment_date",
        "appointment_time",
        "status",
        "booking_source",
        "total_estimated_price",
        "created_at",
        "updated_at",
        "barber_id",
        "customer_id",
    }
)


def _apply_appointment_date_filter(
    query,
    date_filter: str | None,
    start_date: date | None,
    end_date: date | None,
):
    """Delegate to the one date-range vocabulary (APPT-12).

    The list and the summary used to carry a copy of this resolver next to the
    shared service, so a preset fixed in one place stayed wrong in the other.
    """
    return apply_appointment_date_filter(query, date_filter, start_date, end_date)


@router.get("", response_model=Union[list[AppointmentRead], AppointmentListEnvelope])
def list_appointments(
    response: Response = None,
    date_filter: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    customer_id: int | None = Query(None, description="Filter appointments of one customer"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by appointment status"),
    barber_id: int | None = Query(None, description="Filter appointments of one barber/employee"),
    q: Optional[str] = Query(None, description="Search by customer name or phone"),
    envelope: bool = Query(False, description="Opt-in paginated envelope {items,total,page,page_size,total_pages}"),
    # Phase 2: enforce pagination on a previously unbounded list endpoint
    skip: int = Query(0, ge=0, description="Records to skip"),
    limit: int = Query(100, ge=1, le=1000, description="Max records to return"),
    page: int | None = Query(None, ge=1, description="Optional 1-indexed page"),
    page_size: int | None = Query(None, ge=1, le=500, description="Optional page size"),
    sort: Optional[str] = Query(None, description="Sort field. '-' prefix for DESC"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    # Base query without eager options first, so the count below is not
    # multiplied by the services joinedload (bookings.py counting pattern,
    # with the count taken here before pagination is applied).
    query = db.query(Appointment)

    query = _apply_appointment_date_filter(
        query, date_filter, start_date, end_date
    )

    if customer_id is not None:
        query = query.filter(Appointment.customer_id == customer_id)

    if status_filter:
        query = query.filter(Appointment.status.ilike(status_filter.strip()))

    if barber_id is not None:
        query = query.filter(Appointment.barber_id == barber_id)

    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.outerjoin(
            Customer, Appointment.customer_id == Customer.customer_id
        ).filter(
            or_(
                Customer.first_name.ilike(like),
                Customer.last_name.ilike(like),
                Customer.phone.ilike(like),
                Customer.second_phone.ilike(like),
            )
        )

    if current_user.role == "barber":
        own_barber_id = getattr(current_user, "barber_id", None) or getattr(current_user, "employee_id", None)
        if not own_barber_id:
            if response is not None:
                response.headers["X-Total-Count"] = "0"
            if envelope:
                return AppointmentListEnvelope(
                    items=[], total=0, page=page or 1, page_size=page_size or limit, total_pages=0
                )
            return []
        query = query.filter(Appointment.barber_id == own_barber_id)

    # Phase 2: normalize page/page_size → skip/limit for callers
    eff_skip = skip
    eff_limit = limit
    if page is not None and page_size is not None:
        eff_skip = (page - 1) * page_size
        eff_limit = page_size

    # Total after every filter, before offset/limit (mirrors bookings.py).
    total = query.with_entities(func.count(Appointment.id)).order_by(None).scalar() or 0
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)

    rows_query = query.options(*appointment_eager_options())

    # Phase 2: explicit sort handling, restricted to real columns: the old
    # getattr() accepted any attribute name and turned a typo into a 500.
    sort_column = None
    sort_desc = False
    if sort:
        sort_field = sort.lstrip("-")
        sort_desc = sort.startswith("-")
        if sort_field not in APPOINTMENT_SORTABLE_FIELDS:
            raise http_error(
                422,
                "INVALID_SORT_FIELD",
                f"حقل ترتيب غير مدعوم: {sort_field}",
            )
        sort_column = getattr(Appointment, sort_field)
    if sort_column is not None:
        rows_query = rows_query.order_by(sort_column.desc() if sort_desc else sort_column.asc())
    else:
        rows_query = rows_query.order_by(Appointment.id.desc())

    rows = rows_query.offset(eff_skip).limit(eff_limit).all()
    items = [appointment_to_read(db, row) for row in rows]
    if envelope:
        return AppointmentListEnvelope(
            items=items,
            total=int(total or 0),
            page=page or 1,
            page_size=eff_limit,
            total_pages=((int(total or 0) + eff_limit - 1) // eff_limit) if eff_limit else 0,
        )
    return items


@router.get("/summary", response_model=AppointmentSummary)
def appointments_summary(
    date_filter: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    barber_id: int | None = Query(None, description="Limit the counts to one barber"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    """Server-authoritative counts for the board's KPI strip.

    The strip used to derive every number from whichever list page the browser
    happened to hold, so it could disagree with the tab counters after
    pagination or the fetch cap. One aggregate keeps all numbers on one source;
    the vocabulary mirrors the board (`waiting`, `at_reception`, `cancelled`).
    """
    base = _apply_appointment_date_filter(
        db.query(Appointment), date_filter, start_date, end_date
    )
    if barber_id is not None:
        base = base.filter(Appointment.barber_id == barber_id)
    if current_user.role == "barber":
        own_barber_id = getattr(current_user, "barber_id", None) or getattr(
            current_user, "employee_id", None
        )
        if not own_barber_id:
            return AppointmentSummary()
        base = base.filter(Appointment.barber_id == own_barber_id)

    rows = (
        base.with_entities(Appointment.status, func.count(Appointment.id))
        .group_by(Appointment.status)
        .all()
    )
    # Fold legacy aliases into the canonical vocabulary before counting, so
    # `in-service` and `in_progress` cannot appear as two different buckets.
    by_status: dict[str, int] = {}
    for row_status, count in rows:
        key = canonical_status(row_status) or "unknown"
        by_status[key] = by_status.get(key, 0) + int(count)
    now = salon_now()
    waiting_statuses = tuple(EARLY_STATUSES)
    reception_statuses = tuple(OPEN_STATUSES - EARLY_STATUSES)
    closed_statuses = tuple(CANCELLED_STATUSES | {"done"})

    # Capacity/board utilization for a concrete single day: real working
    # hours x active providers (capped by chairs), against booked minutes.
    # Range views ("all", this_week, multi-day custom) report None.
    capacity_minutes: int | None = None
    booked_minutes: int | None = None
    utilization_percent: int | None = None
    target_date = None
    if date_filter == "today":
        target_date = now.date()
    elif date_filter == "tomorrow":
        target_date = now.date() + timedelta(days=1)
    elif date_filter == "after_tomorrow":
        target_date = now.date() + timedelta(days=2)
    elif date_filter == "custom" and start_date is not None and end_date is not None and start_date == end_date:
        target_date = start_date
    elif date_filter is None and start_date is not None and end_date is None:
        target_date = start_date

    if target_date is not None:
        settings_row = db.query(BusinessSettings).first()
        raw_hours = getattr(settings_row, "working_hours", None) if settings_row else None
        day_cfg = raw_hours.get(day_key(target_date)) if isinstance(raw_hours, dict) else None
        per_provider = window_minutes(day_cfg) if day_cfg and day_cfg.get("is_open") else 0
        if barber_id is not None:
            provider = (
                db.query(Employee)
                .filter(Employee.id == barber_id, Employee.is_active == True)  # noqa: E712
                .first()
            )
            providers = 1 if provider and provider.job_title in SERVICE_PROVIDER_JOB_TITLES else 0
        elif current_user.role == "barber":
            providers = 1
        else:
            providers = (
                db.query(Employee)
                .filter(
                    Employee.is_active == True,  # noqa: E712
                    Employee.job_title.in_(list(SERVICE_PROVIDER_JOB_TITLES)),
                )
                .count()
            )
        chairs = getattr(settings_row, "chairs_count", None) if settings_row else None
        effective_providers = min(providers, chairs) if chairs else providers
        capacity_minutes = per_provider * effective_providers
        booked_rows = base.filter(
            Appointment.appointment_date == target_date,
            Appointment.status.notin_(["cancelled", "auto_cancelled", "no_show"]),
        ).all()
        booked_minutes = sum(
            int(getattr(row, "total_estimated_duration_minutes", 0) or 0) for row in booked_rows
        )
        utilization_percent = (
            round(booked_minutes * 100 / capacity_minutes) if capacity_minutes else None
        )

    return AppointmentSummary(
        capacity_minutes=capacity_minutes,
        booked_minutes=booked_minutes,
        utilization_percent=utilization_percent,
        total=sum(by_status.values()),
        by_status=by_status,
        online=base.filter(
            Appointment.booking_source == "online",
            Appointment.status.notin_(closed_statuses),
        ).count(),
        waiting=sum(by_status.get(s, 0) for s in waiting_statuses),
        at_reception=sum(by_status.get(s, 0) for s in reception_statuses),
        # Same released family the board and the slot predicate use, so a
        # no-show is not counted as open on one surface and closed on another.
        cancelled=sum(by_status.get(s, 0) for s in CANCELLED_STATUSES),
        late=base.filter(
            Appointment.appointment_date == now.date(),
            Appointment.appointment_time < now.time(),
            Appointment.status.in_(waiting_statuses),
        ).count(),
    )


@router.get("/upcoming", response_model=list[AppointmentRead])
def list_upcoming_appointments(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    today = salon_now().date()
    query = db.query(Appointment).options(*appointment_eager_options()).filter(
        Appointment.appointment_date >= today,
        Appointment.status.in_(["pending", "confirmed", "waiting"])
    ).order_by(Appointment.appointment_date.asc(), Appointment.appointment_time.asc())

    if current_user.role == "barber":
        barber_id = getattr(current_user, "barber_id", None) or getattr(current_user, "employee_id", None)
        if barber_id:
            query = query.filter(Appointment.barber_id == barber_id)
            
    return [appointment_to_read(db, row) for row in query.all()]

@router.get("/ready-for-payment", response_model=list[AppointmentRead])
def list_ready_appointments(db: Session = Depends(get_db), current_user: User = Depends(require_any_staff)):
    # A booking is truly 'ready for payment' only if it has the correct status AND no invoice has been issued yet.
    query = (
        db.query(Appointment)
        .options(joinedload(Appointment.services))
        .filter(
            Appointment.status == "ready_for_payment",
            ~Appointment.invoices.any() # Exclude any appointment that already has one or more invoices
        )
        .order_by(Appointment.appointment_date.desc(), Appointment.appointment_time.desc())
    )
    
    if current_user.role == "barber":
        barber_id = getattr(current_user, "barber_id", None) or getattr(current_user, "employee_id", None)
        if not barber_id:
            return []
        query = query.filter(Appointment.barber_id == barber_id)

    # Read-only: a session with no active service rows cannot produce an
    # invoice (the POS would open an empty cart), so it is hidden here. It
    # used to be repaired in place by this GET -- a read endpoint mutating
    # appointments for every viewer, including barbers. The repair now runs in
    # the scheduled maintenance sweep
    # (`appointment_expiry_service.repair_unpayable_ready_appointments`).
    payable = [
        row
        for row in query.all()
        if any(svc.is_active is not False for svc in (row.services or []))
    ]
    return [appointment_to_read(db, row) for row in payable]

@router.get("/by-barber", response_model=List[BarberAppointmentsResponse])
def get_appointments_by_barber(
    target_date: Optional[date] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    query_date = target_date or salon_now().date()

    # A barber sees only their own chair (APPT-20), exactly like the flat list
    # and the reception board: this endpoint returned the whole salon's day --
    # customer names and phones included -- to every barber.
    barber_scope: int | None = None
    if getattr(current_user, "role", None) == "barber":
        barber_scope = getattr(current_user, "barber_id", None) or getattr(
            current_user, "employee_id", None
        )
        if not barber_scope:
            return []

    # Every service-providing title owns appointments (colour and skin
    # specialists included) and assistants accompany their barber's column.
    barbers_query = db.query(Employee).filter(
        Employee.is_active == True,
        Employee.job_title.in_(list(SERVICE_PROVIDER_JOB_TITLES) + ["barber_assistant"]),
    )
    if barber_scope is not None:
        barbers_query = barbers_query.filter(Employee.id == barber_scope)
    barbers = barbers_query.all()

    appointments_query = db.query(Appointment).options(*appointment_eager_options()).filter(
        Appointment.appointment_date == query_date
    )
    if barber_scope is not None:
        appointments_query = appointments_query.filter(
            Appointment.barber_id == barber_scope
        )
    appointments = appointments_query.all()
    
    grouped = {}
    for barber in barbers:
        grouped[barber.id] = {
            "employee_id": barber.id,
            "employee_name": barber.display_name or barber.full_name,
            "barber": {
                "id": barber.id,
                "display_name": barber.display_name or barber.full_name,
                "profile_image_url": barber.profile_image_url
            },
            "appointments": [],
            "stats": BarberAppointmentStats()
        }
        
    grouped[None] = {
        "employee_id": None,
        "employee_name": "بدون خبير",
        "barber": None,
        "appointments": [],
        "stats": BarberAppointmentStats()
    }
    
    for appt in appointments:
        emp_id = appt.barber_id
        if emp_id not in grouped:
            # Already eager-loaded by `appointment_eager_options()`. This used
            # to be a per-row query, reached whenever an appointment pointed at
            # a barber who was inactive or whose job_title did not match the
            # "%barber%" filter above, which is exactly when the page is busiest.
            emp = appt.barber
            grouped[emp_id] = {
                "employee_id": emp_id,
                "employee_name": emp.display_name if emp else "خبير غير معروف",
                "barber": {
                    "id": emp.id if emp else emp_id,
                    "display_name": emp.display_name if emp else "خبير",
                    "profile_image_url": emp.profile_image_url if emp else None
                } if emp else None,
                "appointments": [],
                "stats": BarberAppointmentStats()
            }
            
        appt_read = appointment_to_read(db, appt)
        grouped[emp_id]["appointments"].append(appt_read)
        
        stats = grouped[emp_id]["stats"]
        stats.total += 1
        # Canonical vocabulary, shared with the board and the summary: the raw
        # comparison counted only `cancelled` and missed auto-cancelled/
        # no-show rows entirely.
        st = canonical_status(appt.status)
        if st == "in_progress":
            stats.in_progress += 1
        elif st == "ready_for_payment":
            stats.ready_for_payment += 1
        elif st in {"completed", "done"}:
            stats.completed += 1
        elif st in CANCELLED_STATUSES:
            stats.cancelled += 1
        
        # Presence of any invoice, not just the first. `appt.invoices` is a
        # relationship on the already-loaded row, so this used to be another
        # query per appointment — and `.first()` on a has-many would also have
        # thrown if more than one invoice existed for the same appointment.
        if appt.invoices:
            stats.invoiced += 1
        
    result = []
    for bid in grouped:
        if bid is not None: result.append(grouped[bid])
    
    result.sort(key=lambda x: x["employee_name"])
    if grouped[None]["appointments"]: result.append(grouped[None])
    
    return result

@router.get("/check-conflict")
def check_appointment_conflict(
    barber_id: int,
    date: date,
    time: time,
    duration_minutes: int = 30,
    exclude_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    if current_user.role == "barber":
        employee_id = current_user.barber_id or current_user.employee_id
        if employee_id != barber_id:
            raise HTTPException(status_code=403, detail="ليس لديك صلاحية لعرض هذا الجدول")

    # Read-only probe over the same overlap scan the write paths enforce
    # (`_find_slot_conflict`) — no lock, no shop-hours gate: the form asks
    # "is this chair busy then?" while picking, and the save re-checks with
    # full enforcement (lock + hours + overlap) anyway.
    start_dt = datetime.combine(date, _coerce_slot_time(time))
    end_dt = start_dt + timedelta(minutes=duration_minutes)

    conflict = _find_slot_conflict(
        db,
        barber_id=barber_id,
        appointment_date=date,
        start_dt=start_dt,
        end_dt=end_dt,
        exclude_appointment_id=exclude_id,
    )
    if conflict is not None:
        _appt, exist_start_dt, exist_end_dt = conflict
        barber = db.query(Employee).filter(Employee.id == barber_id).first()
        barber_name = barber.display_name if barber else "الخبير"
        return {
            "has_conflict": True,
            "message": f"يوجد تضارب: الخبير {barber_name} لديه حجز آخر ({exist_start_dt.strftime('%H:%M')} - {exist_end_dt.strftime('%H:%M')})"
        }

    return {"has_conflict": False}

@router.get("/check-customer-duplicate")
def check_customer_duplicate(
    customer_id: int,
    date: date,
    exclude_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    query = db.query(Appointment).filter(
        Appointment.customer_id == customer_id,
        Appointment.appointment_date == date,
        holds_barber_time(),
    )
    # The probe answers "does this customer already hold a chair?" with a
    # time and an id; a barber may only ask about their own chair (APPT-20).
    if current_user.role == "barber":
        own_barber_id = getattr(current_user, "barber_id", None) or getattr(
            current_user, "employee_id", None
        )
        if not own_barber_id:
            return {"has_duplicate": False}
        query = query.filter(Appointment.barber_id == own_barber_id)
    if exclude_id:
        query = query.filter(Appointment.id != exclude_id)
    
    duplicate = query.first()
    if duplicate:
        return {
            "has_duplicate": True, 
            "appointment_id": duplicate.id,
            "appointment_time": duplicate.appointment_time.strftime("%H:%M"),
            "message": f"هذا العميل لديه حجز آخر اليوم الساعة {duplicate.appointment_time.strftime('%H:%M')}"
        }
    return {"has_duplicate": False}

@router.get("/available-slots")
def get_available_slots(
    barber_id: int,
    date: date,
    duration_minutes: int = Query(
        30,
        ge=5,
        le=720,
        description="Total booking duration; a 90-minute service must not be offered a 30-minute gap",
    ),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    from app.services.booking_scheduler import get_available_slots_for_barber

    if current_user.role == "barber":
        own_barber_id = getattr(current_user, "barber_id", None) or getattr(
            current_user, "employee_id", None
        )
        if own_barber_id != barber_id:
            raise HTTPException(status_code=403, detail="ليس لديك صلاحية لعرض هذا الجدول")

    # The scheduler returns `["22:00", "22:30", ...]`; this form renders
    # `slot.time` / `slot.available`, so wrap rather than hand it the raw list.
    # Duration is the caller's booking length (it used to always be 30), and
    # the scheduler drops slots that already passed today.
    slots = get_available_slots_for_barber(
        db, barber_id, date, total_duration_minutes=duration_minutes
    )
    return [{"time": slot, "available": True} for slot in slots]

@router.post("/cleanup-cancelled", status_code=status.HTTP_200_OK)
def manual_cleanup_cancelled(
    confirm: bool = Query(False, description="العملية نهائية: يجب تمرير true"),
    db: Session = Depends(get_db),
    # Destructive and irreversible: the desk runs the day, only the owner
    # (or an admin) may wipe rows in bulk.
    current_user: User = Depends(require_owner),
):
    if not confirm:
        raise HTTPException(
            status_code=400,
            detail="العملية نهائية ولا يمكن التراجع عنها: أرسل confirm=true للتأكيد",
        )
    from app.services.cleanup_service import cleanup_old_cancelled_appointments

    result = cleanup_old_cancelled_appointments(db)
    log_activity(
        db,
        user_id=current_user.id,
        action="CLEANUP_CANCELLED_APPOINTMENTS",
        entity_type="Appointment",
        description=(
            f"deleted={result['deleted']} skipped={result['skipped']} "
            "(cancelled > 30 days; rows with invoices/sessions/waitlist kept)"
        ),
    )
    db.commit()
    return {
        "message": (
            f"تم حذف {result['deleted']} حجز ملغى قديم (أكثر من 30 يوم)، "
            f"وتخطّي {result['skipped']} مرتبط بفاتورة أو جلسة أو قائمة انتظار."
        ),
        **result,
    }

@router.post("/auto-cancel-expired", dependencies=[Depends(APPOINTMENT_WRITE_LIMIT)])
def auto_cancel_expired_appointments(
    db: Session = Depends(get_db),
    # Same width as the manual cancel (DELETE /{id}) and create/update: a
    # cashier runs the desk, and this sweep only does what they may already do
    # by hand, bounded to expired bookings. Manager-only gate locked the till
    # operator out with 403 on every board load. The accountant is read/audit
    # only, so the write gate (not the read alias) is the right one.
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    """Manual trigger for the expiry sweep.

    The scheduler owns the sweep now (`scheduled_appointment_expiry` in
    app/main.py, every 15 minutes); the board no longer mutates data merely
    by being opened. This endpoint stays for an explicit manual run.
    """
    from app.services.appointment_expiry_service import (
        auto_cancel_expired_appointments as sweep_expired_bookings,
    )

    cancelled_ids = sweep_expired_bookings(db)
    return {
        "message": f"تم إلغاء {len(cancelled_ids)} حجز متأخر تلقائياً",
        "cancelled_count": len(cancelled_ids),
    }

@router.get("/{appointment_id}", response_model=AppointmentRead)
def get_appointment(appointment_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_any_staff)):
    appointment = db.query(Appointment).options(*appointment_eager_options()).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="الحجز غير موجود")
    
    barber_id = getattr(current_user, "barber_id", None) or getattr(current_user, "employee_id", None)
    if current_user.role == "barber" and barber_id != appointment.barber_id:
        raise HTTPException(status_code=403, detail="ليس لديك صلاحية لهذا الحجز")
    return appointment_to_read(db, appointment)

# --- POST/PUT/PATCH/DELETE ENDPOINTS ---

@router.post(
    "",
    response_model=AppointmentRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(APPOINTMENT_WRITE_LIMIT)],
)
def create_appointment(payload: AppointmentCreate, db: Session = Depends(get_db), current_user: User = Depends(require_cashier_manager_owner_write)):
    if not db.query(Customer).filter(Customer.customer_id == payload.customer_id).first():
        raise HTTPException(status_code=404, detail="العميل غير موجود")
    _ensure_existing_barber(db, payload.barber_id)
    _validate_future_datetime(payload.appointment_date, payload.appointment_time)
    
    # Calculate duration for overlap check
    total_duration = 0
    if payload.services:
        for s in payload.services:
            sid = s.serviceId if hasattr(s, "serviceId") else getattr(s, "service_id", None)
            service = db.query(Service).filter(Service.id == sid).first()
            if service:
                total_duration += (service.duration_minutes or 30) * (getattr(s, "quantity", 1) or 1)
    if total_duration == 0: total_duration = 30

    # Strict Operational Check: Block if outside shop hours
    is_within_hours = _is_within_shop_hours(db, payload.appointment_date, payload.appointment_time, total_duration)
    if not is_within_hours:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, 
            detail="عذراً، هذا الموعد خارج ساعات عمل المحل الرسمية. يرجى اختيار موعد آخر."
        )

    _ensure_available_slot(
        db,
        barber_id=payload.barber_id,
        appointment_date=payload.appointment_date,
        appointment_time=payload.appointment_time,
        duration_minutes=total_duration,
    )

    appointment = Appointment(
        customer_id=payload.customer_id,
        barber_id=payload.barber_id,
        appointment_date=payload.appointment_date,
        appointment_time=payload.appointment_time,
        status="pending",
        notes=payload.notes,
        booking_source=payload.booking_source or "shop",
        created_by_user_id=getattr(current_user, "id", None),
        updated_by_user_id=getattr(current_user, "id", None)
    )
    db.add(appointment)
    # One transaction for the booking and its audit row: previously the
    # appointment committed first and the CREATE log in a second commit, so a
    # failure in between left a booking with no trail. The barber row lock
    # taken in _ensure_available_slot is held until this commit.
    try:
        db.flush()
        _rebuild_appointment_services(db, appointment, payload.services)
        log_booking_change(
            db,
            appointment.id,
            getattr(current_user, "id", None),
            "CREATE",
            new_val={
                "customer_id": appointment.customer_id,
                "barber_id": appointment.barber_id,
                "date": str(appointment.appointment_date),
                "time": str(appointment.appointment_time),
                "status": appointment.status
            }
        )
        db.commit()
    except IntegrityError as exc:
        _translate_slot_integrity_error(db, exc)
    db.refresh(appointment)
    appointment = db.query(Appointment).options(*appointment_eager_options()).filter(Appointment.id == appointment.id).first()

    _publish_appointment_event(
        "appointment_created",
        appointment.id,
        status=appointment.status,
        barber_id=appointment.barber_id,
        customer_id=appointment.customer_id,
    )
    return appointment_to_read(db, appointment)

@router.post(
    "/fast-walkin",
    response_model=AppointmentRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(APPOINTMENT_WRITE_LIMIT)],
)
def create_fast_walkin(payload: AppointmentFastWalkinCreate, db: Session = Depends(get_db), current_user: User = Depends(require_cashier_manager_owner_write)):
    # Handle existing customer or create new one
    customer = None
    if payload.customer_id:
        customer = db.query(Customer).filter(
            Customer.customer_id == payload.customer_id,
            Customer.is_deleted.is_(False),
        ).first()

    if not customer:
        # Same identity resolution as POS checkout: normalized phone
        # (+20 folding) against phone_norm and both stored spellings,
        # second phone included, deleted rows excluded. Raw equality
        # missed returning customers typed with another prefix and
        # minted duplicate records for the same person.
        clean_phone = normalize_phone(payload.phone) if payload.phone else None
        folded_phone = normalize_customer_phone(payload.phone) if payload.phone else None
        if payload.phone:
            customer = db.query(Customer).filter(
                Customer.is_deleted.is_(False),
                or_(
                    Customer.phone_norm == folded_phone,
                    Customer.second_phone_norm == folded_phone,
                    Customer.phone == clean_phone,
                    Customer.phone == folded_phone,
                    Customer.second_phone == clean_phone,
                    Customer.second_phone == folded_phone,
                ),
            ).first()
        if not customer:
            if not payload.first_name or not payload.phone:
                raise HTTPException(status_code=422, detail="يرجى توفير بيانات العميل (الاسم والهاتف) أو معرف العميل")
            # NOTE: last_name is NOT NULL — omitting it used to 500 the request.
            customer = Customer(
                first_name=payload.first_name,
                last_name="",
                phone=clean_phone or payload.phone,
            )
            db.add(customer)
            db.flush()
    
    # Parse date and time explicitly: a malformed value is a 422, never a
    # silent fallback to today/now — that booked a slot the cashier did not
    # ask for.
    if payload.appointment_date:
        try:
            appt_date = date.fromisoformat(payload.appointment_date.strip())
        except ValueError:
            raise HTTPException(
                status_code=422,
                detail="صيغة تاريخ الموعد غير صحيحة. يرجى استخدام صيغة YYYY-MM-DD.",
            ) from None
    else:
        appt_date = salon_now().date()

    if payload.appointment_time:
        appt_time = _coerce_slot_time(payload.appointment_time)
    else:
        appt_time = salon_now().time()
    
    # For fast walk-in, we still check availability if a barber is selected
    # The schema accepts both spellings; the singular `service_id` used to be
    # accepted and then ignored by creation entirely — the appointment came out
    # with no service rows and a 0.00 estimate on the session card.
    walkin_service_ids = list(payload.service_ids or [])
    if not walkin_service_ids and payload.service_id:
        walkin_service_ids = [payload.service_id]

    total_duration = 0
    for sid in walkin_service_ids:
        srv = db.query(Service).filter(Service.id == sid).first()
        if srv:
            total_duration += (srv.duration_minutes or 30)
    if total_duration == 0:
        total_duration = 30

    assigned_barber_id = payload.employee_id
    
    # Automatic distribution if no barber selected
    if not assigned_barber_id:
        # Only staff who actually deliver services (or their assistants) may
        # take a walk-in. "Any active employee" could hand a haircut to
        # whoever happens to be first in the roster (cashier, accountant...).
        # Deterministic order: the auto-assign loop locks each candidate's row
        # while checking it, and a fixed order keeps concurrent walk-ins from
        # locking the same barbers in opposite orders.
        present_barbers = db.query(Employee).filter(
            Employee.is_active == True,
            Employee.job_title.in_(list(SERVICE_PROVIDER_JOB_TITLES) + ["barber_assistant"]),
        ).order_by(Employee.id.asc()).all()
        
        if not present_barbers:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="لا يوجد خبراء متاحون في النظام حالياً"
            )
            
        # 2. Try to find one without conflict
        slot_error: HTTPException | None = None
        for b in present_barbers:
            try:
                _ensure_available_slot(
                    db,
                    barber_id=b.id,
                    appointment_date=appt_date,
                    appointment_time=appt_time,
                    duration_minutes=total_duration
                )
                assigned_barber_id = b.id
                break
            except HTTPException as e:
                if e.status_code in {400, 409}:
                    slot_error = e
                    continue
                raise e

        # 3. Nobody is free: say so (409) instead of silently double-booking
        # the first barber — the reception UI already maps 409 to its
        # "الخبير مشغول في هذا التوقيت" message. A 400 here means the slot
        # itself is outside shop hours, which is the more useful error.
        if not assigned_barber_id:
            if slot_error is not None and slot_error.status_code == 400:
                raise slot_error
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="لا يوجد خبير متاح في هذا التوقيت، جميع الخبراء مشغولون",
            )

    elif assigned_barber_id:
        # The profession gate now lives in `_ensure_existing_barber`; a
        # walk-in may be taken by an assistant accompanying a barber.
        _ensure_existing_barber(db, assigned_barber_id, allow_assistant=True)
        _ensure_available_slot(
            db,
            barber_id=assigned_barber_id,
            appointment_date=appt_date,
            appointment_time=appt_time,
            duration_minutes=total_duration
        )

    # Operational Check: Auto-cancel if outside shop hours (unlikely for fast walk-in now but for consistency)
    target_status, auto_note = _handle_shop_hours_and_status(db, appt_date, appt_time, total_duration, "waiting")

    appointment = Appointment(
        customer_id=customer.customer_id,
        barber_id=assigned_barber_id,
        appointment_date=appt_date,
        appointment_time=appt_time,
        status=target_status,
        notes=(f"{payload.notes or ''}\n{auto_note}" if auto_note else payload.notes),
        # A fast walk-in is a walk-in by definition; an older client sending
        # the schema default "shop" must not relabel it.
        booking_source="walk_in",
        created_by_user_id=getattr(current_user, "id", None),
        updated_by_user_id=getattr(current_user, "id", None),
    )
    db.add(appointment)
    try:
        db.flush()

        for sid in walkin_service_ids:
            srv = db.query(Service).filter(Service.id == sid).first()
            if srv:
                db.add(AppointmentService(appointment_id=appointment.id, service_id=srv.id, service_name_snapshot=srv.name, price_snapshot=srv.price, duration_snapshot_minutes=getattr(srv, "duration_minutes", 30), quantity=1, is_active=True))

        # SessionLocal runs with autoflush=False, so the rows above are still
        # pending in the identity map. Without this flush the query below reads an
        # empty table and the new session is born with total_estimated_price=0.00
        # and no services -- a card that looks payable but has nothing on it.
        db.flush()

        # Compute totals so the session card / queue shows the right amount.
        total_price = Decimal("0.00")
        total_duration = 0
        for asvc in db.query(AppointmentService).filter(AppointmentService.appointment_id == appointment.id).all():
            total_price += Decimal(str(asvc.price_snapshot or 0)) * (asvc.quantity or 1)
            total_duration += (asvc.duration_snapshot_minutes or 0) * (asvc.quantity or 1)
        appointment.total_estimated_price = total_price
        appointment.total_estimated_duration_minutes = total_duration if total_duration > 0 else 30

        # Same CREATE audit row the normal booking path writes, in the same
        # transaction: without it a walk-in left no trace in activity_logs.
        log_booking_change(
            db,
            appointment.id,
            getattr(current_user, "id", None),
            "CREATE",
            new_val={
                "customer_id": appointment.customer_id,
                "barber_id": appointment.barber_id,
                "date": str(appointment.appointment_date),
                "time": str(appointment.appointment_time),
                "status": appointment.status,
                "booking_source": appointment.booking_source,
            },
        )
        db.commit()
    except IntegrityError as exc:
        _translate_slot_integrity_error(db, exc)
    db.refresh(appointment)
    _publish_appointment_event(
        "appointment_created",
        appointment.id,
        status=appointment.status,
        barber_id=appointment.barber_id,
        customer_id=appointment.customer_id,
    )
    return appointment_to_read(db, appointment)

@router.put(
    "/{appointment_id}",
    response_model=AppointmentRead,
    dependencies=[Depends(APPOINTMENT_WRITE_LIMIT)],
)
def update_appointment(
    appointment_id: int,
    payload: AppointmentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    appointment = _get_manageable_appointment(db, appointment_id)
    _ensure_appointment_version(db, appointment, payload.version)
    old_status = appointment.status
    if not db.query(Customer).filter(Customer.customer_id == payload.customer_id).first():
        raise HTTPException(status_code=404, detail="العميل غير موجود")
    _ensure_existing_barber(db, payload.barber_id)
    _validate_future_datetime(payload.appointment_date, payload.appointment_time)
    
    # Calculate duration
    total_duration = 0
    if payload.services:
        for s in payload.services:
            sid = s.serviceId if hasattr(s, "serviceId") else getattr(s, "service_id", None)
            service = db.query(Service).filter(Service.id == sid).first()
            if service:
                total_duration += (service.duration_minutes or 30) * (getattr(s, "quantity", 1) or 1)
    if total_duration == 0: total_duration = 30

    # Operational Check: Auto-cancel if outside shop hours
    target_status, auto_note = _handle_shop_hours_and_status(db, payload.appointment_date, payload.appointment_time, total_duration, appointment.status)

    if target_status != "cancelled":
        _ensure_available_slot(
            db,
            barber_id=payload.barber_id,
            appointment_date=payload.appointment_date,
            appointment_time=payload.appointment_time,
            duration_minutes=total_duration,
            exclude_appointment_id=appointment.id,
        )

    appointment.customer_id = payload.customer_id
    appointment.barber_id = payload.barber_id
    appointment.appointment_date = payload.appointment_date
    appointment.appointment_time = payload.appointment_time
    appointment.notes = (f"{payload.notes or ''}\n{auto_note}" if auto_note else payload.notes)
    appointment.status = target_status
    appointment.booking_source = payload.booking_source or appointment.booking_source
    appointment.updated_by_user_id = getattr(current_user, "id", None)
    bump_appointment_version(appointment)
    _rebuild_appointment_services(db, appointment, payload.services)

    # Log the update
    old_state = {
        "customer_id": appointment.customer_id, # This is the new value already set
        "barber_id": appointment.barber_id,
        "date": str(appointment.appointment_date),
        "time": str(appointment.appointment_time),
        "status": appointment.status
    }
    # Note: Since we've already updated the object, we'd ideally need the state before the update.
    # To be accurate, we'll log the action "UPDATE" with the final state.
    log_booking_change(
        db,
        appointment.id,
        getattr(current_user, "id", None),
        "UPDATE",
        new_val=old_state
    )

    from app.services.appointment_status_history import record_status_change

    record_status_change(
        db,
        appointment,
        from_status=old_status,
        to_status=appointment.status,
        changed_by_user_id=getattr(current_user, "id", None),
        source="appointments_api",
    )
    _commit_or_slot_conflict(db)
    db.refresh(appointment)
    appointment = db.query(Appointment).options(*appointment_eager_options()).filter(Appointment.id == appointment.id).first()
    _publish_appointment_event(
        "appointment_updated",
        appointment.id,
        status=appointment.status,
        barber_id=appointment.barber_id,
        customer_id=appointment.customer_id,
    )
    return appointment_to_read(db, appointment)

@router.patch(
    "/{appointment_id}",
    response_model=AppointmentRead,
    dependencies=[Depends(APPOINTMENT_WRITE_LIMIT)],
)
async def patch_appointment(
    appointment_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    appointment = _get_manageable_appointment(db, appointment_id)
    if current_user.role == "accountant":
        raise HTTPException(status_code=403, detail="ليس لديك صلاحية تعديل الحجز")
    _ensure_appointment_version(
        db,
        appointment,
        _parse_expected_version(payload),
    )
    # Captured before any mutation below (the shop-hours branch overwrites
    # appointment.status) so the explicit-status transition check compares
    # against the stored state, like PATCH /{id}/status does.
    original_status = appointment.status

    field_map = {
        "customerId": "customer_id",
        "employeeId": "barber_id",
        "appointmentDate": "appointment_date",
        "appointmentTime": "appointment_time",
        "notes": "notes",
        "status": "status",
        "bookingSource": "booking_source",
        "customer_id": "customer_id",
        "barber_id": "barber_id",
        "appointment_date": "appointment_date",
        "appointment_time": "appointment_time",
        "booking_source": "booking_source"
    }
    
    # Check for date/time/barber changes
    p_customer = payload.get("customerId") or payload.get("customer_id")
    p_status = payload.get("status")
    if p_status is not None and str(p_status).lower() not in APPOINTMENT_STATUSES:
        raise HTTPException(status_code=400, detail="حالة الحجز غير صالحة")
    if p_status is not None:
        payload["status"] = _canonical_status(p_status)
        _ensure_status_transition(original_status, payload["status"])
        _ensure_transition_permission(current_user, original_status, payload["status"])
    # APPT-18: validate the source here too -- this free-form patch bypasses the
    # Pydantic models, and an unknown value used to reach the DB CHECK as a 500.
    for source_key in ("bookingSource", "booking_source"):
        if payload.get(source_key) is not None:
            try:
                payload[source_key] = validate_booking_source(payload[source_key])
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from None
    p_date = payload.get("appointmentDate") or payload.get("appointment_date")
    p_time = payload.get("appointmentTime") or payload.get("appointment_time")
    p_barber = payload.get("employeeId") or payload.get("barber_id")
    if p_customer and not db.query(Customer).filter(Customer.customer_id == p_customer).first():
        raise HTTPException(status_code=404, detail="العميل غير موجود")
    if p_barber:
        _ensure_existing_barber(db, p_barber)

    if p_date or p_time or p_barber or "services" in payload:
        new_date = p_date or appointment.appointment_date
        new_time = p_time or appointment.appointment_time
        new_barber = p_barber or appointment.barber_id
        
        new_date = _parse_patch_date(new_date)
        new_time = _parse_patch_time(new_time)
        
        _validate_future_datetime(new_date, new_time)
        
        # Recalculate duration
        total_duration = appointment.total_estimated_duration_minutes or 30
        if "services" in payload:
            total_duration = 0
            for s in payload["services"]:
                sid = s.get("serviceId") or s.get("service_id")
                service = db.query(Service).filter(Service.id == sid).first()
                if service:
                    total_duration += (service.duration_minutes or 30) * (s.get("quantity", 1) or 1)
        
        # Operational Check: Auto-cancel if outside shop hours
        target_status, auto_note = _handle_shop_hours_and_status(db, new_date, new_time, total_duration, appointment.status)
        appointment.status = target_status
        if auto_note:
            appointment.notes = (f"{appointment.notes or ''}\n{auto_note}").strip()

        if appointment.status != "cancelled":
            _ensure_available_slot(
                db,
                barber_id=new_barber,
                appointment_date=new_date,
                appointment_time=new_time,
                duration_minutes=total_duration,
                exclude_appointment_id=appointment.id
            )

    # A status-only patch can also reactivate a released booking (cancelled ->
    # waiting) without carrying any slot fields; that path skipped the slot
    # check entirely and could double-book the chair. When slot fields are
    # present the block above already checked with the new values, so this
    # covers only the status-only case, against the stored slot.
    slot_fields_present = bool(p_date or p_time or p_barber or "services" in payload)
    if (
        not slot_fields_present
        and p_status is not None
        and (original_status or "").strip().lower() in _RELEASED_STATUSES
        and _canonical_status(p_status) not in _RELEASED_STATUSES
        and appointment.barber_id
    ):
        _ensure_available_slot(
            db,
            barber_id=appointment.barber_id,
            appointment_date=appointment.appointment_date,
            appointment_time=appointment.appointment_time,
            duration_minutes=appointment_duration_minutes(appointment),
            exclude_appointment_id=appointment.id,
        )

    allowed_fields = {
        "customer_id",
        "barber_id",
        "appointment_date",
        "appointment_time",
        "notes",
        "status",
        "booking_source",
    }
    if p_status is not None:
        # Canonical form, not the raw alias: storing "in-service" here would
        # both split the vocabulary and trip ck_appointments_status.
        appointment.status = _canonical_status(p_status)

    for key, value in payload.items():
        if key in {"status", "services", "version", "expectedVersion"}:
            continue
        db_key = field_map.get(key, key)
        if db_key not in allowed_fields:
            raise HTTPException(status_code=400, detail=f"الحقل غير مسموح: {key}")
        if db_key == "appointment_date":
            value = _parse_patch_date(value)
        elif db_key == "appointment_time":
            value = _parse_patch_time(value)
        elif db_key == "status" and value is not None:
            value = _canonical_status(value)
        setattr(appointment, db_key, value)
            
    if "services" in payload:
        _rebuild_appointment_services(db, appointment, payload["services"])

    # Keep the customer's no-show proxy symmetric on this path too (APPT-22).
    if cancellation_count_delta(original_status, appointment.status):
        customer = (
            db.query(Customer)
            .filter(Customer.customer_id == appointment.customer_id)
            .first()
        )
        if customer:
            apply_cancellation_count(customer, original_status, appointment.status)

    appointment.updated_by_user_id = getattr(current_user, "id", None)
    bump_appointment_version(appointment)
    from app.services.appointment_status_history import record_status_change

    record_status_change(
        db,
        appointment,
        from_status=original_status,
        to_status=appointment.status,
        changed_by_user_id=getattr(current_user, "id", None),
        source="appointments_api",
    )
    _commit_or_slot_conflict(db)
    db.refresh(appointment)
    await _broadcast_appointment_event(
        "appointment_updated",
        appointment.id,
        status=appointment.status,
        barber_id=appointment.barber_id,
        customer_id=appointment.customer_id,
    )
    return appointment_to_read(db, appointment)

@router.patch(
    "/{appointment_id}/status",
    response_model=AppointmentRead,
    dependencies=[Depends(APPOINTMENT_STATUS_LIMIT)],
)
async def update_appointment_status(appointment_id: int, payload: AppointmentStatusUpdate, db: Session = Depends(get_db), current_user: User = Depends(require_appointment_status_writer)):
    ensure_page_access(current_user, "/reception-board")
    appointment = db.query(Appointment).options(*appointment_eager_options()).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="الحجز غير موجود")
    
    barber_id = getattr(current_user, "barber_id", None) or getattr(current_user, "employee_id", None)
    if current_user.role == "barber" and barber_id != appointment.barber_id:
        raise HTTPException(status_code=403, detail="ليس لديك صلاحية لهذا الحجز")
    
    _ensure_appointment_version(db, appointment, payload.version)
    old_status = appointment.status
    new_status = _canonical_status(payload.status)
    if new_status not in APPOINTMENT_STATUSES:
        raise HTTPException(status_code=400, detail="حالة الحجز غير صالحة")

    _ensure_status_transition(old_status, new_status)
    _ensure_transition_permission(current_user, old_status, new_status)

    # Reactivating a released booking puts it back on a barber's chair: the
    # slot must be re-checked (working hours + overlap, 409 on conflict)
    # before it can hold time again.
    old_status_lower = (old_status or "").strip().lower()
    if (
        old_status_lower in _RELEASED_STATUSES
        and new_status not in _RELEASED_STATUSES
        and appointment.barber_id
    ):
        _ensure_available_slot(
            db,
            barber_id=appointment.barber_id,
            appointment_date=appointment.appointment_date,
            appointment_time=appointment.appointment_time,
            duration_minutes=appointment_duration_minutes(appointment),
            exclude_appointment_id=appointment.id,
        )

    reason = getattr(payload, "cancellation_reason", None)
    # Symmetric counter: +1 entering the released family, -1 on Undo, 0 for a
    # move inside it. The old `+= 1` left the penalty behind after an undo and
    # double-counted a cancel of an already-cancelled row.
    delta = cancellation_count_delta(old_status, new_status)
    entering_cancel = (
        new_status == "cancelled" and canonical_status(old_status) != "cancelled"
    )
    if delta or entering_cancel:
        customer = db.query(Customer).filter(Customer.customer_id == appointment.customer_id).first()
        if customer:
            if delta:
                apply_cancellation_count(customer, old_status, new_status)
            if entering_cancel:
                # Archive the cancellation in the history log
                from app.models.customer_cancellation_log import CustomerCancellationLog
                cancellation_log = CustomerCancellationLog(
                    customer_id=customer.customer_id,
                    appointment_id=appointment.id,
                    reason=reason,
                    cancelled_by_user_id=current_user.id,
                )
                db.add(cancellation_log)

    if entering_cancel and reason:
        appointment.cancellation_reason = reason

    appointment.status = new_status
    appointment.updated_by_user_id = getattr(current_user, "id", None)
    bump_appointment_version(appointment)
    # Audit trail + arrival/service-start stamps, same transaction.
    from app.services.appointment_status_history import record_status_change

    record_status_change(
        db,
        appointment,
        from_status=old_status,
        to_status=new_status,
        changed_by_user_id=getattr(current_user, "id", None),
        source="reception_board",
        reason=getattr(payload, "cancellation_reason", None),
    )
    _commit_or_slot_conflict(db)
    db.refresh(appointment)

    await _broadcast_appointment_event(
        "appointment_status_changed",
        appointment.id,
        status=new_status,
        old_status=old_status,
        barber_id=appointment.barber_id,
    )

    return appointment_to_read(db, appointment)

@router.get("/{appointment_id}/status-history", response_model=list[AppointmentStatusHistoryRead])
def get_appointment_status_history(appointment_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_any_staff)):
    """Status-transition timeline for one appointment (details drawer).

    Rows are append-only (written by record_status_change); this endpoint
    only reads them, oldest first. Barbers are scoped to their own chair,
    matching the status PATCH guard above.
    """
    from app.models.appointment_status_history import AppointmentStatusHistory

    appointment = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="الحجز غير موجود")

    barber_id = getattr(current_user, "barber_id", None) or getattr(current_user, "employee_id", None)
    if current_user.role == "barber" and barber_id != appointment.barber_id:
        raise HTTPException(status_code=403, detail="ليس لديك صلاحية لهذا الحجز")

    rows = (
        db.query(AppointmentStatusHistory)
        .options(selectinload(AppointmentStatusHistory.changed_by_user))
        .filter(AppointmentStatusHistory.appointment_id == appointment_id)
        .order_by(AppointmentStatusHistory.created_at.asc(), AppointmentStatusHistory.id.asc())
        .all()
    )
    result = []
    for row in rows:
        user = row.changed_by_user
        result.append(
            {
                "id": row.id,
                "appointment_id": row.appointment_id,
                "from_status": row.from_status,
                "to_status": row.to_status,
                "changed_by_user_id": row.changed_by_user_id,
                "changed_by_name": (
                    (getattr(user, "display_name", None) or getattr(user, "full_name", None))
                    if user
                    else None
                ),
                "source": row.source,
                "reason": row.reason,
                "created_at": row.created_at,
            }
        )
    return result


@router.patch(
    "/{appointment_id}/assign-barber",
    response_model=AppointmentRead,
    dependencies=[Depends(APPOINTMENT_WRITE_LIMIT)],
)
async def assign_barber_to_appointment(
    appointment_id: int,
    payload: AppointmentAssignBarberPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    appointment = _get_manageable_appointment(db, appointment_id)
    _ensure_existing_barber(db, payload.employee_id)
    _ensure_appointment_version(db, appointment, payload.version)
    old_barber_id = appointment.barber_id

    # Full slot integrity, same as create: working hours + overlap against
    # the new barber's day (excluding this appointment) -> 400 outside hours
    # / 409 Arabic on conflict. Released and finished appointments no longer
    # consume chair time in the same way, so reassigning their record is not
    # blocked by a live overlap.
    current_status = (appointment.status or "").strip().lower()
    if current_status not in _RELEASED_STATUSES and current_status not in _DONE_STATUSES:
        _ensure_available_slot(
            db,
            barber_id=payload.employee_id,
            appointment_date=appointment.appointment_date,
            appointment_time=appointment.appointment_time,
            duration_minutes=appointment_duration_minutes(appointment),
            exclude_appointment_id=appointment.id,
        )

    appointment.barber_id = payload.employee_id
    appointment.updated_by_user_id = getattr(current_user, "id", None)
    bump_appointment_version(appointment)
    _commit_or_slot_conflict(db)
    db.refresh(appointment)
    await _broadcast_appointment_event(
        "appointment_updated",
        appointment.id,
        status=appointment.status,
        barber_id=appointment.barber_id,
        old_barber_id=old_barber_id,
        customer_id=appointment.customer_id,
    )
    return appointment_to_read(db, appointment)

@router.delete(
    "/{appointment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(APPOINTMENT_WRITE_LIMIT)],
)
def delete_appointment(
    appointment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    appointment = _get_manageable_appointment(db, appointment_id)
    if appointment.invoices:
        raise HTTPException(
            status_code=400,
            detail="لا يمكن حذف الحجز بعد إصدار فاتورة عليه",
        )
    # Soft-delete is a cancel: aborting a service under way needs elevation,
    # same matrix as PATCH /{id}/status.
    _ensure_transition_permission(current_user, appointment.status, "cancelled")

    # We implement "Soft Delete" by changing status to cancelled
    deleted_appointment_id = appointment.id
    deleted_barber_id = appointment.barber_id
    deleted_customer_id = appointment.customer_id
    previous_status = appointment.status
    appointment.status = "cancelled"
    appointment.cancellation_reason = "Deleted via API/UI"
    bump_appointment_version(appointment)
    customer = db.query(Customer).filter(Customer.customer_id == appointment.customer_id).first()
    if customer:
        # Same symmetric delta as the status endpoint: deleting a row that was
        # already released must not add a second penalty.
        apply_cancellation_count(customer, previous_status, "cancelled")
    db.commit()
    _publish_appointment_event(
        "appointment_updated",
        deleted_appointment_id,
        status="cancelled",
        barber_id=deleted_barber_id,
        customer_id=deleted_customer_id,
    )


