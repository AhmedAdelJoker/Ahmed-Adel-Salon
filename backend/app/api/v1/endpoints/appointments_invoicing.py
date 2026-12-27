"""Appointment invoicing.

Split from the appointments router: issuing the invoice for a finished
appointment runs the shared POS checkout rules, so it owns its router and
keeps the booking router focused on appointment state.
"""
from decimal import Decimal
from typing import Optional
from fastapi import Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.core.booking_status import bump_appointment_version
from app.models.user import User
from app.models.employee import Employee
from app.models.customer import Customer
from app.models.appointment import Appointment
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.business_settings import BusinessSettings
from app.core.clock import salon_now
from app.core.pos import normalize_payment_instrument
from app.services.appointments.serialization import appointment_eager_options
from app.services.appointments.events import publish_appointment_event
from app.models.service_session import ServiceSession
from app.schemas.invoice import InvoiceItemManualCreate, InvoiceManualCreate, IssueInvoiceResponse
from app.api.deps import require_cashier_manager_owner_write
from app.services.invoice_number_service import generate_invoice_no
from app.services.pdf_service import generate_invoice_pdf
from app.services.inventory_service import deduct_stock_for_invoice
from app.services.loyalty_service import update_customer_loyalty
from app.core.roles import normalize_role
from app.services.expense_governance import ensure_month_open
from app.services.financial_policy import get_financial_policy
from app.services.manager_approval_service import PURPOSE_INVOICE_CREATE, consume_manager_approval
from app.services.pos_checkout_service import PosCheckoutService, current_shift_for, ensure_appointment_not_invoiced, existing_invoice_for_appointment, line_commission_amount, raise_appointment_already_invoiced
import logging

logger = logging.getLogger(__name__)

from fastapi import APIRouter

router = APIRouter(prefix="/appointments", tags=["Appointments"])


def appointment_checkout_payload(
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

    payload = appointment_checkout_payload(appointment, appointment_services, canonical_method)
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
            # This endpoint's idempotency is the appointment itself (one
            # invoice per appointment), so the approval is pinned to it.
            binding=f"appointment:{appointment.id}",
        )
        approver_user_id = approver.id

    shift = current_shift_for(db, current_user)
    customer = db.query(Customer).filter(Customer.customer_id == appointment.customer_id).first()
    barber = db.query(Employee).filter(Employee.id == appointment.barber_id).first()

    invoice = Invoice(
        invoice_no=generate_invoice_no(db),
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

    publish_appointment_event(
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
