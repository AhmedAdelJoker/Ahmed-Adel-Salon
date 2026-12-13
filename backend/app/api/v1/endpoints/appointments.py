import logging
from pathlib import Path
from datetime import date, datetime, timedelta, time
from decimal import Decimal
from typing import List, Optional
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
    transition_permission_denied,
)
from app.core.errors import http_error
from app.core.locking import lock_one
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
from app.core.working_hours import resolve_window
from app.models.service_session import ServiceSession
from app.utils.arabic_pdf import fix_arabic, ensure_pdf_font

from app.schemas.appointment import (
    AppointmentAssignBarberPayload,
    AppointmentCreate,
    AppointmentFastWalkinCreate,
    AppointmentMovePayload,
    AppointmentRead,
    AppointmentServiceItemCreate,
    AppointmentStatusHistoryRead,
    AppointmentStatusUpdate,
    AppointmentUpdate,
    BarberAppointmentsResponse,
    BarberAppointmentStats,
)
from app.schemas.invoice import (
    InvoiceItemManualCreate,
    InvoiceManualCreate,
    IssueInvoiceResponse,
)

from app.api.deps import (
    require_any_staff,
    require_cashier_manager_owner,
    require_cashier_manager_owner_write,
    require_manage_appointments,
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

APPOINTMENT_STATUSES = {
    "pending",
    "confirmed",
    "waiting",
    "in-service",
    "in_service",
    "in-progress",
    "in_progress",
    "ready_for_payment",
    "ready_for_pos",
    "completed",
    "done",
    "checked_out",
    "paid",
    "cancelled",
    "auto_cancelled",
    "no_show",
}

# Canonical stored vocabulary (enforced by ck_appointments_status): legacy
# synonyms accepted as INPUT are folded to the canonical value before write,
# mirroring the backfill in migration b9f1d5e6b7c2. Stored rows only ever
# carry canonical values now.
STATUS_CANONICAL = {
    "in-service": "in_progress",
    "in_service": "in_progress",
    "in-progress": "in_progress",
    "ready_for_pos": "ready_for_payment",
    "at_cashier": "ready_for_payment",
    "paid": "done",
    "checked_out": "done",
    "invoiced": "done",
    "closed": "done",
    "scheduled": "pending",
    "at_reception": "completed",
    "active_board": "waiting",
}


def _canonical_status(value) -> str:
    raw = str(value or "").strip().lower()
    return STATUS_CANONICAL.get(raw, raw)

# --- Status transition table (PATCH /{id}/status) ---------------------------
# Deliberately permissive for the working states: the schedule modal offers
# waiting / in_progress / done / cancelled from any open appointment, and the
# bookings board activates a released booking straight to `waiting`. What the
# table actually forbids is the two moves that corrupt the record:
#   * reopening a finished appointment (done/completed/checked_out/paid are
#     terminal-ish — only a move within that finished family is allowed), and
#   * jumping a released booking (cancelled/auto_cancelled/no_show) straight
#     to finished. A released booking may be reactivated into a busy state
#     (early / in-service / ready), and the handler slot-checks that path.
_RELEASED_STATUSES = {"cancelled", "auto_cancelled", "no_show"}
_DONE_STATUSES = {"completed", "done", "checked_out", "paid"}
_EARLY_STATUSES = {"pending", "confirmed", "waiting"}
_IN_SERVICE_STATUSES = {"in-service", "in_service", "in-progress", "in_progress"}
_READY_STATUSES = {"ready_for_payment", "ready_for_pos"}


def _allowed_status_transitions(current: str | None) -> set[str] | None:
    """Allowed next statuses from `current`, or None for a legacy/unknown
    current value (permissive fallback so a stuck legacy row stays correctable
    instead of becoming unfixable through this endpoint)."""
    cur = _canonical_status(current)
    if cur == "":
        return None
    if cur in _DONE_STATUSES:
        return set(_DONE_STATUSES)
    if cur in _RELEASED_STATUSES:
        return set(_EARLY_STATUSES) | set(_IN_SERVICE_STATUSES) | set(_READY_STATUSES)
    if cur in _EARLY_STATUSES or cur in _IN_SERVICE_STATUSES or cur in _READY_STATUSES:
        # Open states: any other known status, including cancelled/no_show
        # reachable from every non-final state.
        return set(APPOINTMENT_STATUSES)
    return None


def _ensure_transition_permission(
    current_user: User, old_status: str | None, new_status: str
) -> None:
    """Granular transition gate (P2-10): the matrix itself lives in
    `app.core.booking_status.transition_permission_denied` so the barber
    board endpoint applies the identical rules."""
    if transition_permission_denied(
        getattr(current_user, "role", None),
        _canonical_status(old_status),
        _canonical_status(new_status),
    ):
        raise http_error(
            403,
            "APPOINTMENT_TRANSITION_FORBIDDEN",
            "ليس لديك صلاحية لتنفيذ هذا الانتقال — يتطلب صلاحية مدير",
            from_status=_canonical_status(old_status),
            to_status=_canonical_status(new_status),
        )


def _ensure_status_transition(old_status: str | None, new_status: str) -> None:
    if new_status == (old_status or "").strip().lower():
        return
    allowed = _allowed_status_transitions(old_status)
    if allowed is None:
        return
    if new_status not in allowed:
        raise HTTPException(
            status_code=409,
            detail=(
                f"لا يمكن الانتقال من الحالة '{old_status}' إلى '{new_status}'. "
                f"المسموح: {', '.join(sorted(allowed)) or 'لا شيء'}"
            ),
        )


def _appointment_duration_minutes(appointment: Appointment) -> int:
    total = getattr(appointment, "total_estimated_duration_minutes", None)
    if total:
        return int(total)
    services_total = sum(
        (getattr(s, "duration_snapshot_minutes", 0) or 0) * (getattr(s, "quantity", 1) or 1)
        for s in (getattr(appointment, "services", None) or [])
    )
    return services_total or 30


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


def _translate_slot_integrity_error(db: Session, exc: IntegrityError) -> None:
    """Rollback, then translate a slot unique-violation to a structured 409."""
    db.rollback()
    if _is_slot_unique_violation(exc):
        raise http_error(
            409,
            "APPOINTMENT_SLOT_CONFLICT",
            "يوجد تضارب في المواعيد: تم حجز هذا التوقيت مع الخبير للتو. يرجى اختيار وقت آخر.",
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


def appointment_eager_options() -> tuple:
    """Eager-load options for any query whose rows go through `_appointment_to_read`.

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


def _appointment_to_read(db: Session, appointment: Appointment) -> AppointmentRead:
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

def _ensure_existing_barber(db: Session, barber_id: int | None):
    if not barber_id:
        return None
    barber = db.query(Employee).filter(Employee.id == barber_id).first()
    if not barber:
        raise HTTPException(status_code=404, detail="الخبير غير موجود")
    return barber

def _generate_invoice_no(db: Session) -> str:
    # Delegates to the shared counter service (single implementation for
    # both issuing paths; format unchanged: INV-YYYYMMDD-NNNN salon date).
    return generate_invoice_no(db)

# --- GET ENDPOINTS ---

@router.get("", response_model=list[AppointmentRead])
def list_appointments(
    response: Response = None,
    date_filter: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    customer_id: int | None = Query(None, description="Filter appointments of one customer"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by appointment status"),
    barber_id: int | None = Query(None, description="Filter appointments of one barber/employee"),
    q: Optional[str] = Query(None, description="Search by customer name or phone"),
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

    if date_filter == "today":
        query = query.filter(Appointment.appointment_date == salon_now().date())
    elif date_filter == "custom" and start_date and end_date:
        query = query.filter(Appointment.appointment_date >= start_date, Appointment.appointment_date <= end_date)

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

    # Phase 2: explicit sort handling
    sort_column = None
    sort_desc = False
    if sort:
        sort_field = sort.lstrip("-")
        sort_desc = sort.startswith("-")
        sort_column = getattr(Appointment, sort_field, None)
    if sort_column is not None:
        rows_query = rows_query.order_by(sort_column.desc() if sort_desc else sort_column.asc())
    else:
        rows_query = rows_query.order_by(Appointment.id.desc())

    rows = rows_query.offset(eff_skip).limit(eff_limit).all()
    return [_appointment_to_read(db, row) for row in rows]


@router.get("/export/pdf")
def export_schedule_pdf(
    date: str = Query(..., description="Date YYYY-MM-DD"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    rows = (
        db.query(Appointment)
        .options(
            joinedload(Appointment.customer),
            joinedload(Appointment.barber),
            selectinload(Appointment.services).joinedload(AppointmentService.service),
        )
        .filter(Appointment.appointment_date == date)
        .order_by(Appointment.appointment_time.asc())
        .all()
    )

    buffer = io.BytesIO()
    font_name = ensure_pdf_font()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    page_width, page_height = A4

    pdf.setFont(font_name, 16)
    pdf.drawRightString(
        page_width - 18 * mm, page_height - 20 * mm, fix_arabic("مخطط المواعيد اليومي")
    )
    pdf.setFont(font_name, 10)
    pdf.drawRightString(
        page_width - 18 * mm, page_height - 35 * mm, fix_arabic(f"التاريخ: {date}")
    )

    y = page_height - 60 * mm
    headers = ["الوقت", "اسم العميل", "الهاتف", "الموظف", "الحالة", "ملاحظات"]
    col_x = [
        page_width - 18 * mm,
        page_width - 50 * mm,
        page_width - 95 * mm,
        page_width - 135 * mm,
        page_width - 170 * mm,
        page_width - 200 * mm,
    ]
    pdf.setFont(font_name, 10)
    for h, x in zip(headers, col_x):
        pdf.drawRightString(x, y, fix_arabic(h))
    pdf.line(15 * mm, y - 4 * mm, page_width - 15 * mm, y - 4 * mm)

    status_labels_ar = {
        "WAITING": "قادم",
        "CONFIRMED": "مؤكد",
        "IN_PROGRESS": "قيد التنفيذ",
        "AT_RECEPTION": "عند الاستقبال",
        "AT_CASHIER": "عند الكاشير",
        "DONE": "مكتمل",
        "CANCELLED": "ملغي",
        "NO_SHOW": "لم يحضر",
        "LATE": "متأخر",
    }

    y -= 10 * mm
    for row in rows:
        if y < 40 * mm:
            pdf.showPage()
            pdf.setFont(font_name, 10)
            y = page_height - 40 * mm
        status_label = status_labels_ar.get(
            (row.status or "WAITING").upper(), row.status
        )
        # `customer_name`/`barber_name` are serializer fields, not columns;
        # reading them (or `service_name`/`employee_name`) 500'd on any row.
        # Use the eager-loaded relationships / snapshot fields instead.
        services = ", ".join(
            (
                getattr(s, "service_name_snapshot", None)
                or getattr(s, "service_name", None)
                or (s.service.name if getattr(s, "service", None) else None)
                or "خدمة"
            )
            for s in (row.services or [])
        )[:30]
        customer = row.customer
        barber = row.barber
        values = [
            str(row.appointment_time or ""),
            (
                f"{customer.first_name or ''} {customer.last_name or ''}".strip()
                if customer
                else "—"
            ) or "—",
            (customer.phone if customer else None) or "—",
            ((barber.display_name or barber.full_name) if barber else None) or "—",
            status_label,
            row.notes or services or "—",
        ]
        for v, x in zip(values, col_x):
            pdf.drawRightString(x, y, fix_arabic(str(v)[:28]))
        y -= 7 * mm

    pdf.save()
    buffer.seek(0)
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="schedule-{date}.pdf"'
        },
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
            
    return [_appointment_to_read(db, row) for row in query.all()]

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

    # Repair legacy empty sessions instead of showing them as payable. A
    # session with no active service rows cannot produce an invoice: the POS
    # loads an empty cart and the cashier is stuck on a "ready" card that has
    # nothing to charge. Returning it to the reception queue is the safe repair
    # (the appointment and its customer are preserved), and `waiting` puts it
    # back in front of reception where the services can be added.
    rows = query.all()
    repaired = False
    payable = []
    for row in rows:
        has_active_service = any(
            svc.is_active is not False for svc in (row.services or [])
        )
        if has_active_service:
            payable.append(row)
            continue
        row.status = "waiting"
        repaired = True
    if repaired:
        db.commit()

    return [_appointment_to_read(db, row) for row in payable]

@router.get("/by-barber", response_model=List[BarberAppointmentsResponse])
def get_appointments_by_barber(
    target_date: Optional[date] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    query_date = target_date or salon_now().date()
    # Every service-providing title owns appointments (colour and skin
    # specialists included) and assistants accompany their barber's column.
    barbers = db.query(Employee).filter(
        Employee.is_active == True,
        Employee.job_title.in_(list(SERVICE_PROVIDER_JOB_TITLES) + ["barber_assistant"]),
    ).all()
    
    appointments = db.query(Appointment).options(*appointment_eager_options()).filter(
        Appointment.appointment_date == query_date
    ).all()
    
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
            
        appt_read = _appointment_to_read(db, appt)
        grouped[emp_id]["appointments"].append(appt_read)
        
        stats = grouped[emp_id]["stats"]
        stats.total += 1
        st = appt.status.lower()
        if st == "in_progress": stats.in_progress += 1
        elif st == "ready_for_payment": stats.ready_for_payment += 1
        elif st in ["completed", "done"]: stats.completed += 1
        elif st == "cancelled": stats.cancelled += 1
        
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
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    from app.services.booking_scheduler import get_available_slots_for_barber

    # The scheduler returns `["22:00", "22:30", ...]`; this form renders
    # `slot.time` / `slot.available`, so wrap rather than hand it the raw list.
    slots = get_available_slots_for_barber(db, barber_id, date)
    return [{"time": slot, "available": True} for slot in slots]

@router.post("/cleanup-cancelled", status_code=status.HTTP_200_OK)
def manual_cleanup_cancelled(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    from app.services.cleanup_service import cleanup_old_cancelled_appointments
    deleted_count = cleanup_old_cancelled_appointments(db)
    return {"message": f"تم تنظيف قاعدة البيانات بنجاح. تم حذف {deleted_count} حجز ملغى قديم (أكثر من 30 يوم)."}

@router.post("/auto-cancel-expired")
def auto_cancel_expired_appointments(
    db: Session = Depends(get_db),
    # Same width as the manual cancel (DELETE /{id}) and create/update: a
    # cashier runs the desk, and this sweep only does what they may already do
    # by hand, bounded to expired bookings. Manager-only gate locked the till
    # operator out with 403 on every board load.
    current_user: User = Depends(require_cashier_manager_owner),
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
    return _appointment_to_read(db, appointment)

# --- POST/PUT/PATCH/DELETE ENDPOINTS ---

@router.post("", response_model=AppointmentRead, status_code=status.HTTP_201_CREATED)
def create_appointment(payload: AppointmentCreate, db: Session = Depends(get_db), current_user: User = Depends(require_cashier_manager_owner)):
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
    return _appointment_to_read(db, appointment)

@router.post("/fast-walkin", response_model=AppointmentRead, status_code=status.HTTP_201_CREATED)
def create_fast_walkin(payload: AppointmentFastWalkinCreate, db: Session = Depends(get_db), current_user: User = Depends(require_cashier_manager_owner)):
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
        chosen_barber = _ensure_existing_barber(db, assigned_barber_id)
        if chosen_barber is not None and chosen_barber.job_title not in (
            list(SERVICE_PROVIDER_JOB_TITLES) + ["barber_assistant"]
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="الموظف المحدد لا يمكنه تقديم الخدمات",
            )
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
        booking_source=payload.booking_source or "shop",
        created_by_user_id=getattr(current_user, "id", None)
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
    return _appointment_to_read(db, appointment)

@router.put("/{appointment_id}", response_model=AppointmentRead)
def update_appointment(
    appointment_id: int,
    payload: AppointmentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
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
    return _appointment_to_read(db, appointment)

@router.patch("/{appointment_id}", response_model=AppointmentRead)
async def patch_appointment(
    appointment_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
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
            duration_minutes=_appointment_duration_minutes(appointment),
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
    return _appointment_to_read(db, appointment)

@router.patch("/{appointment_id}/status", response_model=AppointmentRead)
async def update_appointment_status(appointment_id: int, payload: AppointmentStatusUpdate, db: Session = Depends(get_db), current_user: User = Depends(require_any_staff)):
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
            duration_minutes=_appointment_duration_minutes(appointment),
            exclude_appointment_id=appointment.id,
        )

    if new_status == "cancelled" and old_status != "cancelled":
        customer = db.query(Customer).filter(Customer.customer_id == appointment.customer_id).first()
        if customer:
            customer.cancellation_count += 1
            
            # Archive the cancellation in the history log
            from app.models.customer_cancellation_log import CustomerCancellationLog
            cancellation_log = CustomerCancellationLog(
                customer_id=customer.customer_id,
                appointment_id=appointment.id,
                reason=getattr(payload, "cancellation_reason", None) or (payload.get("cancellation_reason") if isinstance(payload, dict) else None),
                cancelled_by_user_id=current_user.id
            )
            db.add(cancellation_log)
            
        reason = getattr(payload, "cancellation_reason", None) or (payload.get("cancellation_reason") if isinstance(payload, dict) else None)
        if reason:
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

    return _appointment_to_read(db, appointment)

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


@router.patch("/{appointment_id}/assign-barber", response_model=AppointmentRead)
async def assign_barber_to_appointment(
    appointment_id: int,
    payload: AppointmentAssignBarberPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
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
            duration_minutes=_appointment_duration_minutes(appointment),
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
    return _appointment_to_read(db, appointment)

@router.delete("/{appointment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_appointment(
    appointment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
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
    appointment.status = "cancelled"
    appointment.cancellation_reason = "Deleted via API/UI"
    bump_appointment_version(appointment)
    customer = db.query(Customer).filter(Customer.customer_id == appointment.customer_id).first()
    if customer:
        customer.cancellation_count += 1
    db.commit()
    _publish_appointment_event(
        "appointment_updated",
        deleted_appointment_id,
        status="cancelled",
        barber_id=deleted_barber_id,
        customer_id=deleted_customer_id,
    )


def _appointment_checkout_payload(
    appointment: Appointment,
    appointment_services: list,
    canonical_method: str,
) -> InvoiceManualCreate:
    """Carrier payload for the shared checkout steps.

    `calculate_totals`/`record_payments` read discount and payment fields off
    an InvoiceManualCreate. The appointment's own lines are priced from the
    booking snapshots by the endpoint, so the payload's items only need to
    satisfy the schema; a snapshot row whose catalogue service is gone keeps
    its line on the invoice but carries no catalogue reference here.
    """
    items = [
        InvoiceItemManualCreate(
            item_type="service",
            service_id=item.service_id,
            quantity=item.quantity or 1,
            employee_id=appointment.barber_id,
        )
        for item in appointment_services
        if item.service_id
    ]
    if items:
        return InvoiceManualCreate(
            customer_id=appointment.customer_id,
            payment_method=canonical_method,
            appointment_id=appointment.id,
            items=items,
        )
    return InvoiceManualCreate.model_construct(
        customer_id=appointment.customer_id,
        payment_method=canonical_method,
        appointment_id=appointment.id,
        items=[],
        discount_amount=Decimal("0.00"),
        points_redeemed=Decimal("0.00"),
        discount_reason=None,
        split_payments=None,
        approval_token=None,
    )


@router.post("/{appointment_id}/issue-invoice", response_model=IssueInvoiceResponse, status_code=status.HTTP_201_CREATED)
def issue_invoice_from_appointment(
    appointment_id: int,
    payment_method: str = "cash",
    approval_token: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    """Issue the invoice for a finished appointment through the SAME money
    rules as POST /invoices/manual.

    This endpoint used to be a second, divergent checkout: snapshot prices
    went in untaxed, no shift was stamped on the invoice or its payment, the
    stock deduction was skipped whenever a service session existed, and the
    follow-up work (PDF, WhatsApp) happened inline. It now runs the shared
    PosCheckoutService steps — totals with VAT/service charge/loyalty,
    shift-stamped payments, stock, loyalty, status history — keeping the one
    appointment-specific trait: lines are priced from the prices snapshotted
    at booking time, because a booking is a price commitment. WhatsApp
    delivery is deliberately not done here; POST /invoices/{id}/send-whatsapp-pdf
    is the one explicit path for that, exactly as after a manual sale.

    One invoice per appointment is enforced by the DB unique index, which is
    also this endpoint's idempotency story: a retry after a timeout answers
    the structured APPOINTMENT_ALREADY_INVOICED 409 naming the invoice that
    was created, instead of billing twice. Above the owner's approval limit a
    cashier passes `approval_token` (POST /auth/manager-approval), like the
    manual sale.
    """
    appointment = db.query(Appointment).options(*appointment_eager_options()).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="الحجز غير موجود")
    ensure_appointment_not_invoiced(db, appointment.id)

    appointment_services = [item for item in (appointment.services or []) if item.is_active]
    if not appointment_services:
        raise HTTPException(status_code=400, detail="لا توجد خدمات فعالة داخل هذا الحجز لإصدار الفاتورة")

    try:
        canonical_method = normalize_payment_instrument(payment_method).value
    except ValueError:
        raise HTTPException(status_code=400, detail="طريقة الدفع غير صحيحة")
    if canonical_method == "split":
        raise HTTPException(status_code=400, detail="الدفع المقسوم متاح من نقطة البيع فقط")

    # Same gates as the manual sale: closed month, financial policy, channel.
    ensure_month_open(db, salon_now().date(), "إنشاء فواتير جديدة")
    business_settings = db.query(BusinessSettings).first()
    policy = get_financial_policy(db)
    canonical_method = PosCheckoutService.validate_payment_channel(
        policy, business_settings, canonical_method
    )

    # Same shift gate as the manual sale (invoices.py): the security
    # setting OR the financial rule can require an open shift. Without
    # this, appointment invoicing silently bypassed the owner's toggle.
    try:
        from app.services.runtime_settings_service import get_runtime_settings
        from app.api.v1.endpoints.security_settings import DEFAULT_SECURITY_SETTINGS
        from app.core.config import settings as _cfg
        from app.api.deps import get_current_active_shift

        sec_settings = get_runtime_settings(
            "security_settings", DEFAULT_SECURITY_SETTINGS, db=db
        )
        is_test_db = bool(getattr(_cfg, "TESTING", False))
        if (
            sec_settings.get("requireShiftForSales", True)
            or policy.get("requireOpenShiftForInvoices", True)
        ) and not is_test_db:
            get_current_active_shift(db=db, current_user=current_user)
    except HTTPException:
        raise
    except Exception:
        pass

    # Snapshot subtotal, with the line validations this path always had.
    subtotal = Decimal("0.00")
    for item in appointment_services:
        qty = item.quantity or 0
        if qty <= 0:
            raise HTTPException(status_code=400, detail="كمية خدمة الموعد يجب أن تكون أكبر من صفر")
        unit_price = Decimal(str(item.price_snapshot or 0))
        if unit_price < 0:
            raise HTTPException(status_code=400, detail="سعر الخدمة في الموعد غير صالح")
        subtotal += unit_price * qty
    subtotal = subtotal.quantize(Decimal("0.01"))

    payload = _appointment_checkout_payload(appointment, appointment_services, canonical_method)
    totals = PosCheckoutService.calculate_totals(
        db,
        payload=payload,
        current_user=current_user,
        customer_id=appointment.customer_id,
        subtotal=subtotal,
        business_settings=business_settings,
        policy=policy,
    )

    # Manager approval above the owner limit, same gate as the manual sale.
    approval_limit = Decimal(str(policy.get("maxInvoiceWithoutApproval", 0) or 0))
    approver_user_id: int | None = None
    if (
        policy.get("requireManagerApprovalAboveLimit")
        and approval_limit > 0
        and totals.final_amount > approval_limit
        and normalize_role(current_user.role) == "cashier"
    ):
        approver = consume_manager_approval(
            db,
            approval_token,
            purpose=PURPOSE_INVOICE_CREATE,
            requester_id=int(current_user.id),
        )
        approver_user_id = approver.id

    shift = current_shift_for(db, current_user)
    customer = db.query(Customer).filter(Customer.customer_id == appointment.customer_id).first()
    barber = db.query(Employee).filter(Employee.id == appointment.barber_id).first()

    invoice = Invoice(
        invoice_no=_generate_invoice_no(db),
        appointment_id=appointment.id,
        customer_id=appointment.customer_id,
        customer_name_snapshot=(f"{customer.first_name or ''} {customer.last_name or ''}".strip() if customer else None),
        barber_id=appointment.barber_id,
        payment_method=canonical_method,
        subtotal_amount=subtotal,
        discount_amount=totals.total_discount,
        points_redeemed=totals.points_redeemed,
        redemption_discount_amount=totals.redemption_discount,
        tax_rate=totals.tax_rate,
        tax_amount=totals.tax_amount,
        service_charge_amount=totals.service_charge_amount,
        total_amount=totals.final_amount,
        shift_id=shift.id if shift else None,
        created_by_user_id=getattr(current_user, "id", None),
    )
    if approver_user_id and hasattr(Invoice, "approver_user_id"):
        invoice.approver_user_id = approver_user_id
    db.add(invoice)
    try:
        # The flush is where the one-invoice-per-appointment unique index
        # fires; asking here (not at commit) keeps the loser of a double-issue
        # race on the same structured 409 the pre-check above returns.
        db.flush()
    except IntegrityError:
        db.rollback()
        existing = existing_invoice_for_appointment(db, appointment.id)
        if existing is not None:
            raise_appointment_already_invoiced(existing)
        raise

    invoice_items = []
    for item in appointment_services:
        qty = item.quantity or 0
        unit_price = Decimal(str(item.price_snapshot or 0))
        line_total = unit_price * qty
        invoice_items.append(
            InvoiceItem(
                invoice_id=invoice.id,
                service_id=item.service_id,
                service_name=item.service_name_snapshot,
                quantity=qty,
                unit_price=unit_price,
                total_price=line_total,
                employee_id=appointment.barber_id,
                commission_amount=line_commission_amount(barber, line_total),
            )
        )
    db.add_all(invoice_items)
    db.flush()

    update_customer_loyalty(db, appointment.customer_id, totals.final_amount, invoice_id=invoice.id)
    # Always deduct: the old `session is None` gate silently skipped stock for
    # session-based appointments; remove_stock's per-(source, product) guard
    # makes a repeat call a no-op (same reasoning as the manual sale).
    deduct_stock_for_invoice(db, invoice_id=invoice.id, created_by_user_id=getattr(current_user, "id", None))

    PosCheckoutService.record_payments(
        db,
        invoice=invoice,
        shift=shift,
        current_user=current_user,
        customer_id=appointment.customer_id,
        main_barber_id=appointment.barber_id,
        items=invoice_items,
        payload=payload,
        final_amount=totals.final_amount,
    )

    session = db.query(ServiceSession).filter(ServiceSession.appointment_id == appointment.id).first()
    if session:
        session.status = "completed"
        db.add(session)

    old_status = appointment.status
    appointment.status = "done"
    bump_appointment_version(appointment)
    from app.services.appointment_status_history import record_status_change

    record_status_change(
        db,
        appointment,
        from_status=old_status,
        to_status="done",
        changed_by_user_id=getattr(current_user, "id", None),
        source="invoice_payment",
        reason=f"invoice {invoice.id}",
    )

    # PDF is best-effort, as on the manual path: a rendering failure must not
    # fail a committed sale.
    try:
        pdf_path = generate_invoice_pdf(
            invoice=invoice,
            items=invoice_items,
            customer=customer,
            barber=barber,
            shop_name=business_settings.salon_name if business_settings else "SalonPro",
            shop_phone=business_settings.shop_phone if business_settings else None,
        )
        invoice.pdf_path = pdf_path
    except Exception:
        logger.exception("Error generating invoice PDF for appointment %s", appointment.id)

    db.commit()
    db.refresh(invoice)

    _publish_appointment_event(
        "appointment_status_changed",
        appointment.id,
        status="done",
        old_status=old_status,
        barber_id=appointment.barber_id,
        customer_id=appointment.customer_id,
    )

    return IssueInvoiceResponse(
        message="تم إصدار الفاتورة بنجاح",
        invoice_id=invoice.id,
        invoice_no=invoice.invoice_no,
    )
