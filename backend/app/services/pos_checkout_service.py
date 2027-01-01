"""POS checkout domain logic, extracted from the invoices endpoint.

The manual-invoice endpoint used to carry customer resolution, line-item
pricing, loyalty/tax/service-charge arithmetic, payment-channel checks and
payment recording inline (one ~600-line handler). Those pieces live here
now so they can be unit-tested and reused by a future quote endpoint
without HTTP plumbing; the endpoint keeps only request orchestration,
persistence and response serialisation.

Prices are always re-read from the database here. A ``unit_price`` sent by
the client is display-only and never trusted for money.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.employee_rules import is_service_provider_job_title, normalize_phone
from app.core.errors import http_error
from app.core.pos import (
    PAYMENT_METHOD_LABELS,
    cashier_discount_limit,
    is_payment_method_enabled,
    normalize_invoice_payment_method,
    normalize_payment_instrument,
)
from app.core.roles import normalize_role
from app.crud.core_business import create_cash_transaction
from app.models.appointment import Appointment
from app.models.business_settings import BusinessSettings
from app.models.customer import Customer, normalize_phone as normalize_customer_phone
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.invoice_payment import InvoicePayment
from app.models.offer import Offer
from app.models.offer_service import OfferService
from app.models.pos_shift import PosShift
from app.models.product import Product
from app.models.service import Service
from app.models.user import User
from app.schemas.invoice import InvoiceItemManualCreate, InvoiceManualCreate
from app.services.financial_policy import (
    effective_tax_rate,
    get_financial_policy,
    is_rule_method_enabled,
)
from app.services.loyalty_service import (
    calculate_loyalty_discount,
    calculate_points_redemption,
)


def normalize_money(value: Decimal | int | float | str) -> Decimal:
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        raise HTTPException(status_code=400, detail="قيمة البند غير صالحة")
    if not amount.is_finite() or amount < 0:
        raise HTTPException(status_code=400, detail="قيمة البند يجب أن تكون صفرًا أو أكبر")
    return amount.quantize(Decimal("0.01"))


def clean_customer_name(value: str | None) -> str:
    return " ".join((value or "").split())


def payload_customer_name(payload: InvoiceManualCreate) -> str:
    """The full name the cashier typed, from either payload shape.

    ``customer_name`` is the current field. The first/last pair is kept for
    offline queues written before this field existed.
    """
    full = clean_customer_name(payload.customer_name)
    if full:
        return full
    parts = [
        clean_customer_name(payload.customer_first_name),
        clean_customer_name(payload.customer_last_name),
    ]
    return clean_customer_name(" ".join(part for part in parts if part))


def customer_record_name(customer: Customer | None) -> str:
    if customer is None:
        return ""
    return clean_customer_name(f"{customer.first_name or ''} {customer.last_name or ''}")


def split_customer_name(full_name: str) -> tuple[str, str]:
    parts = full_name.split()
    if not parts:
        return "", ""
    return parts[0], " ".join(parts[1:])


def resolve_invoice_item(
    db: Session, item_data: InvoiceItemManualCreate
) -> tuple[int | None, int | None, int | None, str, Decimal]:
    """Resolve one payload line to its catalogue row and current price."""
    if item_data.item_type == "service":
        service = (
            db.query(Service)
            .filter(Service.id == item_data.service_id, Service.is_active.is_(True))
            .first()
        )
        if service is None:
            raise HTTPException(status_code=400, detail="الخدمة غير موجودة أو غير نشطة")
        return service.id, None, None, service.name_ar or service.name, normalize_money(service.price)

    if item_data.item_type == "product":
        product = (
            db.query(Product)
            .filter(
                Product.id == item_data.product_id,
                Product.is_active.is_(True),
                Product.is_archived.is_(False),
            )
            .first()
        )
        if product is None:
            raise HTTPException(status_code=400, detail="المنتج غير موجود أو غير نشط")
        if product.sell_price is None:
            raise HTTPException(status_code=400, detail="سعر المنتج غير محدد")
        return None, product.id, None, product.name, normalize_money(product.sell_price)

    offer = (
        db.query(Offer)
        .filter(Offer.id == item_data.offer_id, Offer.is_active.is_(True))
        .first()
    )
    if offer is None:
        raise HTTPException(status_code=400, detail="العرض غير موجود أو غير نشط")
    from app.core.clock import salon_now

    today = salon_now().date()
    if offer.start_date and offer.start_date > today:
        raise HTTPException(status_code=400, detail="العرض لم يبدأ بعد")
    if offer.end_date and offer.end_date < today:
        raise HTTPException(status_code=400, detail="انتهى العرض")
    return None, None, offer.id, offer.name_ar or offer.name, normalize_money(offer.offer_price)


def offer_has_service_lines(db: Session, offer_id: int | None) -> bool:
    """Whether an offer bundles at least one service (so someone performs it)."""
    if not offer_id:
        return False
    return (
        db.query(OfferService.id)
        .filter(OfferService.offer_id == offer_id)
        .first()
        is not None
    )


def validate_line_employee(
    db: Session,
    employee_id: int | None,
    *,
    item_type: str,
    offer_id: int | None = None,
) -> Employee | None:
    """Resolve the staff member a service/offer line is attributed to.

    A service line -- or a service offer, one that bundles services -- must
    name its performer. Without one the commission is zero and the service
    log has no owner, so payroll and attribution reports silently disagree
    with what was actually delivered. Products and product-only offers come
    off the shelf and legitimately have nobody.
    """
    if employee_id is None:
        if item_type == "service":
            raise HTTPException(
                status_code=422,
                detail="مقدّم الخدمة مطلوب لبند الخدمة",
            )
        if item_type == "offer" and offer_has_service_lines(db, offer_id):
            raise HTTPException(
                status_code=422,
                detail="مقدّم الخدمة مطلوب لبند العرض",
            )
        return None

    employee = (
        db.query(Employee)
        .filter(Employee.id == employee_id, Employee.is_active.is_(True))
        .first()
    )
    if employee is None:
        raise HTTPException(status_code=400, detail="الموظف المحدد غير موجود أو غير نشط")
    if item_type in ("service", "offer") and not (
        is_service_provider_job_title(employee.job_title)
        or employee.job_title == "barber_assistant"
    ):
        raise HTTPException(
            status_code=400,
            detail="الموظف المحدد لا يمكنه تقديم الخدمات",
        )
    return employee


def line_commission_amount(employee: Employee | None, line_total: Decimal) -> Decimal:
    """Commission for one invoice line, or zero when it does not apply."""
    if employee is None:
        return Decimal("0.00")

    if is_service_provider_job_title(employee.job_title):
        rate = Decimal(str(employee.commission_rate if employee.receives_commission else 0))
    elif employee.job_title == "barber_assistant" and employee.receives_commission:
        rate = Decimal(str(employee.assistant_commission_rate or 0))
    else:
        rate = Decimal("0")

    if rate <= 0:
        return Decimal("0.00")

    return (line_total * rate / Decimal("100")).quantize(Decimal("0.01"))


def current_shift_for(db: Session, current_user: User) -> PosShift | None:
    """The open shift this sale belongs to.

    Same resolution as `get_current_active_shift`: the operator's own shift
    first, then -- for owner/admin/manager -- the salon's one open shift. The
    two used to disagree: the endpoint gate accepted a manager selling on the
    cashier's shift while this attribution query returned None, so the
    invoice and its payments were stamped with no shift and disappeared from
    that shift's settlement. The schema allows one open shift salon-wide.
    """
    own_shift = (
        db.query(PosShift)
        .filter(PosShift.user_id == current_user.id, PosShift.status == "open")
        .order_by(PosShift.id.desc())
        .first()
    )
    if own_shift is not None:
        return own_shift
    if normalize_role(current_user.role) in {"admin", "owner", "manager"}:
        return (
            db.query(PosShift)
            .filter(PosShift.status == "open")
            .order_by(PosShift.id.desc())
            .first()
        )
    return None


def existing_invoice_for_appointment(db: Session, appointment_id: int | None) -> Invoice | None:
    if not appointment_id:
        return None
    return (
        db.query(Invoice)
        .filter(Invoice.appointment_id == appointment_id)
        .order_by(Invoice.id)
        .first()
    )


def raise_appointment_already_invoiced(existing: Invoice) -> None:
    raise http_error(
        409,
        "APPOINTMENT_ALREADY_INVOICED",
        f"تم إصدار فاتورة لهذا الحجز بالفعل ({existing.invoice_no})",
        invoice_id=existing.id,
        invoice_no=existing.invoice_no,
        appointment_id=existing.appointment_id,
    )


def ensure_appointment_not_invoiced(db: Session, appointment_id: int | None) -> None:
    existing = existing_invoice_for_appointment(db, appointment_id)
    if existing is not None:
        raise_appointment_already_invoiced(existing)


@dataclass(frozen=True)
class ResolvedCustomer:
    customer: Customer
    customer_id: int
    customer_name_snapshot: str


@dataclass(frozen=True)
class ResolvedCheckoutItems:
    items: list[InvoiceItem]
    subtotal: Decimal
    main_barber_id: int | None


@dataclass(frozen=True)
class CheckoutTotals:
    subtotal: Decimal
    loyalty_discount: Decimal
    manual_discount: Decimal
    points_redeemed: Decimal
    redemption_discount: Decimal
    total_discount: Decimal
    taxable_amount: Decimal
    tax_rate: Decimal
    service_charge_amount: Decimal
    tax_amount: Decimal
    final_amount: Decimal


@dataclass(frozen=True)
class QuoteCustomer:
    customer_id: int | None
    customer_name_snapshot: str


@dataclass(frozen=True)
class CheckoutQuote:
    customer_id: int | None
    customer_name_snapshot: str
    items: list[InvoiceItem]
    totals: CheckoutTotals
    payment_method: str
    requires_approval: bool
    approval_limit: Decimal


class PosCheckoutService:
    """Customer/item/pricing/payment steps of a manual POS sale."""

    @staticmethod
    def _find_customer_by_phone(
        db: Session, phone: str, folded_phone: str
    ) -> Customer | None:
        """Active customer owning this number, matching every stored spelling.

        Kept in one place because it is used twice on the same sale: once as
        the pre-check, and once to recover from a concurrent insert that the
        partial unique index rejected (see resolve_customer).
        """
        return (
            db.query(Customer)
            .filter(
                Customer.is_deleted.is_(False),
                or_(
                    Customer.phone_norm == folded_phone,
                    Customer.second_phone_norm == folded_phone,
                    Customer.phone == phone,
                    Customer.phone == folded_phone,
                    Customer.second_phone == phone,
                    Customer.second_phone == folded_phone,
                ),
            )
            .first()
        )

    @staticmethod
    def resolve_customer(db: Session, payload: InvoiceManualCreate) -> ResolvedCustomer:
        entered_name = payload_customer_name(payload)
        customer: Customer | None = None
        customer_id = payload.customer_id

        if customer_id:
            customer = (
                db.query(Customer)
                .filter(
                    Customer.customer_id == customer_id,
                    Customer.is_deleted.is_(False),
                )
                .first()
            )
            if customer is None:
                raise HTTPException(status_code=404, detail="العميل غير موجود")

        # An appointment already identifies the buyer; derive the record
        # from it when the till did not send one explicitly.
        if customer is None and payload.appointment_id:
            appt = (
                db.query(Appointment)
                .filter(Appointment.id == payload.appointment_id)
                .first()
            )
            if appt and appt.customer_id:
                customer = (
                    db.query(Customer)
                    .filter(Customer.customer_id == appt.customer_id)
                    .first()
                )
                if customer is not None:
                    customer_id = customer.customer_id

        # The phone number is the till's identity key: resolve it before
        # creating anything, so a returning customer keeps their history
        # and loyalty tier. Matching goes through phone_norm (+20 folding)
        # as well as the raw stored spellings.
        phone = normalize_phone(payload.customer_phone)
        folded_phone = normalize_customer_phone(payload.customer_phone)
        if customer is None and phone:
            customer = PosCheckoutService._find_customer_by_phone(
                db, phone, folded_phone
            )
            if customer is not None:
                customer_id = customer.customer_id

        if customer is None:
            # No existing record: the name is mandatory and must carry at
            # least three segments (first / father / family).
            if not entered_name:
                raise HTTPException(status_code=422, detail="اسم العميل مطلوب")
            if len(entered_name.split()) < 3:
                raise HTTPException(
                    status_code=422,
                    detail="اسم العميل يجب أن يتكوّن من 3 مقاطع على الأقل",
                )

            if phone:
                first_name, last_name = split_customer_name(entered_name)
                customer = Customer(
                    first_name=first_name,
                    last_name=last_name,
                    phone=phone,
                )
                # The pre-check above is a read followed by a write, so two
                # tills can both miss the same new number and both insert it.
                # The partial unique index (uq_customers_phone_norm_active)
                # is the real arbiter: flush inside a SAVEPOINT so losing the
                # race rolls back only this insert, then reuse the winner's
                # row instead of failing the whole sale with a 500.
                try:
                    with db.begin_nested():
                        db.add(customer)
                        db.flush()
                    customer_id = customer.customer_id
                except IntegrityError:
                    customer = PosCheckoutService._find_customer_by_phone(
                        db, phone, folded_phone
                    )
                    if customer is None:
                        raise
                    customer_id = customer.customer_id
            else:
                # A guest sale with no phone still needs a customer row
                # for the invoice FK; the typed name lives in the snapshot.
                # Only an ACTIVE Walk-in may be reused: the archived row can
                # still exist with the same name, and attaching new money to
                # it would hide the sale from the CRM (CUST-32).
                customer = (
                    db.query(Customer)
                    .filter(
                        Customer.first_name == "Walk-in",
                        Customer.is_deleted.is_(False),
                    )
                    .order_by(Customer.customer_id.asc())
                    .first()
                )
                if customer is None:
                    customer = Customer(
                        first_name="Walk-in",
                        last_name="Customer",
                        phone="0000000000",
                    )
                    db.add(customer)
                    db.flush()
                customer_id = customer.customer_id

        snapshot = entered_name or customer_record_name(customer) or "Walk-in"
        return ResolvedCustomer(
            customer=customer,
            customer_id=int(customer_id),
            customer_name_snapshot=snapshot,
        )

    @staticmethod
    def resolve_items(db: Session, payload: InvoiceManualCreate) -> ResolvedCheckoutItems:
        total_amount = Decimal("0.00")
        items: list[InvoiceItem] = []
        main_barber_id: int | None = None

        for item_data in payload.items:
            service_id, product_id, offer_id, item_name, price = resolve_invoice_item(
                db, item_data
            )
            qty = item_data.quantity
            line_total = price * qty
            total_amount += line_total

            # Per-line attribution: who did this, and what they earned.
            # Products get no employee (nothing was "performed").
            employee = (
                None
                if item_data.item_type == "product"
                else validate_line_employee(
                    db,
                    item_data.employee_id,
                    item_type=item_data.item_type,
                    offer_id=item_data.offer_id,
                )
            )
            if not main_barber_id and employee is not None:
                main_barber_id = employee.id

            items.append(
                InvoiceItem(
                    service_id=service_id,
                    product_id=product_id,
                    offer_id=offer_id,
                    service_name=item_name,
                    quantity=qty,
                    unit_price=price,
                    total_price=line_total,
                    employee_id=employee.id if employee else None,
                    commission_amount=line_commission_amount(employee, line_total),
                )
            )

        return ResolvedCheckoutItems(
            items=items,
            subtotal=total_amount.quantize(Decimal("0.01")),
            main_barber_id=main_barber_id,
        )

    @staticmethod
    def validate_payment_channel(
        policy: dict,
        business_settings: BusinessSettings | None,
        requested_method: str,
        split_payments: list | None = None,
    ) -> str:
        """Canonical method, or 400 when the owner disabled that channel.

        A split tender is only as legal as its legs: `"split"` itself
        bypassed every channel check, so disabling card/wallet in the
        financial rules did not stop a split payment containing them.
        When the legs are supplied, each one is validated like a
        single-method sale; a nested "split" leg is rejected outright.
        """
        requested_method = normalize_invoice_payment_method(requested_method)
        if requested_method == "split":
            for leg in split_payments or []:
                leg_method = str(getattr(leg, "payment_method", "") or "")
                if normalize_invoice_payment_method(leg_method) == "split":
                    raise HTTPException(
                        status_code=400, detail="لا يمكن تقسيم دفعة مجزأة مرة أخرى"
                    )
                PosCheckoutService.validate_payment_channel(
                    policy, business_settings, leg_method
                )
            return requested_method
        if not is_rule_method_enabled(policy, requested_method):
            raise HTTPException(status_code=400, detail="طريقة الدفع غير مفعّلة في القواعد المالية")
        try:
            channel_open = (
                is_payment_method_enabled(business_settings, requested_method)
                if business_settings is not None
                else True
            )
        except ValueError:
            channel_open = False
        if not channel_open:
            raise HTTPException(status_code=400, detail="طريقة الدفع غير مفعّلة في إعدادات المحل")
        return requested_method

    @staticmethod
    def calculate_totals(
        db: Session,
        *,
        payload: InvoiceManualCreate,
        current_user: User,
        customer_id: int,
        subtotal: Decimal,
        business_settings: BusinessSettings | None,
        policy: dict,
    ) -> CheckoutTotals:
        total_amount = subtotal.quantize(Decimal("0.01"))
        loyalty_discount = normalize_money(
            calculate_loyalty_discount(db, customer_id, total_amount)
        )
        manual_discount = normalize_money(payload.discount_amount)

        # The limit is the owner's setting, read through the one rule the
        # till mirrors. Role comparison goes through normalize_role so
        # "Cashier" cannot slip past a lowercase check.
        if (
            normalize_role(current_user.role) == "cashier"
            and business_settings
            and manual_discount > 0
        ):
            allowed = cashier_discount_limit(business_settings, total_amount)
            if manual_discount > allowed:
                # A structured code, like the approval gate: the till must not
                # open the manager-approval dialog for a cap a token cannot
                # clear (only an approved discount request can).
                raise http_error(
                    403,
                    "DISCOUNT_LIMIT_EXCEEDED",
                    "الخصم يتجاوز الحد المسموح لك؛ أنشئ طلب خصم للاعتماد",
                )

        requested_points = normalize_money(getattr(payload, "points_redeemed", 0) or 0)
        max_redeemable = (total_amount - manual_discount - loyalty_discount).quantize(
            Decimal("0.01")
        )
        if max_redeemable < 0:
            max_redeemable = Decimal("0.00")
        points_redeemed, redemption_discount = calculate_points_redemption(
            db, customer_id, requested_points, max_redeemable
        )
        if requested_points > 0 and points_redeemed <= 0:
            raise HTTPException(status_code=400, detail="لا يمكن استبدال النقاط بهذه القيمة حالياً")

        total_manual_discount = (
            manual_discount + loyalty_discount + redemption_discount
        ).quantize(Decimal("0.01"))
        if total_manual_discount > total_amount:
            raise HTTPException(status_code=400, detail="الخصم لا يمكن أن يتجاوز إجمالي الفاتورة")

        # `requireDiscountReason` covers every discount; a loyalty-only
        # discount is system-generated and supplies its own reason.
        discount_reason_provided = str(payload.discount_reason or "").strip()
        loyalty_only_discount = (
            total_manual_discount > 0
            and manual_discount <= 0
            and (loyalty_discount > 0 or redemption_discount > 0)
        )
        if (
            policy.get("requireDiscountReason")
            and total_manual_discount > 0
            and not discount_reason_provided
            and not loyalty_only_discount
        ):
            raise HTTPException(status_code=422, detail="سبب الخصم مطلوب لهذه الفاتورة")

        taxable_amount = (total_amount - total_manual_discount).quantize(Decimal("0.01"))

        # VAT at the rate in force at sale time, snapshotted on the invoice.
        tax_rate = effective_tax_rate(policy, business_settings)
        service_charge_rate = Decimal(str(policy.get("serviceChargeRate", 0) or 0))
        service_charge_amount = (
            taxable_amount * service_charge_rate / Decimal("100")
        ).quantize(Decimal("0.01"))
        tax_base = (
            taxable_amount + service_charge_amount
            if policy.get("serviceChargeTaxable")
            else taxable_amount
        )
        tax_amount = (tax_base * tax_rate / Decimal("100")).quantize(Decimal("0.01"))
        final_amount = (taxable_amount + tax_amount + service_charge_amount).quantize(
            Decimal("0.01")
        )

        return CheckoutTotals(
            subtotal=total_amount,
            loyalty_discount=loyalty_discount,
            manual_discount=manual_discount,
            points_redeemed=points_redeemed,
            redemption_discount=redemption_discount,
            total_discount=total_manual_discount,
            taxable_amount=taxable_amount,
            tax_rate=tax_rate,
            service_charge_amount=service_charge_amount,
            tax_amount=tax_amount,
            final_amount=final_amount,
        )

    @staticmethod
    def resolve_customer_for_quote(
        db: Session, payload: InvoiceManualCreate
    ) -> QuoteCustomer:
        """Read-only customer resolution for a price quote.

        Mirrors `resolve_customer` lookups (explicit id, appointment,
        phone) but NEVER creates a row: a quote is a preview, and creating
        customers on preview would pollute the table with abandoned sales.
        Unknown buyers quote with ``customer_id=None`` and no loyalty —
        exactly what the eventual sale would give a brand-new customer.
        """
        entered_name = payload_customer_name(payload)
        customer: Customer | None = None

        if payload.customer_id:
            customer = (
                db.query(Customer)
                .filter(
                    Customer.customer_id == payload.customer_id,
                    Customer.is_deleted.is_(False),
                )
                .first()
            )
            if customer is None:
                raise HTTPException(status_code=404, detail="العميل غير موجود")

        if customer is None and payload.appointment_id:
            appt = (
                db.query(Appointment)
                .filter(Appointment.id == payload.appointment_id)
                .first()
            )
            if appt and appt.customer_id:
                customer = (
                    db.query(Customer)
                    .filter(Customer.customer_id == appt.customer_id)
                    .first()
                )

        phone = normalize_phone(payload.customer_phone)
        folded_phone = normalize_customer_phone(payload.customer_phone)
        if customer is None and phone:
            customer = (
                db.query(Customer)
                .filter(
                    Customer.is_deleted.is_(False),
                    or_(
                        Customer.phone_norm == folded_phone,
                        Customer.second_phone_norm == folded_phone,
                        Customer.phone == phone,
                        Customer.phone == folded_phone,
                        Customer.second_phone == phone,
                        Customer.second_phone == folded_phone,
                    ),
                )
                .first()
            )

        if customer is None:
            if not entered_name:
                raise HTTPException(status_code=422, detail="اسم العميل مطلوب")
            if len(entered_name.split()) < 3:
                raise HTTPException(
                    status_code=422,
                    detail="اسم العميل يجب أن يتكوّن من 3 مقاطع على الأقل",
                )
            return QuoteCustomer(customer_id=None, customer_name_snapshot=entered_name)

        return QuoteCustomer(
            customer_id=customer.customer_id,
            customer_name_snapshot=entered_name or customer_record_name(customer) or "Walk-in",
        )

    @staticmethod
    def quote_checkout(
        db: Session,
        *,
        payload: InvoiceManualCreate,
        current_user: User,
    ) -> CheckoutQuote:
        """Server-priced preview of a sale. No writes, no token consumed.

        The till calls this immediately before submitting so a price that
        changed since the catalogue loaded surfaces as a mismatch the
        cashier sees *before* money moves, instead of silently charging
        the new price. Approval is reported, not enforced — enforcing it
        here would burn the manager token on a preview.
        """
        business_settings = db.query(BusinessSettings).first()
        policy = get_financial_policy(db)
        quote_customer = PosCheckoutService.resolve_customer_for_quote(db, payload)
        resolved_items = PosCheckoutService.resolve_items(db, payload)
        requested_method = PosCheckoutService.validate_payment_channel(
            policy,
            business_settings,
            str(payload.payment_method or "cash"),
            split_payments=payload.split_payments,
        )
        totals = PosCheckoutService.calculate_totals(
            db,
            payload=payload,
            current_user=current_user,
            customer_id=quote_customer.customer_id or 0,
            subtotal=resolved_items.subtotal,
            business_settings=business_settings,
            policy=policy,
        )
        approval_limit = Decimal(str(policy.get("maxInvoiceWithoutApproval", 0) or 0))
        requires_approval = bool(
            policy.get("requireManagerApprovalAboveLimit")
            and approval_limit > 0
            and totals.final_amount > approval_limit
            and normalize_role(current_user.role) == "cashier"
        )
        return CheckoutQuote(
            customer_id=quote_customer.customer_id,
            customer_name_snapshot=quote_customer.customer_name_snapshot,
            items=resolved_items.items,
            totals=totals,
            payment_method=requested_method,
            requires_approval=requires_approval,
            approval_limit=approval_limit,
        )

    @staticmethod
    def record_payments(
        db: Session,
        *,
        invoice: Invoice,
        shift: PosShift | None,
        current_user: User,
        customer_id: int,
        main_barber_id: int | None,
        items: list[InvoiceItem],
        payload: InvoiceManualCreate,
        final_amount: Decimal,
    ) -> None:
        """Book the payment rows and their cashbox movements (no commit)."""
        first_item_name = items[0].service_name if items else "خدمات"

        def record_one(payment_method: str, amount: Decimal, reference_no: str) -> None:
            # A negative leg is a caller bug, not an empty leg: fail loudly
            # instead of booking a payment row that would corrupt the drawer
            # total. Zero legs stay skippable (a split can leave an unused row).
            if amount < 0:
                raise HTTPException(
                    status_code=400, detail="مبلغ الدفعة لا يمكن أن يكون سالبًا"
                )
            if amount == 0:
                return
            canonical_method = normalize_payment_instrument(payment_method).value
            db.add(
                InvoicePayment(
                    invoice_id=invoice.id,
                    payment_method=canonical_method,
                    amount=amount,
                    reference_no=reference_no,
                    received_by_user_id=current_user.id,
                    shift_id=shift.id if shift else None,
                )
            )
            create_cash_transaction(
                db,
                direction="in",
                amount=amount.quantize(Decimal("0.01")),
                transaction_type="invoice_payment",
                payment_method=canonical_method,
                notes=(
                    f"تحصيل فاتورة {invoice.invoice_no} - {first_item_name} "
                    f"({PAYMENT_METHOD_LABELS.get(canonical_method, canonical_method)})"
                ),
                user_id=current_user.id,
                reference_type="invoice",
                reference_id=invoice.id,
                reference_no=reference_no,
                customer_id=customer_id,
                employee_id=main_barber_id,
                commit=False,
            )

        if payload.payment_method == "split":
            # Defense in depth: the quote path validates the legs, but
            # record_payments is also reached from appointment invoicing,
            # which never quoted. Re-validate here against the live
            # policy so a disabled channel cannot be booked, split or not.
            PosCheckoutService.validate_payment_channel(
                get_financial_policy(db),
                db.query(BusinessSettings).first(),
                "split",
                split_payments=payload.split_payments,
            )
            for index, split_payment in enumerate(payload.split_payments or [], start=1):
                record_one(
                    split_payment.payment_method,
                    split_payment.amount,
                    f"{invoice.invoice_no}-split-{index}",
                )
        else:
            record_one(payload.payment_method, final_amount, invoice.invoice_no)
