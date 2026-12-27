from __future__ import annotations
import logging
from pathlib import Path
from datetime import date, datetime
from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import case, func, or_
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.db.session import get_db
from app.api.deps import (
    ensure_page_access,
    require_archive_manager,
    require_cashier_manager_owner_read,
    require_cashier_manager_owner_write,
    require_owner_or_admin,
)
from app.core.config import settings
from app.core.rate_limit import rate_limit
from app.models.user import User
from app.models.invoice import Invoice
from app.models.invoice_counter import InvoiceCounter
from app.models.invoice_item import InvoiceItem
from app.models.month_closure import MonthClosure
from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.service import Service
from app.models.product import Product
from app.models.offer import Offer
from app.models.invoice_payment import InvoicePayment
from app.models.pos_shift import PosShift
from app.models.appointment import Appointment
from app.core.booking_status import bump_appointment_version
from app.schemas.invoice import DraftFinalizePayload, InvoiceItemManualCreate, InvoiceQuoteRead, InvoiceRead, InvoiceManualCreate
from app.services.activity_service import log_activity
from app.services.invoice_number_service import generate_invoice_no
from app.services.meta_whatsapp_service import upload_and_send_pdf
from app.services.pdf_service import generate_invoice_pdf
from app.services.inventory_service import deduct_stock_for_invoice
from app.services.expense_governance import closure_state, ensure_month_open, ensure_month_ready_to_close, reopen_month as reopen_month_closure
from app.core.audit import audit_log
from app.core.pos import (
    cashier_discount_limit,
    normalize_invoice_payment_method,
    normalize_payment_instrument,
)
from app.core.roles import normalize_role
from app.services.financial_policy import get_financial_policy
from app.models.business_settings import BusinessSettings
import hashlib
import json
import secrets
from decimal import Decimal
from app.services.loyalty_service import (
    update_customer_loyalty,
    calculate_loyalty_discount,
    calculate_points_redemption,
    redeem_customer_points,
)
from app.services.websocket import manager
from app.crud.core_business import create_cash_transaction
from app.core.clock import parse_day_window, salon_day_bounds_utc, salon_month_start_utc, salon_now, utc_now_naive, utc_to_salon_naive
from app.core.locking import supports_row_lock
from app.core.money import money_str
from app.services.manager_approval_service import (
    PURPOSE_DRAFT_FINALIZE,
    PURPOSE_INVOICE_CREATE,
    consume_manager_approval,
)
from app.services.pos_checkout_service import (
    PosCheckoutService,
    clean_customer_name as _clean_customer_name,
    current_shift_for as _current_shift_for,
    customer_record_name as _customer_record_name,
    ensure_appointment_not_invoiced as _ensure_appointment_not_invoiced,
    existing_invoice_for_appointment as _existing_invoice_for_appointment,
    line_commission_amount as _line_commission_amount,
    normalize_money as _normalize_money,
    payload_customer_name as _payload_customer_name,
    raise_appointment_already_invoiced as _raise_appointment_already_invoiced,
    resolve_invoice_item as _resolve_invoice_item,
    split_customer_name as _split_customer_name,
    validate_line_employee as _validate_line_employee,
)

logger = logging.getLogger("app.invoices")


router = APIRouter(prefix="/invoices", tags=["Invoices"])

# Rate limiters for invoice endpoints
rate_limit_invoices_today = rate_limit(
    "invoices_today",
    max_requests=60,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)

rate_limit_adjustment_request = rate_limit(
    "invoices_adjustment_request",
    max_requests=30,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)

# The money routes are the expensive ones (catalogue pricing, stock, loyalty,
# payment rows) and the ones worth flooding from a compromised till account.
# A till makes a handful of sale+quote calls per minute, so these quotas are an
# order of magnitude above real use while still bounding a scripted flood.
rate_limit_pos_checkout = rate_limit(
    "pos_checkout",
    max_requests=60,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)
rate_limit_pos_quote = rate_limit(
    "pos_quote",
    max_requests=120,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)

# Documents are the expensive, abusable routes on this page: rendering a PDF
# burns CPU and disk, and a WhatsApp send costs real provider money. A till
# prints a handful per shift, so these quotas sit far above real use while
# still bounding a scripted flood from one authenticated account.
rate_limit_invoice_pdf = rate_limit(
    "invoice_pdf",
    max_requests=30,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)
rate_limit_invoice_whatsapp = rate_limit(
    "invoice_whatsapp",
    max_requests=10,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)


def _generate_invoice_no(db: Session) -> str:
    # Delegates to the shared counter service — appointments.py draws from
    # the same implementation so the two issuing paths cannot collide.
    return generate_invoice_no(db)


