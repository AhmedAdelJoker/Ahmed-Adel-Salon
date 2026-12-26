"""Drawer settlement schemas (expected vs counted cash, per shift).

Split out of pos_shift.py: settlement is its own reconciliation domain
(read report + archive, settle/approve/reopen commands, append-only
audit events) and keeps growing independently of the shift lifecycle.
"""

import json
from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


def normalize_denominations(value: Optional[str]) -> Optional[str]:
    if value is None or not value.strip():
        return None
    try:
        counts = json.loads(value)
    except (TypeError, json.JSONDecodeError) as exc:
        raise ValueError("denomination counts must be valid JSON") from exc
    if not isinstance(counts, dict):
        raise ValueError("denomination counts must be a JSON object")
    if len(counts) > 50:
        raise ValueError("too many denomination entries")

    normalized: dict[str, int] = {}
    for raw_denomination, count in counts.items():
        if isinstance(count, bool) or not isinstance(count, int) or count < 0 or count > 1_000_000:
            raise ValueError("denomination counts must be non-negative integers")
        try:
            denomination = Decimal(str(raw_denomination))
        except Exception as exc:
            raise ValueError("denomination key must be a valid decimal") from exc
        if not denomination.is_finite() or denomination <= 0 or denomination > Decimal("100000"):
            raise ValueError("denomination key must be a positive finite amount")
        if denomination != denomination.quantize(Decimal("0.01")):
            raise ValueError("denomination key must have at most 2 decimal places")
        if count == 0:
            continue
        key = str(denomination.quantize(Decimal("0.01")).normalize())
        # normalize() can emit scientific notation (e.g. 5E+2); use plain format.
        if "E" in key.upper():
            key = format(denomination.quantize(Decimal("0.01")), "f").rstrip("0").rstrip(".")
        else:
            # keep a clean decimal string (200 -> "200", 0.5 -> "0.5")
            key = format(denomination.quantize(Decimal("0.01")), "f").rstrip("0").rstrip(".")
        if not key:
            key = "0"
        normalized[key] = count

    if not normalized:
        return None
    ordered = dict(sorted(normalized.items(), key=lambda item: Decimal(item[0]), reverse=True))
    return json.dumps(ordered, ensure_ascii=False, separators=(",", ":"))


class DailySummaryUserRead(BaseModel):
    full_name: Optional[str] = None
    username: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class CashSettlementMovement(BaseModel):
    """One cashbox movement tied to a shift's reconciliation."""
    id: int
    transaction_no: Optional[str] = None
    direction: str            # "in" or "out"
    type: str                 # "opening_balance", "invoice_payment", "expense_payment", "manual_deposit", ...
    amount: Decimal
    payment_method: str | None = None
    reference_type: str | None = None
    reference_id: int | None = None
    reference_no: str | None = None
    notes: str | None = None
    transaction_date: datetime | None = None
    balance_after: Decimal | None = None
    shift_id: int | None = None
    created_by_user_id: int | None = None
    created_by_name: Optional[str] = None
    created_by_username: Optional[str] = None


class CashSettlementInvoiceItem(BaseModel):
    name: str
    item_type: Literal["service", "product"]
    quantity: int
    unit_price: Decimal
    total_price: Decimal
    employee_name: Optional[str] = None


class CashSettlementInvoice(BaseModel):
    id: int
    invoice_no: str
    created_at: datetime
    payment_method: str
    subtotal_amount: Decimal
    discount_amount: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    service_count: int = 0
    product_count: int = 0
    cashier_name: Optional[str] = None
    items: list[CashSettlementInvoiceItem] = []


class CashSettlementExpense(BaseModel):
    id: int
    title: Optional[str] = None
    category: str
    amount: Decimal
    payment_method: Optional[str] = None
    status: str
    business_date: date | None = None
    created_at: datetime | None = None
    recipient_name: Optional[str] = None
    cash_transaction_id: int | None = None
    created_by_name: Optional[str] = None


class CashSettlementDenomination(BaseModel):
    denomination: Decimal
    count: int
    total: Decimal


