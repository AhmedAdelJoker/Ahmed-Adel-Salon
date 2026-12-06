from datetime import datetime
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator


class InvoiceItemManualCreate(BaseModel):
    item_type: Literal["service", "product", "offer"]
    service_id: Optional[int] = None
    product_id: Optional[int] = None
    offer_id: Optional[int] = None
    quantity: int = Field(default=1, gt=0)
    employee_id: Optional[int] = None
    unit_price: Optional[Decimal] = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_reference(self):
        reference_fields = {
            "service": "service_id",
            "product": "product_id",
            "offer": "offer_id",
        }
        expected_field = reference_fields[self.item_type]
        if getattr(self, expected_field) is None:
            raise ValueError(f"مرجع {self.item_type} مطلوب")
        if any(
            getattr(self, field) is not None
            for field in reference_fields.values()
            if field != expected_field
        ):
            raise ValueError("يجب إرسال مرجع واحد فقط sesuai نوع البند")
        return self


class SplitPaymentItem(BaseModel):
    payment_method: Literal["cash", "card", "bank_transfer", "wallet"]
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


class InvoiceManualCreate(BaseModel):
    customer_id: Optional[int] = None
    # Full name as typed at the till. The split first/last fields are kept for
    # older clients; new clients send the whole name in one field (three
    # segments minimum for a walk-in sale).
    customer_name: Optional[str] = Field(default=None, max_length=200)
    customer_first_name: Optional[str] = None
    customer_last_name: Optional[str] = None
    customer_phone: Optional[str] = None
    payment_method: Literal[
        "cash",
        "card",
        "bank_transfer",
        "wallet",
        "instapay",
        "bank_card",
        "vodafone_cash",
        "mada",
        "split",
    ]
    split_payments: Optional[List[SplitPaymentItem]] = Field(default=None, min_length=1)
    discount_amount: Decimal = Field(
        default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2
    )
    # Loyalty points the customer chose to redeem at checkout. The server
    # computes the discount from the configured redemption_rate and caps it at
    # the payable amount / available balance.
    points_redeemed: Decimal = Field(
        default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2
    )
    # Owner rule `requireDiscountReason`: the till sends the cashier's note.
    discount_reason: Optional[str] = Field(default=None, max_length=500)
    # Owner rule `requireManagerApprovalAboveLimit`: credentials of the
    # manager who authorised this sale, collected in the POS dialog.
    approver_username: Optional[str] = Field(default=None, max_length=150)
    approver_password: Optional[str] = Field(default=None, max_length=255)
    appointment_id: Optional[int] = None
    items: List[InvoiceItemManualCreate] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_split_payments(self):
        if self.payment_method == "split" and not self.split_payments:
            raise ValueError("الدفع المقسوم يتطلب قسمة الدفع")
        if self.payment_method != "split" and self.split_payments:
            raise ValueError("قسمة الدفع متاحة فقط مع payment_method=split")
        return self


class DraftFinalizePayload(BaseModel):
    """Optional manager-approval credentials for draft finalisation.

    Finalising a draft by a cashier above the owner's approval limit is
    subject to the same manager-approval gate as direct manual creation,
    so the till can send the approver's credentials with the finalize
    call. Both fields are optional: existing clients that finalize with
    no body keep working whenever no approval is required.
    """

    approver_username: Optional[str] = Field(default=None, max_length=150)
    approver_password: Optional[str] = Field(default=None, max_length=255)


class InvoiceItemRead(BaseModel):
    id: int
    service_id: Optional[int] = None
    product_id: Optional[int] = None
    offer_id: Optional[int] = None
    service_name: str
    quantity: int
    unit_price: Decimal
    total_price: Decimal
    # Who performed the service / ran the offer, and what they earned on this
    # line. Null + 0 for products (no service attribution, no commission) and
    # for rows written before per-line attribution existed.
    employee_id: Optional[int] = None
    commission_amount: Decimal = Decimal("0.00")

    model_config = ConfigDict(from_attributes=True)


class InvoiceRead(BaseModel):
    id: int
    invoice_no: str
    appointment_id: Optional[int] = None
    customer_id: int
    barber_id: Optional[int] = None
    customer_name: Optional[str] = None
    customer_name_snapshot: Optional[str] = None
    barber_name: Optional[str] = None
    payment_method: str
    subtotal_amount: Decimal = Decimal("0.00")
    discount_amount: Decimal = Decimal("0.00")
    points_redeemed: Decimal = Decimal("0.00")
    redemption_discount_amount: Decimal = Decimal("0.00")
    # Snapshotted at sale time (see the manual-invoice endpoint): the rate the
    # VAT was applied at, and the amount it added. Changing the settings today
    # must not rewrite a year-old invoice's figures.
    tax_rate: Decimal = Decimal("0.00")
    tax_amount: Decimal = Decimal("0.00")
    service_charge_amount: Decimal = Decimal("0.00")
    total_amount: Decimal
    shift_id: Optional[int] = None
    # Manager who approved this sale when approval above the configured
    # limit was required; persisted for audit. Null when no approval was
    # used (or for rows written before the column existed).
    approver_user_id: Optional[int] = None
    pdf_path: Optional[str] = None
    created_at: datetime

    items: List[InvoiceItemRead] = []

    model_config = ConfigDict(from_attributes=True)


class IssueInvoiceResponse(BaseModel):
    message: str
    invoice_id: int
    invoice_no: str