def _invoice_request_hash(payload: InvoiceManualCreate) -> str:
    serialized = json.dumps(
        payload.model_dump(mode="json"),
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(serialized).hexdigest()


def _validate_idempotency_key(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip()
    if not normalized or len(normalized) > 128:
        raise HTTPException(status_code=400, detail="مفتاح Idempotency غير صالح")
    if any(not (character.isalnum() or character in "-_:.") for character in normalized):
        raise HTTPException(status_code=400, detail="مفتاح Idempotency يحتوي على محارف غير مسموحة")
    return normalized


def _canonical_payment_method(value: object) -> str:
    try:
        return normalize_invoice_payment_method(str(value or "cash"))
    except ValueError:
        return str(value or "cash")


def _set_invoice_approver(invoice: Invoice, approver_user_id: int | None) -> None:
    """Persist the approving manager's id when the model column exists.

    The `approver_user_id` column is owned by the models/migrations
    change; guarding on the attribute keeps this endpoint correct both
    before and after that column lands (tests build tables with
    `create_all` from the live models).
    """
    if approver_user_id and hasattr(Invoice, "approver_user_id"):
        invoice.approver_user_id = approver_user_id


def _generate_draft_no(db: Session) -> str:
    """Unique draft number: salon timestamp + random suffix.

    Second-granularity timestamps alone collide when two drafts are
    created within the same second (invoice_no is unique), so a random
    suffix is appended and checked against existing rows. The
    `DRAFT-YYYYMMDDHHMMSS-...` shape keeps the historical prefix that
    clients/tests rely on.
    """
    stamp = salon_now().strftime("%Y%m%d%H%M%S")
    for _ in range(10):
        candidate = f"DRAFT-{stamp}-{secrets.token_hex(3).upper()}"
        exists = (
            db.query(Invoice.id).filter(Invoice.invoice_no == candidate).first()
        )
        if exists is None:
            return candidate
    return f"DRAFT-{stamp}-{secrets.token_hex(8).upper()}"


def _ensure_invoice_shift_unlocked(db: Session, invoice: Invoice) -> None:
    """Enforce `lockInvoicesAfterShiftClose` (owner financial rule).

    An invoice stamped with a shift that has since closed is frozen: it can
    no longer be edited, finalised or deleted while the rule is on. Invoices
    without a shift stamp (travelled here from before shift stamping, or
    created with none open) are untouched — the month-closure lock still
    applies to them separately.
    """
    shift_id = getattr(invoice, "shift_id", None)
    if not shift_id:
        return
    try:
        policy = get_financial_policy(db)
    except Exception:
        logger.exception("Failed to load financial policy for shift-lock check")
        return
    if not policy.get("lockInvoicesAfterShiftClose"):
        return
    shift = db.query(PosShift).filter(PosShift.id == shift_id).first()
    if shift is not None and str(shift.status or "").lower() != "open":
        raise HTTPException(
            status_code=409,
            detail="الوردية المرتبطة بهذه الفاتورة مقفلة ولا يمكن تعديلها أو إتمامها. افتح الشهر/الوردية أولًا أو أنشئ فاتورة جديدة.",
        )


def _stamp_open_shift(db: Session, invoice: Invoice, current_user: User) -> None:
    """Attach the operator's open shift to an invoice that has none yet."""
    if getattr(invoice, "shift_id", None):
        return
    shift = _current_shift_for(db, current_user)
    if shift is not None:
        invoice.shift_id = shift.id


def _ensure_invoice_pdf_path(
    db: Session, invoice: Invoice, *, persist: bool = False
) -> Path | None:
    """Existing or freshly rendered PDF for an invoice.

    ``persist`` is deliberately off by default: the document GET must not
    write to the database (a GET with side effects made downloads race on
    ``invoice.pdf_path`` and mutated state on mere reads). Routes that are
    allowed to store the rendered file (a POST such as WhatsApp send) opt in
    explicitly, and only they commit.
    """
    if invoice.pdf_path:
        existing_path = Path(str(invoice.pdf_path))
        if existing_path.exists():
            return existing_path

    customer = (
        db.query(Customer).filter(Customer.customer_id == invoice.customer_id).first()
        if invoice.customer_id
        else None
    )

    barber = db.query(Employee).filter(Employee.id == invoice.barber_id).first()
    items = db.query(InvoiceItem).filter(InvoiceItem.invoice_id == invoice.id).all()
    settings_row = db.query(BusinessSettings).first()

    try:
        pdf_path_str = generate_invoice_pdf(
            invoice=invoice,
            items=items,
            customer=customer,
            barber=barber,
            shop_name=settings_row.salon_name if settings_row else "SalonPro",
            shop_phone=settings_row.shop_phone if settings_row else None,
        )
    except Exception:
        logger.exception("PDF generation failed for invoice %s", invoice.invoice_no)
        return None

    if not pdf_path_str:
        return None

    pdf_path = Path(str(pdf_path_str))
    if not pdf_path.exists():
        return None

    if persist:
        invoice.pdf_path = str(pdf_path)
        db.add(invoice)
        db.commit()
    return pdf_path


@router.post(
    "/manual",
    response_model=InvoiceRead,
    dependencies=[Depends(rate_limit_pos_checkout)],
)
def create_manual_invoice(
    payload: InvoiceManualCreate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
    # Idempotency-Key is REQUIRED: a sale request that times out mid-flight
    # must be safely retryable (the POS generates one key per submit and
    # reuses it across offline-queue replays). Without it, a retry after a
    # network drop would double-charge the customer — the exact failure the
    # header exists to prevent.
    idempotency_key: str = Header(..., alias="Idempotency-Key"),
):
    # Idempotency comes FIRST. A retry of a sale that already landed (offline
    # queue replay, timeout, double submit) must return the original invoice
    # even if the shift has since closed: running the shift gate before this
    # read rejected the replay with 400 and left the queued sale stuck forever
    # even though its money was already in the drawer.
    idempotency_key = _validate_idempotency_key(idempotency_key)
    if not idempotency_key:
        raise HTTPException(
            status_code=400,
            detail="مفتاح Idempotency مطلوب لإنشاء الفاتورة — أعد إرسال الطلب بمفتاح فريد",
        )
    request_hash = _invoice_request_hash(payload) if idempotency_key else None
    if idempotency_key:
        existing_invoice = (
            db.query(Invoice)
            .filter(
                Invoice.created_by_user_id == current_user.id,
                Invoice.idempotency_key == idempotency_key,
            )
            .first()
        )
        if existing_invoice is not None:
            if existing_invoice.request_hash != request_hash:
                raise HTTPException(status_code=409, detail="مفتاح Idempotency مستخدم بطلب مختلف")
            existing_customer = db.query(Customer).filter(
                Customer.customer_id == existing_invoice.customer_id
            ).first()
            existing_barber = db.query(Employee).filter(
                Employee.id == existing_invoice.barber_id
            ).first()
            return _serialize_invoice(existing_invoice, existing_customer, existing_barber)

    # End-of-day guard: when official hours are over, close the operator's
    # stale shift before accepting a sale. The scheduler only ticks every 15
    # minutes, so without this a sale landing right after closing time is
    # tracked on a shift that is about to be sealed without it. On failure the
    # sale proceeds — the bounded windows on close keep the totals correct.
    try:
        from app.services.pos_shift_service import auto_close_expired_shifts

        auto_close_expired_shifts(db)
    except Exception:
        logger.exception("Pre-sale shift auto-close failed")

    # Enforce shift requirement if enabled (warn-only for now to keep tests passing)
    try:
        from app.services.runtime_settings_service import get_runtime_settings
        from app.api.v1.endpoints.security_settings import DEFAULT_SECURITY_SETTINGS
        from app.core.config import settings as _cfg
        from app.services.financial_policy import get_financial_policy as _get_policy

        sec_settings = get_runtime_settings("security_settings", DEFAULT_SECURITY_SETTINGS, db=db)
        fin_policy = _get_policy(db)
        # Only enforce for cashier role and never in test mode (explicit flag,
        # not a filename sniff — test DBs are per-process files like test_<pid>.db)
        is_test_db = bool(getattr(_cfg, "TESTING", False))
        if (
            sec_settings.get("requireShiftForSales", True)
            or fin_policy.get("requireOpenShiftForInvoices", True)
        ) and not is_test_db:
            from app.api.deps import get_current_active_shift

            get_current_active_shift(db=db, current_user=current_user)
    except HTTPException:
        raise
    except Exception:
        # A broken settings read must not silently disable the shift gate:
        # that is exactly how a sale lands on no shift and the drawer stops
        # reconciling. Fail loudly and let the cashier retry.
        logger.exception("Shift gate could not be evaluated; refusing the sale")
        raise HTTPException(
            status_code=503,
            detail="تعذر التحقق من حالة الوردية — أعد المحاولة أو راجع المدير",
        )

    # Month lock, evaluated on the salon month: a closed month must not
    # accept a new sale (after the idempotency replay above, so retrying
    # an already-created invoice still returns it instead of failing).
    ensure_month_open(db, salon_now().date(), "إنشاء فواتير جديدة")

    # One invoice per appointment is also a DB unique constraint, but a
    # sequential double-tap should fail fast with the existing invoice's
    # identity instead of surfacing as a constraint 500 (or, worse, after
    # customer/stock side effects). The flush/commit guards below cover the
    # concurrent race that passes this check.
    _ensure_appointment_not_invoiced(db, payload.appointment_id)

    # 1. Resolve the customer and the exact name this invoice prints.
    resolved_customer = PosCheckoutService.resolve_customer(db, payload)
    customer = resolved_customer.customer
    customer_id = resolved_customer.customer_id
    customer_name_snapshot = resolved_customer.customer_name_snapshot


    # 2. Price every line from the catalogue (never from the client).
    shift = _current_shift_for(db, current_user)
    resolved_items = PosCheckoutService.resolve_items(db, payload)
    invoice_items_to_add = resolved_items.items
    total_amount = resolved_items.subtotal
    main_barber_id = resolved_items.main_barber_id

    business_settings = db.query(BusinessSettings).first()
    policy = get_financial_policy(db)
    requested_method = PosCheckoutService.validate_payment_channel(
        policy, business_settings, str(payload.payment_method or "cash")
    )
    payload.payment_method = requested_method
    totals = PosCheckoutService.calculate_totals(
        db,
        payload=payload,
        current_user=current_user,
        customer_id=customer_id,
        subtotal=total_amount,
        business_settings=business_settings,
        policy=policy,
    )
    loyalty_discount = totals.loyalty_discount
    manual_discount = totals.manual_discount
    points_redeemed = totals.points_redeemed
    redemption_discount = totals.redemption_discount
    total_manual_discount = totals.total_discount
    tax_rate = totals.tax_rate
    service_charge_amount = totals.service_charge_amount
    tax_amount = totals.tax_amount
    final_amount = totals.final_amount

    # A cashier may not finalise a sale above the owner's approval limit
    # without a manager token minted for this exact purpose and requester.
    # The POS recognises the structured MANAGER_APPROVAL_REQUIRED code,
    # opens the approval dialog and retries with the token, so no money is
    # taken before the gate is cleared.
    approval_limit = Decimal(str(policy.get("maxInvoiceWithoutApproval", 0) or 0))
    role = normalize_role(current_user.role)
    approver_user_id: int | None = None
    if (
        policy.get("requireManagerApprovalAboveLimit")
        and approval_limit > 0
        and final_amount > approval_limit
        and role == "cashier"
    ):
        approver = consume_manager_approval(
            db,
            payload.approval_token,
            purpose=PURPOSE_INVOICE_CREATE,
            requester_id=int(current_user.id),
            binding=idempotency_key,
        )
        approver_user_id = approver.id

    # A suspicious discount still raises a manager notification even when the
    # sale is allowed to proceed.
    try:
        notify_roles = {"manager", "owner", "admin"}
        managers = (
            db.query(User).filter(User.role.in_(list(notify_roles))).all()
            if (policy.get("enableSuspiciousDiscountAlerts") or policy.get("requireManagerApprovalAboveLimit"))
            else []
        )
        if managers:
            from app.services.notification_service import create_notification

            cap = cashier_discount_limit(business_settings, total_amount) if business_settings else Decimal("0")
            limit = Decimal(str(policy.get("maxInvoiceWithoutApproval", 0) or 0))
            messages = []
            if (
                policy.get("enableSuspiciousDiscountAlerts")
                and manual_discount > 0
                and manual_discount > cap * Decimal("1.5")
            ):
                messages.append(f"خصم مرتفع بقيمة {manual_discount} على فاتورة بقيمة {total_amount}")
            if (
                policy.get("requireManagerApprovalAboveLimit")
                and limit > 0
                and final_amount > limit
                and str(current_user.role or "").strip().lower() == "cashier"
            ):
                messages.append(f"فاتورة بقيمة {final_amount} تتجاوز حد الاعتماد {limit}")
            for message in messages:
                for recipient in managers:
                    create_notification(
                        db,
                        user_id=recipient.id,
                        title="تنبيه القواعد المالية",
                        message=message,
                        commit=False,
                    )
    except Exception:
        logger.exception("Financial-rule notification failed")

    if payload.payment_method == "split":
        split_total = sum(
            (sp.amount for sp in payload.split_payments or []),
            Decimal("0.00"),
        ).quantize(Decimal("0.01"))
        if split_total != final_amount:
            raise HTTPException(status_code=400, detail="مجموع قسمة الدفع لا يطابق إجمالي الفاتورة")

    # 4. Create Invoice
    invoice = Invoice(
        invoice_no=_generate_invoice_no(db),
        appointment_id=payload.appointment_id,
        customer_id=customer_id,
        customer_name_snapshot=customer_name_snapshot,
        barber_id=main_barber_id,
        payment_method=payload.payment_method,
        subtotal_amount=total_amount,
        discount_amount=total_manual_discount,
        points_redeemed=points_redeemed,
        redemption_discount_amount=redemption_discount,
        tax_rate=tax_rate,
        tax_amount=tax_amount,
        service_charge_amount=service_charge_amount,
        total_amount=final_amount,
        created_by_user_id=current_user.id,
        shift_id=shift.id if shift else None,
        idempotency_key=idempotency_key,
        request_hash=request_hash,
    )
    _set_invoice_approver(invoice, approver_user_id)
    db.add(invoice)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        # Concurrent double-issue for one appointment: the unique
        # constraint is the arbiter, and the loser gets the same structured
        # 409 as the pre-check instead of a 500.
        existing_appointment_invoice = _existing_invoice_for_appointment(
            db, payload.appointment_id
        )
        if existing_appointment_invoice is not None:
            _raise_appointment_already_invoiced(existing_appointment_invoice)
        replayed_invoice = (
            db.query(Invoice)
            .filter(
                Invoice.created_by_user_id == current_user.id,
                Invoice.idempotency_key == idempotency_key,
            )
            .first()
        )
        if replayed_invoice is not None and replayed_invoice.request_hash == request_hash:
            replayed_customer = db.query(Customer).filter(
                Customer.customer_id == replayed_invoice.customer_id
            ).first()
            replayed_barber = db.query(Employee).filter(
                Employee.id == replayed_invoice.barber_id
            ).first()
            return _serialize_invoice(replayed_invoice, replayed_customer, replayed_barber)
        raise

    # 5. Add Items
    for item in invoice_items_to_add:
        item.invoice_id = invoice.id
        db.add(item)
    # NOTE: SessionLocal uses autoflush=False, so flush explicitly —
    # otherwise deduct_stock_for_invoice queries an empty item list and
    # stock is silently never deducted.
    db.flush()

    # 6. Redeem points (if any), then award earned points for this payment.
    if points_redeemed > 0:
        redeem_customer_points(db, customer_id, points_redeemed, invoice_id=invoice.id)
    update_customer_loyalty(db, customer_id, final_amount, invoice_id=invoice.id)

    # 7. Deduct stock for every invoice. The old gate skipped the call whenever
    # the appointment already had a ServiceSession — but no other code path
    # deducts stock for a session (`deduct_stock_for_session` is unreferenced),
    # so direct product items sold on session-based invoices silently never
    # left stock. The per-(source, product) guard in remove_stock makes a
    # repeat call a no-op.
    deduct_stock_for_invoice(db, invoice_id=invoice.id, created_by_user_id=current_user.id)

    PosCheckoutService.record_payments(
        db,
        invoice=invoice,
        shift=shift,
        current_user=current_user,
        customer_id=customer_id,
        main_barber_id=main_barber_id,
        items=invoice_items_to_add,
        payload=payload,
        final_amount=final_amount,
    )

    # 8. Update Appointment Status if linked
    # "done" (not "completed"): a paid appointment must leave the reception
    # review board for good. "completed" is the pre-payment "service finished,
    # awaiting till" state, so setting it here pushed the paid booking straight
    # back onto the review column and the Done KPI stayed at zero.
    if payload.appointment_id:
        appointment = db.query(Appointment).filter(Appointment.id == payload.appointment_id).first()
        if appointment:
            _old_status = appointment.status
            appointment.status = "done"
            bump_appointment_version(appointment)
            from app.services.appointment_status_history import record_status_change

            record_status_change(
                db,
                appointment,
                from_status=_old_status,
                to_status="done",
                changed_by_user_id=getattr(current_user, "id", None),
                source="invoice_payment",
                reason=f"invoice {getattr(invoice, 'id', '')}".strip() or None,
            )

    # 9. PDF generation happens after the commit (below): the money record
    # must not wait on file I/O, and a render failure must not undo a sale.

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if not idempotency_key:
            raise
        replayed_invoice = (
            db.query(Invoice)
            .filter(
                Invoice.created_by_user_id == current_user.id,
                Invoice.idempotency_key == idempotency_key,
            )
            .first()
        )
        existing_appointment_invoice = _existing_invoice_for_appointment(
            db, payload.appointment_id
        )
        if existing_appointment_invoice is not None:
            _raise_appointment_already_invoiced(existing_appointment_invoice)
        if replayed_invoice is None or replayed_invoice.request_hash != request_hash:
            raise
        replayed_customer = db.query(Customer).filter(
            Customer.customer_id == replayed_invoice.customer_id
        ).first()
        replayed_barber = db.query(Employee).filter(
            Employee.id == replayed_invoice.barber_id
        ).first()
        return _serialize_invoice(replayed_invoice, replayed_customer, replayed_barber)
    db.refresh(invoice)

    # 9b. Render the PDF now that the sale is durable. The invoice row is the
    # money record: holding its transaction open for a file render slowed
    # every concurrent sale down and left an orphan file on rollback. The
    # /pdf endpoint regenerates on demand (`_ensure_invoice_pdf_path`), so a
    # failure here only delays the file, never loses it.
    customer = db.query(Customer).filter(Customer.customer_id == invoice.customer_id).first()
    barber = db.query(Employee).filter(Employee.id == invoice.barber_id).first()
    settings_row = db.query(BusinessSettings).first()
    try:
        pdf_path = generate_invoice_pdf(
            invoice=invoice,
            items=db.query(InvoiceItem).filter(InvoiceItem.invoice_id == invoice.id).all(),
            customer=customer,
            barber=barber,
            shop_name=settings_row.salon_name if settings_row else "SalonPro",
            shop_phone=settings_row.shop_phone if settings_row else None,
        )
    except Exception:
        pdf_path = None
        logger.exception("Error generating PDF for invoice %s", invoice.invoice_no)
    if pdf_path:
        try:
            invoice.pdf_path = pdf_path
            db.commit()
        except Exception:
            db.rollback()
            logger.exception(
                "Could not store the PDF path for invoice %s", invoice.invoice_no
            )

    # 10. Broadcast WebSocket event to update POS ready-for-payment list.
    #
    # This endpoint is `def`, so FastAPI runs it in a threadpool where no event
    # loop is running. The previous code called `asyncio.ensure_future`, which
    # raises there, and the surrounding `except Exception` swallowed it — so
    # paying an invoice never refreshed the POS board on any deployment, and
    # the only trace was a warning in the log.
    #
    # `publish` is synchronous and hands the work to the app's loop itself, so
    # it works from a worker thread. The invoice is already committed by now:
    # a notification failure must not turn a paid sale into a 500 that the
    # cashier retries. It is logged at warning level so the misconfiguration
    # (no bound loop and no Redis) is still visible to operators.
    if payload.appointment_id:
        try:
            manager.publish(
                {
                    "event": "appointment_status_changed",
                    "appointment_id": payload.appointment_id,
                    "status": "completed",
                }
            )
        except RuntimeError:
            logger.warning(
                "Invoice %s committed but the POS refresh event could not be "
                "published (no event loop bound and no Redis).",
                invoice.invoice_no,
                exc_info=True,
            )
    
    return _serialize_invoice(invoice, customer, barber)


@router.post(
    "/quote",
    response_model=InvoiceQuoteRead,
    dependencies=[Depends(rate_limit_pos_quote)],
)
def quote_manual_invoice(
    payload: InvoiceManualCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    """Server-priced preview of a sale — no writes, no approval consumed.

    The till quotes immediately before submitting and compares the total
    against its on-screen preview: a catalogue price edited since the
    screen loaded then fails loudly instead of charging silently.
    """
    quote = PosCheckoutService.quote_checkout(
        db, payload=payload, current_user=current_user
    )
    totals = quote.totals

    def line_type(item: InvoiceItem) -> str:
        if item.service_id:
            return "service"
        if item.product_id:
            return "product"
        return "offer"

    return {
        "customer_id": quote.customer_id,
        "customer_name": quote.customer_name_snapshot,
        "payment_method": quote.payment_method,
        "subtotal_amount": totals.subtotal,
        "manual_discount": totals.manual_discount,
        "loyalty_discount": totals.loyalty_discount,
        "points_redeemed": totals.points_redeemed,
        "redemption_discount_amount": totals.redemption_discount,
        "discount_amount": totals.total_discount,
        "tax_rate": totals.tax_rate,
        "tax_amount": totals.tax_amount,
        "service_charge_amount": totals.service_charge_amount,
        "total_amount": totals.final_amount,
        "requires_approval": quote.requires_approval,
        "approval_limit": quote.approval_limit,
        "lines": [
            {
                "item_type": line_type(item),
                "service_id": item.service_id,
                "product_id": item.product_id,
                "offer_id": item.offer_id,
                "name": item.service_name,
                "quantity": item.quantity,
                "unit_price": item.unit_price,
                "total_price": item.total_price,
            }
            for item in quote.items
        ],
    }


def _refunded_amounts(db: Session, invoice_ids: list[int]) -> dict[int, Decimal]:
    """Live refund movements per invoice, batched.

    An approved partial return pays money back without writing a negative
    payment row (the original tender is history), so the returned amount lives
    only in the cash ledger. Consumers derive the true balance as
    ``total - paid + refunded``.
    """
    if not invoice_ids:
        return {}
    rows = (
        db.query(
            CashTransaction.reference_id,
            func.coalesce(func.sum(CashTransaction.amount), 0),
        )
        .filter(
            CashTransaction.reference_type == "invoice",
            CashTransaction.reference_id.in_(invoice_ids),
            CashTransaction.type == "invoice_return",
            CashTransaction.is_voided.is_not(True),
        )
        .group_by(CashTransaction.reference_id)
        .all()
    )
    return {int(invoice_id): Decimal(str(total or 0)) for invoice_id, total in rows}


def _money(value: object) -> str:
    """Money as an exact decimal string at the API boundary.

    See ``app.core.money``: JSON numbers are doubles in the browser, so the
    invoice API sends decimal strings and the client does its arithmetic in
    integer minor units. Server-side values stay Decimal.
    """
    return money_str(value)


def _serialize_invoice(
    invoice: Invoice,
    customer: Customer | None,
    barber: Employee | None,
    refunded_amount: Decimal = Decimal("0"),
):
    barber_name = "N/A"
    if barber:
        barber_name = barber.display_name or barber.full_name

    # Status: draft / open / voided / paid
    if invoice.is_draft:
        status = "draft"
    elif invoice.is_voided:
        status = "voided"
    elif invoice.payments and any(p.amount > 0 for p in (invoice.payments or [])):
        status = "paid"
    else:
        status = "open"

    return {
        "id": invoice.id,
        "invoice_no": invoice.invoice_no,
        "appointment_id": invoice.appointment_id,
        "customer_id": invoice.customer_id,
        "barber_id": invoice.barber_id,
        "customer_name": (
            (invoice.customer_name_snapshot or "").strip()
            or (f"{customer.first_name} {customer.last_name}".strip() if customer else "N/A")
        ),
        "customer_name_snapshot": invoice.customer_name_snapshot,
        "barber_name": barber_name,
        "payment_method": _canonical_payment_method(invoice.payment_method),
        "subtotal_amount": _money(invoice.subtotal_amount),
        "discount_amount": _money(invoice.discount_amount),
        "points_redeemed": _money(getattr(invoice, "points_redeemed", 0)),
        "redemption_discount_amount": _money(getattr(invoice, "redemption_discount_amount", 0)),
        "tax_rate": _money(invoice.tax_rate),
        "tax_amount": _money(invoice.tax_amount),
        "service_charge_amount": _money(getattr(invoice, "service_charge_amount", 0)),
        "total_amount": _money(invoice.total_amount),
        # Returned money is not a payment row (the tender stays as history),
        # so the payable balance is derived here instead of trusting
        # total - sum(payments), which went negative after every return.
        "refunded_amount": _money(refunded_amount),
        "net_paid_amount": _money(
            sum(
                (Decimal(str(p.amount or 0)) for p in (invoice.payments or [])),
                Decimal("0"),
            )
            - refunded_amount
        ),
        "balance_due": _money(
            Decimal(str(invoice.total_amount or 0))
            - sum(
                (Decimal(str(p.amount or 0)) for p in (invoice.payments or [])),
                Decimal("0"),
            )
            + refunded_amount
        ),
        "shift_id": invoice.shift_id,
        "approver_user_id": getattr(invoice, "approver_user_id", None),
        "payments": [
            {
                "payment_method": _canonical_payment_method(p.payment_method),
                "amount": _money(p.amount),
                "shift_id": p.shift_id,
            }
            for p in (invoice.payments or [])
        ],
        "pdf_path": invoice.pdf_path,
        "is_voided": bool(invoice.is_voided),
        "closed_at": invoice.closed_at,
        "status": status,
        "created_at": invoice.created_at,
        "items": [
            {
                "id": item.id,
                "service_id": item.service_id,
                "product_id": item.product_id,
                "offer_id": item.offer_id,
                "service_name": item.service_name,
                "quantity": item.quantity,
                "unit_price": _money(item.unit_price),
                "total_price": _money(item.total_price),
                "employee_id": item.employee_id,
                "commission_amount": _money(item.commission_amount),
            }
            for item in (invoice.items or [])
        ]
    }


@router.get("/today", dependencies=[Depends(rate_limit_invoices_today)])
def list_today_invoices(
    response: Response,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    status: str | None = Query(None, description="Filter by status: draft, open, paid, voided"),
    # Keyset pagination parameters
    cursor: str | None = Query(default=None, description="Keyset pagination cursor (created_at|id)"),
    use_keyset: bool = Query(default=False, description="Use keyset pagination instead of offset-based"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_read)
):
    ensure_page_access(current_user, "/cashier")
    from datetime import date, datetime, time
    today_start, today_end = salon_day_bounds_utc()

    # Helper functions for cursor handling
    def _parse_invoice_cursor(cursor: str | None):
        if not cursor:
            return None
        try:
            created_at_str, id_str = cursor.split("|")
            created_at = datetime.fromisoformat(created_at_str)
            id_val = int(id_str)
            return (created_at, id_val)
        except (ValueError, AttributeError):
            return None

    def _build_invoice_cursor(created_at: datetime, id_val: int) -> str:
        return f"{created_at.isoformat()}|{id_val}"

    query = db.query(Invoice).options(
        joinedload(Invoice.items),
        joinedload(Invoice.customer),
        joinedload(Invoice.barber),
        selectinload(Invoice.payments),
    ).filter(
        Invoice.created_at >= today_start,
        Invoice.created_at <= today_end
    )

    # Apply cursor-based filtering for keyset pagination
    if use_keyset and cursor:
        cursor_data = _parse_invoice_cursor(cursor)
        if cursor_data:
            cursor_created_at, cursor_id = cursor_data
            query = query.filter(
                or_(
                    Invoice.created_at < cursor_created_at,
                    (Invoice.created_at == cursor_created_at) & (Invoice.id < cursor_id)
                )
            )

    # Order by created_at DESC, id DESC for consistent keyset pagination
    query = query.order_by(Invoice.created_at.desc(), Invoice.id.desc())

    def get_status(inv: Invoice) -> str:
        if inv.is_draft:
            return "draft"
        elif inv.is_voided:
            return "voided"
        elif inv.payments and any(p.amount > 0 for p in (inv.payments or [])):
            return "paid"
        return "open"

    if use_keyset:
        # For keyset pagination, we fetch page_size + 1 to check if there's a next page
        rows = query.options(
            joinedload(Invoice.items),
            joinedload(Invoice.customer),
            joinedload(Invoice.barber),
            selectinload(Invoice.payments),
        ).limit(page_size + 1).all()
        
        has_next = len(rows) > page_size
        if has_next:
            rows = rows[:page_size]
        
        # Build next cursor from last item
        next_cursor = None
        if rows and has_next:
            last_item = rows[-1]
            next_cursor = f"{last_item.created_at.isoformat()}|{last_item.id}"
        
        # Apply status filter in Python (since it's derived)
        def get_status(inv: Invoice) -> str:
            if inv.is_draft:
                return "draft"
            elif inv.is_voided:
                return "voided"
            elif inv.payments and any(p.amount > 0 for p in (inv.payments or [])):
                return "paid"
            return "open"
        
        if status:
            rows = [inv for inv in rows if get_status(inv) == status]
            has_next = len(rows) > page_size
            if has_next:
                rows = rows[:page_size]
                # Rebuild cursor if status filter changed the last item
                if rows:
                    last_item = rows[-1]
                    next_cursor = f"{last_item.created_at.isoformat()}|{last_item.id}"
        
        total = -1  # Not available in keyset pagination without extra query
        total_pages = -1
        
        refunds_by_invoice = _refunded_amounts(db, [invoice.id for invoice in rows])
        result = []
        for invoice in rows:
            result.append(
                _serialize_invoice(
                    invoice,
                    invoice.customer,
                    invoice.barber,
                    refunded_amount=refunds_by_invoice.get(invoice.id, Decimal("0")),
                )
            )
        
        response.headers["X-Total-Count"] = str(-1)
        response.headers["X-Page"] = "1"  # Not used in keyset
        response.headers["X-Page-Size"] = str(page_size)
        response.headers["X-Total-Pages"] = str(-1)
        if next_cursor:
            response.headers["X-Next-Cursor"] = next_cursor
        response.headers["X-Has-Next"] = str(has_next).lower()
        
        return result
    else:
        # Traditional offset-based pagination
        query = query.options(
            joinedload(Invoice.items),
            joinedload(Invoice.customer),
            joinedload(Invoice.barber),
            selectinload(Invoice.payments),
        )
        
        # Status filter (applied in Python after serialization since status is derived)
        all_rows = query.order_by(Invoice.id.desc()).all()
        
        if status:
            all_rows = [inv for inv in all_rows if get_status(inv) == status]

        total = len(all_rows)
        total_pages = max((total + page_size - 1) // page_size, 1)
        page = max(min(page, total_pages), 1)
        
        start = (page - 1) * page_size
        end = start + page_size
        rows = all_rows[start:end]

        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page"] = str(page)
        response.headers["X-Page-Size"] = str(page_size)
        response.headers["X-Total-Pages"] = str(total_pages)

        refunds_by_invoice = _refunded_amounts(db, [invoice.id for invoice in rows])
        result = []
        for invoice in rows:
            result.append(
                _serialize_invoice(
                    invoice,
                    invoice.customer,
                    invoice.barber,
                    refunded_amount=refunds_by_invoice.get(invoice.id, Decimal("0")),
                )
            )
        return result

def _month_closure(db: Session, year: int, month: int) -> MonthClosure | None:
    return (
        db.query(MonthClosure)
        .filter(MonthClosure.year == year, MonthClosure.month == month)
        .first()
    )


def _invoice_month_closure(db: Session, invoice: Invoice) -> MonthClosure | None:
    """قفل الشهر الذي تنتمي إليه الفاتورة (إن وُجد).

    `created_at` is stored as (naive) UTC, so reading its raw
    year/month attributes puts a sale made in the first hours of the
    salon month (local) into the previous UTC month — the same invoice
    then appears in one month in the salon-bounded list filter and in
    another month for the lock check. Convert to salon wall-clock
    first, matching `salon_month_start_utc`-based bounds.
    """
    if invoice is None or invoice.created_at is None:
        return None
    local_created = utc_to_salon_naive(invoice.created_at)
    return _month_closure(db, local_created.year, local_created.month)


@router.get("/archive/monthly")
def get_monthly_archive(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_read),
):
    """تجميع الفواتير النهائية حسب الشهر مع الإحصائيات.

    قفل الشهر مصدره جدول `month_closures` وحده، و`invoices.is_voided` يبقى
    لعنصر واحد: فاتورة أُلغيت أو أُقفلت منفردة. لذلك لا يمكن خلط الاثنين.
    """
    finalized = Invoice.is_draft.is_(False)
    voided_finalized = finalized & Invoice.is_voided.is_(True)
    # Net-sales set: finalized and NOT voided. A voided invoice is cancelled, so
    # its amount must not inflate the month's "sales" total (IA-04). Voided rows
    # stay visible through `voided_count`; only the money figure excludes them.
    net_finalized = finalized & Invoice.is_voided.is_(False)

    # Salon-local month bucketing: `created_at` is stored in UTC, so the
    # old extract(year/month) UTC grouping counted invoices from the first
    # salon hours of a month in the previous one — disagreeing with both
    # the month-lock check and the period list filter. Aggregate per salon
    # month using the same `_month_bounds` windows the close/list paths use.
    from types import SimpleNamespace

    min_max = (
        db.query(func.min(Invoice.created_at), func.max(Invoice.created_at))
        .filter(Invoice.created_at.isnot(None))
        .one()
    )
    rows = []
    if min_max and min_max[0] is not None and min_max[1] is not None:
        first_local = utc_to_salon_naive(min_max[0])
        last_local = utc_to_salon_naive(min_max[1])
        year, month = first_local.year, first_local.month
        for _ in range(600):
            start, end = _month_bounds(year, month)
            agg = (
                db.query(
                    func.sum(case((finalized, 1), else_=0)).label("invoice_count"),
                    func.sum(
                        case((Invoice.is_draft.is_(True), 1), else_=0)
                    ).label("draft_count"),
                    func.coalesce(
                        func.sum(case((net_finalized, Invoice.total_amount), else_=0)), 0
                    ).label("total_amount"),
                    func.sum(case((voided_finalized, 1), else_=0)).label("voided_count"),
                )
                .filter(
                    Invoice.created_at.isnot(None),
                    Invoice.created_at >= start,
                    Invoice.created_at < end,
                )
                .one()
            )
            rows.append(
                SimpleNamespace(
                    year=year,
                    month=month,
                    invoice_count=agg.invoice_count,
                    draft_count=agg.draft_count,
                    total_amount=agg.total_amount,
                    voided_count=agg.voided_count,
                )
            )
            if (year, month) == (last_local.year, last_local.month):
                break
            year, month = (year + 1, 1) if month == 12 else (year, month + 1)

    closures = {
        (int(row.year), int(row.month)): row
        for row in db.query(MonthClosure).all()
        if row.year is not None and row.month is not None
    }

    now = salon_now()
    current_key = now.strftime("%Y-%m")
    months: dict[str, dict] = {}
    for row in rows:
        if row.year is None or row.month is None:
            continue
        year, month = int(row.year), int(row.month)
        key = f"{year:04d}-{month:02d}"
        invoice_count = int(row.invoice_count or 0)
        draft_count = int(row.draft_count or 0)
        # شهر فيه مسودات فقط يظهر أيضًا: وإلا اختفى عن الأرشيف ولا يقدر
        # المستخدم يكملها أو يحذفها قبل قفل الشهر.
        if key >= current_key or (invoice_count == 0 and draft_count == 0):
            continue

        voided_count = int(row.voided_count or 0)
        closure = closures.get((year, month))
        closure_data = closure_state(closure) if closure is not None else None
        if closure is not None:
            status = "locked"
        elif voided_count > 0:
            status = "partial"
        else:
            status = "open"
        total_amount = Decimal(str(row.total_amount or 0)).quantize(Decimal("0.01"))
        created = datetime(year, month, 1)

        months[key] = {
            "key": key,
            "label": created.strftime("%B %Y"),
            "label_ar": _month_name_ar(month) + " " + str(year),
            "year": year,
            "month": month,
            "invoice_count": invoice_count,
            "draft_count": draft_count,
            "voided_count": voided_count,
            "total_amount": str(total_amount),
            "paid_count": invoice_count,
            "cancelled_count": voided_count,
            "paid_amount": str(total_amount),
            "refunded_amount": "0.00",
            "is_locked": closure is not None,
            "locked_at": closure_data["closed_at"] if closure_data else None,
            "reopen_deadline": closure_data["reopen_deadline"] if closure_data else None,
            "reopen_allowed": closure_data["reopen_allowed"] if closure_data else False,
            "locked_by_user_id": (
                closure.closed_by_user_id if closure is not None else None
            ),
            "status": status,
            "change_percent": None,
        }

    result = sorted(months.values(), key=lambda item: item["key"], reverse=True)

    def previous_key(key: str) -> str:
        year, month = (int(part) for part in key.split("-"))
        if month == 1:
            return f"{year - 1:04d}-12"
        return f"{year:04d}-{month - 1:02d}"

    for month_data in result:
        previous = months.get(previous_key(month_data["key"]))
        previous_total = Decimal(str(previous["total_amount"])) if previous else Decimal("0")
        current_total = Decimal(str(month_data["total_amount"]))
        if previous_total > 0:
            change = (current_total - previous_total) / previous_total * 100
            month_data["change_percent"] = round(float(change), 1)

    return result


def _parse_year_month(year_month: str) -> tuple[int, int]:
    try:
        year_text, month_text = year_month.split("-")
        year, month = int(year_text), int(month_text)
    except (AttributeError, ValueError):
        raise HTTPException(status_code=400, detail="صيغة الشهر غير صحيحة")
    if not 1 <= month <= 12:
        raise HTTPException(status_code=400, detail="صيغة الشهر غير صحيحة")
    return year, month


def _month_bounds(year: int, month: int) -> tuple[datetime, datetime]:
    """Salon-local month window as naive UTC instants.

    `created_at` is stored in UTC, so bounds must be the salon month's
    local midnights expressed in UTC (`salon_month_start_utc`), not
    naive UTC midnights — otherwise invoices in the first hours of the
    salon month are counted in the previous month at close time.
    """
    start = salon_month_start_utc(date(year, month, 1))
    next_first = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
    end = salon_month_start_utc(next_first)
    return start, end


@router.post("/archive/monthly/{year_month}/close")
def close_month(
    year_month: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_archive_manager),
):
    """قفل شهر منتهٍ ومنع التعديل على فواتيره.

    القفل صف في `month_closures`، لا تعديل على `invoices.is_voided`. فواتير
    الشهر الملغاة منفردة تبقى ملغاة بعد إعادة الفتح.
    """
    year, month = _parse_year_month(year_month)
    start, end = _month_bounds(year, month)

    if _month_closure(db, year, month) is not None:
        raise HTTPException(
            status_code=400,
            detail="هذا الشهر مقفل بالفعل. أعد فتحه أولًا.",
        )

    ensure_month_ready_to_close(db, year, month)

    invoices = db.query(Invoice).filter(
        Invoice.created_at >= start,
        Invoice.created_at < end,
        Invoice.is_draft.is_(False),
    ).all()
    if not invoices:
        raise HTTPException(
            status_code=400,
            detail="لا توجد فواتير نهائية في هذا الشهر.",
        )

    # Net sales for the closure snapshot: voided invoices are cancelled, so they
    # do not count toward the closed month's total (IA-04). `invoice_count` stays
    # the full finalized count; the archive surfaces voided separately.
    total_amount = sum(
        (
            Decimal(str(invoice.total_amount or 0))
            for invoice in invoices
            if not invoice.is_voided
        ),
        Decimal("0.00"),
    )
    closure = MonthClosure(
        year=year,
        month=month,
        closed_at=utc_now_naive(),
        closed_by_user_id=getattr(current_user, "id", None),
        invoice_count=len(invoices),
        total_amount=total_amount,
    )
    db.add(closure)
    db.commit()

    log_activity(
        db,
        user_id=getattr(current_user, "id", None),
        action="month_closed",
        entity_type="invoice_archive",
        entity_id=closure.id,
        description=f"تم قفل شهر {year_month}: {len(invoices)} فاتورة",
    )

    return {
        "message": f"تم قفل شهر {year_month}",
        "is_locked": True,
        "invoice_count": len(invoices),
        "draft_count": 0,
        "total_amount": _money(total_amount),
    }


class MonthReopenPayload(BaseModel):
    reason: str = Field(min_length=3, max_length=1000)


@router.post("/archive/monthly/{year_month}/reopen")
def reopen_month(
    year_month: str,
    payload: MonthReopenPayload,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    """إعادة فتح شهر مقفل خلال 30 يومًا، مع سبب إلزامي."""
    year, month = _parse_year_month(year_month)
    result = reopen_month_closure(
        db,
        year=year,
        month=month,
        reason=payload.reason,
        user=current_user,
        request=request,
    )
    return {
        "message": f"تم إعادة فتح شهر {year_month}",
        "is_locked": False,
        "invoice_count": result["invoice_count"],
    }


@router.get("/archive/{year_month}/drafts")
def list_archive_month_drafts(
    year_month: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_read),
):
    """مسودات شهر منتهٍ، حتى يكملها المستخدم أو يحذفها قبل قفل الشهر."""
    year, month = _parse_year_month(year_month)
    start, end = _month_bounds(year, month)

    rows = (
        db.query(Invoice)
        .options(joinedload(Invoice.items), selectinload(Invoice.payments))
        .filter(
            Invoice.is_draft.is_(True),
            Invoice.created_at >= start,
            Invoice.created_at < end,
        )
        .order_by(Invoice.created_at.desc())
        .all()
    )
    customer_ids = {inv.customer_id for inv in rows if inv.customer_id}
    barber_ids = {inv.barber_id for inv in rows if inv.barber_id}
    customers = (
        {
            c.customer_id: c
            for c in db.query(Customer)
            .filter(Customer.customer_id.in_(customer_ids))
            .all()
        }
        if customer_ids
        else {}
    )
    barbers = (
        {
            b.id: b
            for b in db.query(Employee).filter(Employee.id.in_(barber_ids)).all()
        }
        if barber_ids
        else {}
    )
    return [
        _serialize_invoice(
            invoice,
            customers.get(invoice.customer_id),
            barbers.get(invoice.barber_id),
        )
        for invoice in rows
    ]


def _month_name_ar(month: int) -> str:
    names = [
        "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
        "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
    ]
    return names[month - 1] if 1 <= month <= 12 else ""


@router.get("")
def list_invoices(
    from_date: str | None = Query(None),
    to_date: str | None = Query(None),
    month: str | None = Query(None),
    q: str | None = Query(None, alias="q"),
    search: str | None = Query(None, alias="search"),
    payment_method: str | None = Query(None),
    status: str | None = Query(None),
    customer_id: int | None = Query(None, description="Filter invoices of one customer"),
    barber_id: int | None = Query(None, description="Filter invoices of one barber (employee)"),
    sort: str = Query("created_at", description="created_at | total_amount | invoice_no"),
    order: str = Query("desc", description="asc | desc"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=1000),
    page: int | None = Query(None, ge=1),
    page_size: int | None = Query(None, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_read)
):
    # Normalize aliases: page/page_size → skip/limit, search → q
    if page is not None and page_size is not None:
        skip = (page - 1) * page_size
        limit = page_size
    q = q or search
    query = db.query(Invoice).options(joinedload(Invoice.items), selectinload(Invoice.payments)).filter(Invoice.is_draft == False)

    if month:
        try:
            y, m = (int(x) for x in month.split("-"))
            start = salon_month_start_utc(date(y, m, 1))
            nxt = date(y + 1, 1, 1) if m == 12 else date(y, m + 1, 1)
            end = salon_month_start_utc(nxt)
            query = query.filter(Invoice.created_at >= start, Invoice.created_at < end)
        except ValueError:
            raise HTTPException(
                status_code=422,
                detail="صيغة الشهر غير صالحة — استخدم YYYY-MM",
            )
    elif not from_date and not to_date and not q and not payment_method and not status and not customer_id:
        today = salon_now().date()
        start = salon_month_start_utc(today)
        nxt = date(today.year + 1, 1, 1) if today.month == 12 else date(today.year, today.month + 1, 1)
        end = salon_month_start_utc(nxt)
        query = query.filter(Invoice.created_at >= start, Invoice.created_at < end)

    if customer_id is not None:
        query = query.filter(Invoice.customer_id == customer_id)

    if barber_id is not None:
        # The employee report opens one barber's invoice list. Without this
        # filter the endpoint ships the whole month's invoices (up to 1000 rows)
        # and the client narrows them down afterwards.
        query = query.filter(Invoice.barber_id == barber_id)

    start_window = None
    if from_date is not None and str(from_date).strip():
        start_window = parse_day_window(from_date)
        if start_window is None:
            raise HTTPException(
                status_code=422,
                detail="صيغة تاريخ البداية غير صالحة — استخدم YYYY-MM-DD",
            )
        query = query.filter(Invoice.created_at >= start_window[0])
    end_window = None
    if to_date is not None and str(to_date).strip():
        end_window = parse_day_window(to_date)
        if end_window is None:
            raise HTTPException(
                status_code=422,
                detail="صيغة تاريخ النهاية غير صالحة — استخدم YYYY-MM-DD",
            )
        query = query.filter(Invoice.created_at <= end_window[1])
    if start_window and end_window and start_window[0] > end_window[1]:
        raise HTTPException(
            status_code=422,
            detail="تاريخ البداية يجب أن يكون قبل تاريخ النهاية",
        )

    if payment_method and payment_method != "all":
        # Same escaping as the text search: a method containing % or _ must
        # match literally instead of acting as a LIKE wildcard.
        raw_method = (
            payment_method.replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
        )
        query = query.filter(Invoice.payment_method.ilike(raw_method, escape="\\"))

    status_key = (status or "").strip().lower()
    if status_key in {"closed", "cancelled", "canceled", "voided", "void"}:
        query = query.filter(Invoice.is_voided.is_(True))
    elif status_key and status_key != "all":
        # "open", "paid" and "completed" all mean a normal, non-voided invoice.
        query = query.filter(Invoice.is_voided.is_(False))

    if q:
        # Escape % and _ for LIKE
        raw = q.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
        term = f"%{raw}%"
        query = query.join(Customer, Invoice.customer_id == Customer.customer_id, isouter=True).filter(
            (Invoice.invoice_no.ilike(term, escape="\\")) |
            (Customer.first_name.ilike(term, escape="\\")) |
            (Customer.last_name.ilike(term, escape="\\")) |
            (Customer.phone.ilike(term, escape="\\"))
        )

    total = query.count()

    # Totals must describe the whole filtered period, not the current page:
    # the page header cards used to add up only the 20 rows on screen.
    # Voided invoices are excluded from the sales figures: they are not
    # revenue, the barber commission math already excludes them, and the
    # adjustment dialog tells the user a void "will not count towards
    # period sales". The cancelled count is reported separately.
    active = Invoice.is_voided.is_(False)
    summary_count, summary_total, summary_closed = query.with_entities(
        func.coalesce(func.sum(case((active, 1), else_=0)), 0),
        func.coalesce(func.sum(case((active, Invoice.total_amount), else_=0)), 0),
        func.coalesce(
            func.sum(case((Invoice.is_voided.is_(True), 1), else_=0)), 0
        ),
    ).one()
    summary_count = int(summary_count or 0)
    summary_total = Decimal(str(summary_total or 0)).quantize(Decimal("0.01"))

    sort_columns = {
        "created_at": Invoice.created_at,
        "date": Invoice.created_at,
        "total": Invoice.total_amount,
        "total_amount": Invoice.total_amount,
        "amount": Invoice.total_amount,
        "invoice_no": Invoice.invoice_no,
        "id": Invoice.id,
    }
    sort_col = sort_columns.get((sort or "created_at").strip().lower(), Invoice.created_at)
    sort_dir = sort_col.asc() if (order or "desc").strip().lower() == "asc" else sort_col.desc()
    rows = (
        query.order_by(sort_dir, Invoice.id.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )
    # Bulk fetch to avoid N+1
    customer_ids = {inv.customer_id for inv in rows if inv.customer_id}
    barber_ids = {inv.barber_id for inv in rows if inv.barber_id}
    customers = (
        {c.customer_id: c for c in db.query(Customer).filter(Customer.customer_id.in_(customer_ids)).all()}
        if customer_ids
        else {}
    )
    barbers = (
        {b.id: b for b in db.query(Employee).filter(Employee.id.in_(barber_ids)).all()} if barber_ids else {}
    )
    result = []
    refunds_by_invoice = _refunded_amounts(db, [invoice.id for invoice in rows])
    for invoice in rows:
        customer = customers.get(invoice.customer_id)
        barber = barbers.get(invoice.barber_id)
        result.append(
            _serialize_invoice(
                invoice,
                customer,
                barber,
                refunded_amount=refunds_by_invoice.get(invoice.id, Decimal("0")),
            )
        )
    return {
        "items": result,
        "total": total,
        "skip": skip,
        "limit": limit,
        "summary": {
            "count": summary_count,
            "total": str(summary_total),
            "average": (
                str((summary_total / summary_count).quantize(Decimal("0.01")))
                if summary_count
                else "0.00"
            ),
            "closed": int(summary_closed or 0),
        },
    }

@router.get("/drafts")
def list_draft_invoices(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_read),
):
    """قائمة الفواتير المسودة"""
    rows = (
        db.query(Invoice)
        .options(joinedload(Invoice.items), selectinload(Invoice.payments))
        .filter(Invoice.is_draft == True)
        .order_by(Invoice.created_at.desc())
        .all()
    )
    customer_ids = {inv.customer_id for inv in rows if inv.customer_id}
    barber_ids = {inv.barber_id for inv in rows if inv.barber_id}
    customers = (
        {c.customer_id: c for c in db.query(Customer).filter(Customer.customer_id.in_(customer_ids)).all()}
        if customer_ids
        else {}
    )
    barbers = (
        {b.id: b for b in db.query(Employee).filter(Employee.id.in_(barber_ids)).all()} if barber_ids else {}
    )
    result = []
    for invoice in rows:
        customer = customers.get(invoice.customer_id)
        barber = barbers.get(invoice.barber_id)
        result.append(_serialize_invoice(invoice, customer, barber))
    return result


@router.get("/{invoice_id}")
def get_invoice(invoice_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_cashier_manager_owner_read)):
    invoice = db.query(Invoice).options(joinedload(Invoice.items)).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")
    customer = db.query(Customer).filter(Customer.customer_id == invoice.customer_id).first()
    barber = db.query(Employee).filter(Employee.id == invoice.barber_id).first()
    refunded = _refunded_amounts(db, [invoice.id]).get(invoice.id, Decimal("0"))
    return _serialize_invoice(invoice, customer, barber, refunded_amount=refunded)

@router.get(
    "/{invoice_id}/pdf",
    dependencies=[Depends(rate_limit_invoice_pdf)],
)
def get_invoice_pdf(invoice_id: int, inline: bool = False, db: Session = Depends(get_db), current_user: User = Depends(require_cashier_manager_owner_read)):
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")
    # Read-only by contract: render if needed, but never store the path here.
    pdf_path = _ensure_invoice_pdf_path(db, invoice, persist=False)
    if pdf_path is None:
        raise HTTPException(status_code=404, detail="لا يوجد PDF لهذه الفاتورة")
    file_path = pdf_path
    filename = file_path.name
    if inline:
        return FileResponse(path=str(file_path), media_type="application/pdf", filename=filename, headers={"Content-Disposition": f'inline; filename="{filename}"'})
    return FileResponse(path=str(file_path), media_type="application/pdf", filename=filename)

@router.post(
    "/{invoice_id}/send-whatsapp-pdf",
    dependencies=[Depends(rate_limit_invoice_whatsapp)],
)
def send_invoice_pdf_to_whatsapp(invoice_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_cashier_manager_owner_write)):
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")
    # A POST may store the rendered document; do it here so the WhatsApp
    # upload always sends the current PDF even after an adjustment cleared it.
    pdf_path = _ensure_invoice_pdf_path(db, invoice, persist=True)
    if pdf_path is None:
        raise HTTPException(status_code=404, detail="لا يوجد PDF لهذه الفاتورة")
    customer = db.query(Customer).filter(Customer.customer_id == invoice.customer_id).first()
    if not customer or not customer.phone:
        raise HTTPException(status_code=400, detail="رقم العميل غير متوفر")
    customer_name = (
        (invoice.customer_name_snapshot or "").strip()
        or f"{customer.first_name or ''} {customer.last_name or ''}".strip()
        or "عميلنا"
    )
    filename = pdf_path.name
    caption = f"مرحبًا {customer_name}، مرفق فاتورتك رقم {invoice.invoice_no}"
    upload_and_send_pdf(db, to_phone=customer.phone, pdf_path=str(pdf_path), filename=filename, caption=caption, appointment_id=invoice.appointment_id, invoice_id=invoice.id, created_by_user_id=getattr(current_user, "id", None))
    log_activity(db, user_id=getattr(current_user, "id", None), action="invoice_pdf_sent_whatsapp_meta", entity_type="invoice", entity_id=invoice.id, description=f"تم إرسال PDF الفاتورة رقم {invoice.invoice_no} عبر Meta Cloud API")
    db.commit()
    return {"message": "تم إرسال ملف PDF عبر واتساب بنجاح"}