class CashSettlementAuditRead(BaseModel):
    action: Literal["settled", "approved", "reopened"]
    expected_closing_cash: Decimal
    actual_closing_cash: Decimal
    variance: Decimal
    variance_reason: Optional[str] = None
    note: Optional[str] = None
    correction_transaction_id: Optional[int] = None
    created_at: datetime
    created_by_user_id: Optional[int] = None
    created_by_name: Optional[str] = None
    created_by_username: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class CashSettlementShiftRead(BaseModel):
    """One shift's drawer reconciliation: expected vs actual counted cash."""
    id: int
    status: str
    user: Optional[DailySummaryUserRead] = None
    opened_at: datetime | None
    closed_at: datetime | None
    opening_cash: Decimal = Decimal("0")
    expected_closing_cash: Decimal = Decimal("0")
    actual_closing_cash: Decimal | None = None
    variance: Decimal | None = None          # expected − actual
    total_sales: Decimal = Decimal("0")
    invoice_count: int = 0
    discount_total: Decimal = Decimal("0")
    opening_note: Optional[str] = None
    closing_note: Optional[str] = None
    close_reason: Optional[str] = None
    discrepancy_note: Optional[str] = None
    denominations: list[CashSettlementDenomination] = []
    opened_by_user_id: int | None = None
    opened_by_name: Optional[str] = None
    closed_by_user_id: int | None = None
    closed_by_name: Optional[str] = None
    manager_reviewed_by_user_id: int | None = None
    manager_reviewed_by_name: Optional[str] = None
    manager_review_note: Optional[str] = None
    cash_sales: Decimal = Decimal("0")
    card_sales: Decimal = Decimal("0")
    split_sales: Decimal = Decimal("0")
    service_count: int = 0
    product_count: int = 0
    total_expenses: Decimal = Decimal("0")
    cash_expenses: Decimal = Decimal("0")
    pending_expenses_total: Decimal = Decimal("0")
    pending_expenses_count: int = 0
    invoices: list[CashSettlementInvoice] = []
    expenses: list[CashSettlementExpense] = []
    pending_expenses: list[CashSettlementExpense] = []
    cash_in_total: Decimal = Decimal("0")
    cash_out_total: Decimal = Decimal("0")
    net_cash_flow: Decimal = Decimal("0")
    movements: list[CashSettlementMovement] = []
    is_settled: bool = False                 # actual_closing_cash confirmed by a settle action
    settlement_audit: Optional[CashSettlementAuditRead] = None
    approval_audit: Optional[CashSettlementAuditRead] = None
    reopen_audit: Optional[CashSettlementAuditRead] = None
    approval_status: Literal["not_counted", "pending", "approved"] = "not_counted"

    model_config = ConfigDict(from_attributes=True)


class CashSettlementSummary(BaseModel):
    # Expected drawer cash across EVERY closed shift of the day.
    total_expected: Decimal = Decimal("0")
    # Expected cash across counted shifts only — the basis of total_variance.
    total_expected_counted: Decimal = Decimal("0")
    total_actual: Decimal = Decimal("0")
    # total_expected_counted − total_actual (counted shifts only).
    total_variance: Decimal = Decimal("0")
    total_in: Decimal = Decimal("0")
    total_out: Decimal = Decimal("0")
    net_flow: Decimal = Decimal("0")
    shift_count: int = 0
    settled_count: int = 0
    overage_count: int = 0
    shortage_count: int = 0
    approved_count: int = 0
    pending_approval_count: int = 0
    legacy_settlement_count: int = 0


class CashSettlementRead(BaseModel):
    date: date
    shifts: list[CashSettlementShiftRead]
    summary: CashSettlementSummary
    can_settle: bool = False
    can_approve: bool = False
    can_reopen: bool = False


class CashSettlementArchiveDay(BaseModel):
    """One day in the drawer-settlement archive."""

    date: date
    shift_count: int = 0
    counted_count: int = 0
    approved_count: int = 0
    pending_approval_count: int = 0
    shortage_count: int = 0
    overage_count: int = 0
    expected_total: Decimal = Decimal("0")
    expected_counted_total: Decimal = Decimal("0")
    actual_total: Decimal = Decimal("0")
    variance_total: Decimal = Decimal("0")
    status: Literal[
        "no_shifts",
        "unsettled",
        "partial",
        "shortage",
        "overage",
        "pending_approval",
        "approved",
    ] = "no_shifts"


class CashSettlementArchiveRead(BaseModel):
    start_date: date
    end_date: date
    days: list[CashSettlementArchiveDay] = []


# Why the counted cash disagrees with the expected till balance. Required
# whenever |variance| exceeds tolerance; "other" additionally needs a note.
VarianceReason = Literal[
    "counting_error",
    "unrecorded_expense",
    "unrecorded_income",
    "cash_missing",
    "cash_surplus_found",
    "other",
]


class SettleShiftPayload(BaseModel):
    counted_cash: Decimal = Field(
        ...,
        ge=0,
        max_digits=10,
        decimal_places=2,
        allow_inf_nan=False,
    )
    settlement_note: Optional[str] = Field(default=None, max_length=1000)
    variance_reason: Optional[VarianceReason] = None
    denominations_json: Optional[str] = Field(default=None, max_length=4000)
    discrepancy_note: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("denominations_json")
    @classmethod
    def validate_denominations(cls, value: Optional[str]) -> Optional[str]:
        return normalize_denominations(value)

    model_config = ConfigDict(populate_by_name=True)


class SettleShiftResult(BaseModel):
    shift_id: int
    expected_closing_cash: Decimal
    actual_closing_cash: Decimal
    variance: Decimal
    correction_transaction_id: int | None = None
    is_settled: bool
    settlement_audit: CashSettlementAuditRead
    approval_status: Literal["pending", "approved"] = "pending"


class ApproveSettlementPayload(BaseModel):
    review_note: Optional[str] = Field(default=None, max_length=1000)

    model_config = ConfigDict(populate_by_name=True)


class ApproveSettlementResult(BaseModel):
    shift_id: int
    approval_status: Literal["approved"] = "approved"
    approval_audit: CashSettlementAuditRead


class ReopenSettlementPayload(BaseModel):
    reason: str = Field(..., min_length=3, max_length=1000)


class ReopenSettlementResult(BaseModel):
    shift_id: int
    approval_status: Literal["not_counted"] = "not_counted"
    reopen_audit: CashSettlementAuditRead
