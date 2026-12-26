from fastapi.middleware.cors import CORSMiddleware
from datetime import date, datetime
from decimal import Decimal
import json
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

from app.schemas.expense import ExpenseRead


def _normalize_denominations(value: Optional[str]) -> Optional[str]:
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


class PosShiftOpen(BaseModel):
    opening_cash: Decimal = Field(default=Decimal("0.00"), ge=0)
    opening_note: Optional[str] = None
    # Opening outside official hours: a supervisor may override, with a reason.
    override_hours: bool = False
    override_reason: Optional[str] = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )


class PosShiftClose(BaseModel):
    counted_cash: Decimal = Field(
        ...,
        ge=0,
        max_digits=10,
        decimal_places=2,
        allow_inf_nan=False,
    )
    closing_note: Optional[str] = Field(default=None, max_length=1000)
    manager_review_note: Optional[str] = Field(default=None, max_length=1000)
    denominations_json: Optional[str] = Field(default=None, max_length=4000)
    discrepancy_note: Optional[str] = Field(default=None, max_length=1000)
    # Manager approval token (purpose "shift_close"), required only for a
    # close over the variance limit by someone without the role to sign it
    # off alone. Minted by POST /auth/manager-approval.
    approval_token: Optional[str] = Field(default=None, max_length=2048)

    @field_validator("denominations_json")
    @classmethod
    def validate_denominations(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_denominations(value)

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )


class PosShiftUserRead(BaseModel):
    """Safe projection of the operator attached to a shift.

    Deliberately narrow: the shift endpoints used to return the raw
    ``User`` row (via ``joinedload(PosShift.user)``), and FastAPI's
    jsonable_encoder serialised every column on it -- including
    ``hashed_password``. A response model is the only thing that keeps a
    future column from leaking the same way.
    """

    id: int
    username: str
    full_name: Optional[str] = None
    role: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class PosShiftRead(BaseModel):
    """The PosShift row as the till is allowed to see it.

    Mirrors the model's real columns (the previous schema listed fields
    that do not exist on PosShift -- ``cashier_user_id``, ``expected_cash``,
    ``counted_cash``, ``created_at`` -- and was never used).
    """

    id: int
    user_id: int
    status: str

    opened_at: datetime
    closed_at: Optional[datetime] = None

    opening_cash: Decimal = Decimal("0.00")
    actual_closing_cash: Optional[Decimal] = None
    expected_closing_cash: Optional[Decimal] = None

    total_sales: Decimal = Decimal("0.00")
    invoice_count: int = 0
    discount_total: Decimal = Decimal("0.00")

    opening_note: Optional[str] = None
    closing_note: Optional[str] = None
    close_reason: Optional[str] = None
    denominations_json: Optional[str] = None
    discrepancy_note: Optional[str] = None

    opened_by_user_id: Optional[int] = None
    closed_by_user_id: Optional[int] = None
    manager_reviewed_by_user_id: Optional[int] = None
    manager_review_note: Optional[str] = None

    user: Optional[PosShiftUserRead] = None

    model_config = ConfigDict(from_attributes=True)


class DailySummaryUserRead(BaseModel):
    full_name: Optional[str] = None
    username: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class DailySummaryShiftRead(BaseModel):
    """Shift row for the daily summary timeline (typed subset + live sales)."""

    id: int
    status: str
    opened_at: datetime
    closed_at: Optional[datetime] = None
    total_sales: Decimal = Decimal("0")
    invoice_count: int = 0
    opening_cash: Optional[Decimal] = None
    expected_closing_cash: Optional[Decimal] = None
    actual_closing_cash: Optional[Decimal] = None
    cash_difference: Optional[Decimal] = None
    discount_total: Decimal = Decimal("0")
    spans_midnight: bool = False
    user: Optional[DailySummaryUserRead] = None

    model_config = ConfigDict(from_attributes=True)


class DailySummaryTotals(BaseModel):
    # Canonical revenue: sum of non-draft, non-void invoices for the day.
    # Every revenue figure on screen traces back to this one number so no two
    # tiles can disagree on "how much today made".
    ledger_total_sales: Decimal
    total_sales: Decimal = Decimal("0")          # legacy alias = ledger_total_sales
    invoice_count: int
    gross_sales: Decimal = Decimal("0")          # sum(subtotal_amount)
    discount_total: Decimal = Decimal("0")       # sum(discount_amount)
    tax_total: Decimal = Decimal("0")            # sum(tax_amount)
    net_sales: Decimal = Decimal("0")            # gross - discount
    cash_sales: Decimal = Decimal("0")
    card_sales: Decimal = Decimal("0")
    split_sales: Decimal = Decimal("0")
    total_expenses: Decimal                      # approved/recorded only
    cash_expenses: Decimal = Decimal("0")
    non_cash_expenses: Decimal = Decimal("0")
    pending_expenses_total: Decimal = Decimal("0")
    pending_expenses_count: int = 0
    refunds_total: Decimal = Decimal("0")        # approved void/adjustment + discount approvals
    discount_approvals_total: Decimal = Decimal("0")  # approved discount-approvals on the day
    # Share of the ledger that landed on a shift row vs. outside any shift —
    # displayed as its own line, never hidden (P0-1).
    attributed_sales: Decimal = Decimal("0")
    unattributed_sales: Decimal = Decimal("0")
    shift_count: int
    open_shift_count: int
    timezone: str
    currency: str
    generated_at: datetime
    day_state: Literal["open", "closed", "future"]
    # P1-4: reconciliation against the cashbox ledger (cash_transactions),
    # not re-derived from invoices + expenses. Non-voided rows on the day.
    cash_in_total: Decimal = Decimal("0")
    cash_out_total: Decimal = Decimal("0")
    net_cash_flow: Decimal = Decimal("0")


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


class SettleShiftPayload(BaseModel):
    counted_cash: Decimal = Field(
        ...,
        ge=0,
        max_digits=10,
        decimal_places=2,
        allow_inf_nan=False,
    )
    settlement_note: Optional[str] = Field(default=None, max_length=1000)
    variance_reason: Optional[str] = Field(default=None, max_length=40)
    denominations_json: Optional[str] = Field(default=None, max_length=4000)
    discrepancy_note: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("denominations_json")
    @classmethod
    def validate_denominations(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_denominations(value)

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
    reason: str = Field(..., min_length=1, max_length=1000)

    model_config = ConfigDict(populate_by_name=True)


class ReopenSettlementResult(BaseModel):
    shift_id: int
    approval_status: Literal["not_counted"] = "not_counted"
    reopen_audit: CashSettlementAuditRead


class DailySummaryResponse(BaseModel):
    date: date
    shifts: list[DailySummaryShiftRead]
    expenses: list[ExpenseRead]
    summary: DailySummaryTotals



