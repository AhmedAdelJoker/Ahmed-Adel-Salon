from datetime import datetime
from decimal import Decimal
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class PayrollBase(BaseModel):
    employee_id: int
    user_id: int | None = None
    employee_name_snapshot: str
    role_snapshot: str | None = None
    period_month: int = Field(..., ge=1, le=12)
    period_year: int = Field(..., ge=2000, le=2100)
    base_salary: Decimal = Field(default=Decimal("0.0"), ge=0)
    commission_amount: Decimal = Field(default=Decimal("0.0"), ge=0)
    bonus_amount: Decimal = Field(default=Decimal("0.0"), ge=0)
    deduction_amount: Decimal = Field(default=Decimal("0.0"), ge=0)
    advance_amount: Decimal = Field(default=Decimal("0.0"), ge=0)
    net_salary: Decimal = Field(default=Decimal("0.0"), ge=0)
    payment_method: str | None = None
    status: str = "draft"
    notes: str | None = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )


class PayrollCreate(PayrollBase):
    pass


class PayrollCalculateRequest(BaseModel):
    month: int = Field(..., ge=1, le=12)
    year: int = Field(..., ge=2000, le=2100)

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollUpdate(BaseModel):
    base_salary: Optional[Decimal] = None
    commission_amount: Optional[Decimal] = None
    bonus_amount: Optional[Decimal] = None
    deduction_amount: Optional[Decimal] = None
    advance_amount: Optional[Decimal] = None
    net_salary: Optional[Decimal] = None
    payment_method: Optional[str] = None
    status: Optional[str] = None
    notes: Optional[str] = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollBulkPayRequest(BaseModel):
    ids: List[int] = Field(..., min_length=1, max_length=200)
    payment_method: Optional[str] = None
    idempotency_key: Optional[str] = Field(None, max_length=128)

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollBulkPayResult(BaseModel):
    paid_count: int
    total_amount: Decimal
    ids: List[int]

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollRead(PayrollBase):
    id: int
    payment_date: Optional[datetime] = None
    expense_id: Optional[int] = None
    created_by_id: Optional[int] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )


class PayrollSummary(BaseModel):
    month: int
    year: int
    total_base_salary: Decimal
    total_commissions: Decimal
    total_bonuses: Decimal
    total_deductions: Decimal
    total_advances: Decimal
    total_net_salary: Decimal
    paid_total: Decimal
    unpaid_total: Decimal
    employees_count: int
    # Added for the redesign: counts let the hero explain the total instead of
    # leaving the owner to infer progress from a single percentage.
    paid_count: int = 0
    unpaid_count: int = 0
    cancelled_count: int = 0
    average_net_salary: Decimal = Decimal("0")

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollArchiveResponse(BaseModel):
    items: List[PayrollRead]
    total: int
    skip: int
    limit: int
    # Aggregates over the WHOLE filtered set (not the current page). The page
    # previously derived these client-side from its 20 rows and presented a
    # page subtotal as the archive total. Cancelled rows are excluded from
    # the money figures: a cancelled payslip never leaves the cashbox.
    filtered_net_total: Decimal = Decimal("0")
    filtered_paid_total: Decimal = Decimal("0")
    filtered_paid_count: int = 0
    filtered_active_count: int = 0
    filtered_average_net: Decimal = Decimal("0")
    # Keyset (cursor) pagination: `next_cursor` is the opaque token for the
    # following window and `has_more` says whether one exists. It is minted
    # in both modes (page 1 has no cursor to send), so a client can start
    # on offset page 1 and continue keyset-wise; offset fields are unchanged
    # for existing callers.
    next_cursor: str | None = None
    has_more: bool = False

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollMonthlySummaryRow(BaseModel):
    """One period of the monthly payroll analytics roll-up.

    Served from the `mv_monthly_payroll_summary` roll-up when it exists
    (materialized on PostgreSQL, a live view elsewhere) and computed live
    otherwise — cancelled records count in `total_records` but never in the
    money figures, matching the summary/insights contract.
    """

    period_year: int
    period_month: int
    total_records: int
    paid_count: int
    paid_total: Decimal
    active_net_total: Decimal
    average_net: Decimal

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollPeriodLockStatus(BaseModel):
    """Compliance lock state of one payroll period."""

    period_year: int
    period_month: int
    locked: bool
    locked_by_id: int | None = None
    locked_at: datetime | None = None
    reason: str | None = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollPeriodLockRequest(BaseModel):
    reason: str | None = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollBulkDeleteRequest(BaseModel):
    ids: List[int] = Field(..., min_length=1, max_length=200)

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollBulkDeleteResult(BaseModel):
    cancelled_count: int
    ids: List[int]

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollSignatureVerifyRequest(BaseModel):
    payroll_id: int
    signature: str

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollAnomalyItem(BaseModel):
    """One smart-alert finding for the period (rule-based, advisory only)."""

    employee_id: int
    employee_name: str | None = None
    kind: str
    severity: str
    current_net: Decimal | None = None
    baseline_net: Decimal | None = None
    change_pct: Decimal | None = None
    detail_amount: Decimal | None = None
    detail_count: int | None = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class PayrollStatusSlice(BaseModel):
    status: str
    count: int
    amount: Decimal

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class PayrollTopEarner(BaseModel):
    employee_id: int
    name: str
    role: Optional[str] = None
    net_salary: Decimal
    status: str

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class PayrollPaymentMethodSlice(BaseModel):
    method: str
    count: int
    amount: Decimal

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class PayrollAdvanceAgingBucket(BaseModel):
    bucket: str
    count: int
    amount: Decimal

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class PayrollComposition(BaseModel):
    base: Decimal
    commissions: Decimal
    bonuses: Decimal
    deductions: Decimal
    advances: Decimal
    gross: Decimal
    net: Decimal

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class PayrollInsights(BaseModel):
    month: int
    year: int
    status_mix: List[PayrollStatusSlice]
    top_earners: List[PayrollTopEarner]
    payment_methods: List[PayrollPaymentMethodSlice]
    advance_aging: List[PayrollAdvanceAgingBucket]
    composition: PayrollComposition
    pending_advances: Decimal
    pending_advances_count: int
    average_net: Decimal
    median_net: Decimal
    headcount: int
    paid_count: int
    unpaid_count: int
    cancelled_count: int

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)