@router.post("/drafts")
def create_draft_invoice(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    """إنشاء مسودة فاتورة جديدة"""
    # The shared anonymous Walk-in row must be an ACTIVE record: an archived
    # one still matches by name and would silently adopt every new invoice
    # (CUST-32). Reuse the lowest-id active row, or create a fresh one.
    walk_in = (
        db.query(Customer)
        .filter(Customer.first_name == "Walk-in", Customer.is_deleted.is_(False))
        .order_by(Customer.customer_id.asc())
        .first()
    )
    if not walk_in:
        walk_in = Customer(
            first_name="Walk-in",
            last_name="Customer",
            phone="0000000000",
        )
        db.add(walk_in)
        db.flush()
    draft = Invoice(
        invoice_no=_generate_draft_no(db),
        customer_id=walk_in.customer_id,
        payment_method="cash",
        subtotal_amount=0,
        discount_amount=0,
        total_amount=0,
        created_by_user_id=getattr(current_user, "id", None),
        is_draft=True,
        draft_saved_at=utc_now_naive(),
    )
    _stamp_open_shift(db, draft, current_user)
    db.add(draft)
    db.commit()
    db.refresh(draft)
    return _serialize_invoice(draft, None, None)


@router.put("/drafts/{draft_id}")
def update_draft_invoice(
    draft_id: int,
    payload: InvoiceManualCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    """تحديث مسودة الفاتورة"""
    # Same row lock as finalize, so an update cannot block on the finalize
    # lock and then overwrite the just-finalized invoice's items/totals.
    draft_query = db.query(Invoice).filter(Invoice.id == draft_id)
    if supports_row_lock(db):
        draft_query = draft_query.with_for_update()
    draft = draft_query.populate_existing().first()
    if not draft or not draft.is_draft:
        raise HTTPException(status_code=404, detail="المسودة غير موجودة")

    if _invoice_month_closure(db, draft) is not None:
        raise HTTPException(
            status_code=400,
            detail="الشهر مقفل. أعد فتحه قبل تعديل المسودة.",
        )

    _ensure_invoice_shift_unlocked(db, draft)
    _stamp_open_shift(db, draft, current_user)

    if payload.payment_method == "split":
        raise HTTPException(status_code=400, detail="الدفع المقسوم غير متاح في المسودات")

    draft.customer_id = payload.customer_id or draft.customer_id
    draft.customer_name_snapshot = (
        _payload_customer_name(payload) or draft.customer_name_snapshot
    )
    # NOTE: InvoiceManualCreate has no barber_id field; barber comes from
    # the first item's employee_id (same as manual create).
    first_employee = next(
        (it.employee_id for it in (payload.items or []) if it.employee_id),
        None,
    )
    if first_employee:
        draft.barber_id = first_employee
    draft.payment_method = payload.payment_method or draft.payment_method
    draft.draft_saved_at = utc_now_naive()
    
    if payload.items:
        for item in draft.items:
            db.delete(item)
        db.flush()

        total = Decimal("0.00")
        for item_data in payload.items:
            service_id, product_id, offer_id, item_name, price = _resolve_invoice_item(
                db, item_data
            )
            qty = item_data.quantity
            line_total = price * qty
            total += line_total
            item = InvoiceItem(
                invoice_id=draft.id,
                service_id=service_id,
                product_id=product_id,
                offer_id=offer_id,
                service_name=item_name,
                quantity=qty,
                unit_price=price,
                total_price=line_total,
            )
            db.add(item)

        total = total.quantize(Decimal("0.01"))
        loyalty_discount = _normalize_money(
            calculate_loyalty_discount(db, draft.customer_id, total)
        )
        manual_discount = _normalize_money(payload.discount_amount)
        requested_points = _normalize_money(getattr(payload, "points_redeemed", 0) or 0)
        max_redeemable = (total - manual_discount - loyalty_discount).quantize(Decimal("0.01"))
        if max_redeemable < 0:
            max_redeemable = Decimal("0.00")
        points_redeemed, redemption_discount = calculate_points_redemption(
            db, draft.customer_id, requested_points, max_redeemable
        )
        total_discount = (manual_discount + loyalty_discount + redemption_discount).quantize(Decimal("0.01"))
        if total_discount > total:
            raise HTTPException(status_code=400, detail="الخصم لا يمكن أن يتجاوز إجمالي الفاتورة")
        draft.subtotal_amount = total
        draft.discount_amount = total_discount
        draft.points_redeemed = points_redeemed
        draft.redemption_discount_amount = redemption_discount
        draft.total_amount = (total - total_discount).quantize(Decimal("0.01"))

    
    db.commit()
    db.refresh(draft)
    customer = db.query(Customer).filter(Customer.customer_id == draft.customer_id).first()
    barber = db.query(Employee).filter(Employee.id == draft.barber_id).first()
    return _serialize_invoice(draft, customer, barber)


@router.post("/drafts/{draft_id}/finalize")
def finalize_draft(
    draft_id: int,
    payload: DraftFinalizePayload | None = Body(default=None),
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
    # REQUIRED, mirroring /manual: one key per finalize attempt; a retry
    # with the same key returns the finalized invoice instead of writing
    # payments/loyalty twice. The row lock below covers the no-retry race.
    idempotency_key: str = Header(..., alias="Idempotency-Key"),
):
    """تحويل المسودة إلى فاتورة نهائية"""
    idempotency_key = _validate_idempotency_key(idempotency_key)
    if not idempotency_key:
        raise HTTPException(
            status_code=400,
            detail="مفتاح Idempotency مطلوب لإتمام الفاتورة — أعد إرسال الطلب بمفتاح فريد",
        )
    finalize_hash = hashlib.sha256(f"draft-finalize:{draft_id}".encode("utf-8")).hexdigest()

    # Row-lock the draft so two concurrent finalizes serialize (real
    # FOR UPDATE on PostgreSQL, graceful on SQLite). The is_draft
    # re-check below runs under that lock: the loser sees the winner's
    # committed finalization and must not write payments/cash/loyalty
    # a second time.
    locked_query = db.query(Invoice).filter(Invoice.id == draft_id)
    if supports_row_lock(db):
        locked_query = locked_query.with_for_update()
    draft = locked_query.populate_existing().first()
    if not draft:
        raise HTTPException(status_code=404, detail="المسودة غير موجودة")

    if not draft.is_draft:
        if (
            idempotency_key
            and draft.idempotency_key == idempotency_key
            and draft.request_hash == finalize_hash
        ):
            existing_customer = db.query(Customer).filter(
                Customer.customer_id == draft.customer_id
            ).first()
            existing_barber = db.query(Employee).filter(
                Employee.id == draft.barber_id
            ).first()
            return _serialize_invoice(draft, existing_customer, existing_barber)
        raise HTTPException(
            status_code=409,
            detail=f"تم إتمام هذه المسودة بالفعل كفاتورة {draft.invoice_no} (معرف الفاتورة {draft.id})",
        )

    if idempotency_key and draft.created_by_user_id is not None:
        key_owner = (
            db.query(Invoice)
            .filter(
                Invoice.created_by_user_id == draft.created_by_user_id,
                Invoice.idempotency_key == idempotency_key,
                Invoice.id != draft.id,
            )
            .first()
        )
        if key_owner is not None:
            raise HTTPException(status_code=409, detail="مفتاح Idempotency مستخدم بطلب مختلف")

    if _invoice_month_closure(db, draft) is not None:
        raise HTTPException(
            status_code=400,
            detail="لا يمكن إتمام مسودة في شهر مقفل. أعد فتح الشهر أولًا.",
        )

    _ensure_invoice_shift_unlocked(db, draft)
    _stamp_open_shift(db, draft, current_user)

    if not draft.customer_id or draft.customer_id == 1:
        raise HTTPException(status_code=400, detail="يرجى تحديد العميل")
    
    if not draft.items or len(draft.items) == 0:
        raise HTTPException(status_code=400, detail="يرجى إضافة بنود للفاتورة")

    # Same manager-approval gate as direct manual creation: a cashier
    # must not bypass the above-limit approval by parking the sale in a
    # draft and finalizing it here. A purpose-bound token is required
    # when approval is due; the approver's id is persisted for audit.
    approver_user_id: int | None = None
    _policy = get_financial_policy(db)
    _approval_limit = Decimal(str(_policy.get("maxInvoiceWithoutApproval", 0) or 0))
    _draft_total = Decimal(str(draft.total_amount or 0))
    if (
        _policy.get("requireManagerApprovalAboveLimit")
        and _approval_limit > 0
        and _draft_total > _approval_limit
        and normalize_role(current_user.role) == "cashier"
    ):
        approver = consume_manager_approval(
            db,
            payload.approval_token if payload is not None else None,
            purpose=PURPOSE_DRAFT_FINALIZE,
            requester_id=int(current_user.id),
        )
        approver_user_id = approver.id
    _set_invoice_approver(draft, approver_user_id)

    # Service charge at finalization (owner rule % of the draft total,
    # snapshotted like direct sales; drafts carry no VAT layer to extend).
    _charge_rate = Decimal(str(_policy.get("serviceChargeRate", 0) or 0))
    _service_charge = (
        Decimal(str(draft.total_amount or 0)) * _charge_rate / Decimal("100")
    ).quantize(Decimal("0.01"))
    if _service_charge:
        draft.service_charge_amount = _service_charge
        draft.total_amount = (
            Decimal(str(draft.total_amount or 0)) + _service_charge
        ).quantize(Decimal("0.01"))

    draft.is_draft = False
    draft.draft_saved_at = None
    draft.invoice_no = _generate_invoice_no(db)
    if idempotency_key:
        draft.idempotency_key = idempotency_key
        draft.request_hash = finalize_hash
    
    customer = db.query(Customer).filter(Customer.customer_id == draft.customer_id).first()
    if customer:
        redeemed = _normalize_money(getattr(draft, "points_redeemed", 0) or 0)
        if redeemed > 0:
            redeem_customer_points(db, draft.customer_id, redeemed, invoice_id=draft.id)
        update_customer_loyalty(db, draft.customer_id, draft.total_amount, invoice_id=draft.id)
    
    deduct_stock_for_invoice(db, invoice_id=draft.id, created_by_user_id=getattr(current_user, "id", None))

    if draft.total_amount and float(draft.total_amount) > 0:
        payment_method = normalize_payment_instrument(draft.payment_method or "cash").value
        db.add(
            InvoicePayment(
                invoice_id=draft.id,
                payment_method=payment_method,
                amount=Decimal(str(draft.total_amount)),
                reference_no=draft.invoice_no,
                received_by_user_id=getattr(current_user, "id", None),
            )
        )
        create_cash_transaction(
            db,
            direction="in",
            # Quantized in Decimal at this boundary; see the extended
            # note in `create_manual_invoice` on why the float cast is
            # still required until the cash CRUD returns Decimal
            # balances (float + Decimal raises TypeError there).
            amount=float(_normalize_money(draft.total_amount)),
            transaction_type="invoice_payment",
            payment_method=payment_method,
            notes=f"تحصيل فاتورة {draft.invoice_no}",
            user_id=getattr(current_user, "id", None),
            reference_type="invoice",
            reference_id=draft.id,
            reference_no=draft.invoice_no,
            customer_id=draft.customer_id,
            employee_id=draft.barber_id,
            commit=False,
        )

    try:
        barber = db.query(Employee).filter(Employee.id == draft.barber_id).first()
        settings_row = db.query(BusinessSettings).first()
        pdf_path = generate_invoice_pdf(
            invoice=draft,
            items=draft.items,
            customer=customer,
            barber=barber,
            shop_name=settings_row.salon_name if settings_row else "SalonPro",
            shop_phone=settings_row.shop_phone if settings_row else None,
        )
        draft.pdf_path = pdf_path
    except Exception as e:
        logger.exception("Error generating PDF for finalized draft: %s", e)
    
    try:
        db.commit()
    except IntegrityError:
        # A concurrent finalize won the race (row lock unavailable on
        # this engine): do not double-write — point at the invoice
        # that now exists instead of surfacing a raw 500.
        db.rollback()
        winner = db.query(Invoice).filter(Invoice.id == draft_id).first()
        if winner is not None and not winner.is_draft:
            raise HTTPException(
                status_code=409,
                detail=f"تم إتمام هذه المسودة بالفعل كفاتورة {winner.invoice_no} (معرف الفاتورة {winner.id})",
            )
        raise
    db.refresh(draft)

    log_activity(
        db,
        user_id=getattr(current_user, "id", None),
        action="draft_finalized",
        entity_type="invoice",
        entity_id=draft.id,
        description=f"تم تحويل المسودة إلى فاتورة {draft.invoice_no}",
    )
    
    barber = db.query(Employee).filter(Employee.id == draft.barber_id).first()
    return _serialize_invoice(draft, customer, barber)


@router.delete("/drafts/{draft_id}")
def delete_draft(
    draft_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    """حذف مسودة"""
    # Lock + re-check under the lock (same shape as finalize) so a delete
    # racing a finalize cannot remove an invoice that just stopped being
    # a draft — on PostgreSQL the delete would wait for the finalize lock
    # and then delete the finalized row by primary key.
    draft_query = db.query(Invoice).filter(Invoice.id == draft_id)
    if supports_row_lock(db):
        draft_query = draft_query.with_for_update()
    draft = draft_query.populate_existing().first()
    if not draft or not draft.is_draft:
        raise HTTPException(status_code=404, detail="المسودة غير موجودة")

    if _invoice_month_closure(db, draft) is not None:
        raise HTTPException(
            status_code=400,
            detail="الشهر مقفل. أعد فتحه قبل حذف المسودة.",
        )

    _ensure_invoice_shift_unlocked(db, draft)

    # Snapshot before delete — after `db.delete()` the ORM state is expunged.
    # Field names must match the model: `invoice_no` and `total_amount` exist
    # on Invoice, while the old `invoice_number`/`total` always logged null/0.
    snapshot = {
        "invoice_no": draft.invoice_no,
        "customer_id": draft.customer_id,
        "total_amount": _money(draft.total_amount),
        "item_count": len(draft.items or []),
    }
    for item in draft.items:
        db.delete(item)
    db.delete(draft)
    db.commit()

    audit_log(
        db, request, current_user,
        action="delete_invoice_draft",
        entity_type="invoice",
        entity_id=draft_id,
        description={"deleted": snapshot},
    )
    return {"message": "تم حذف المسودة"}
