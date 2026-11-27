from fastapi.middleware.cors import CORSMiddleware
from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.schemas.expense import ExpenseRead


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
    counted_cash: Decimal = Field(..., ge=0)
    closing_note: Optional[str] = None
    manager_review_note: Optional[str] = None
    denominations_json: Optional[str] = None
    discrepancy_note: Optional[str] = None
    # Manager co-signature, required only for a close over the variance limit
    # by someone without the role to sign it off alone.
    approver_username: Optional[str] = None
    approver_password: Optional[str] = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )


class PosShiftRead(BaseModel):
    id: int
    cashier_user_id: int
    opened_by_user_id: Optional[int] = None
    opening_cash: Decimal
    expected_cash: Decimal
    counted_cash: Optional[Decimal] = None
    cash_difference: Optional[Decimal] = None
    status: str
    
    # Financial Report Fields
    total_sales: Optional[Decimal] = None
    total_expenses: Optional[Decimal] = None
    total_commissions: Optional[Decimal] = None
    net_cash: Optional[Decimal] = None
    
    # Snapshot Fields
    service_sales_snapshot: Optional[Decimal] = None
    product_sales_snapshot: Optional[Decimal] = None
    tax_snapshot: Optional[Decimal] = None
    expenses_snapshot: Optional[Decimal] = None
    commissions_snapshot: Optional[Decimal] = None
    tips_snapshot: Optional[Decimal] = None
    
    discrepancy_note: Optional[str] = None
    denominations_json: Optional[str] = None
    
    opened_at: datetime
    closed_at: Optional[datetime] = None
    closed_by_user_id: Optional[int] = None
    manager_reviewed_by_user_id: Optional[int] = None
    manager_review_note: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True
    )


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


class DailySummaryResponse(BaseModel):
    date: date
    shifts: list[DailySummaryShiftRead]
    expenses: list[ExpenseRead]
    summary: DailySummaryTotals



