from datetime import datetime
from decimal import Decimal
from typing import Annotated, Optional, List
from pydantic import BaseModel, ConfigDict, Field, PlainSerializer

from app.schemas.core_business import CashTransactionOut, DashboardCoreSummary  # noqa: F401  (re-exported for endpoint typing)


class CashTransactionBase(BaseModel):
    direction: str
    type: str
    amount: Decimal
    payment_method: str = "cash"
    reference_no: Optional[str] = None
    notes: Optional[str] = None
    transaction_date: Optional[datetime] = None


class CashTransactionCreate(CashTransactionBase):
    pass


class CashboxMonthApproveRequest(BaseModel):
    """A human note stored with the frozen monthly statement."""

    notes: Optional[str] = Field(default=None, max_length=500)


class CashTransactionRead(CashTransactionBase):
    id: int
    transaction_no: Optional[str] = None
    is_voided: bool
    created_at: datetime
    created_by_user_id: Optional[int] = None

    model_config = ConfigDict(from_attributes=True)


class CashboxSummary(BaseModel):
    total_in: Decimal
    total_out: Decimal
    cash_balance: Decimal
    today_sales: Decimal
    today_expenses: Decimal
    today_net: Decimal




# Money serializes as a JSON number (float), matching what the bare-dict
# endpoints emitted via jsonable_encoder. Pydantic otherwise renders
# Decimal as a string ("5000.00"), which silently breaks client arithmetic
# that expects numbers (daily-net reduces, percentage shares). Values are
# already quantized to 2dp on the write path, so the float is exact enough
# for display and identical to the previous wire shape.
Money = Annotated[
    Decimal,
    PlainSerializer(lambda v: float(v), return_type=float, when_used="json"),
]

# --- Phase 2: response contracts -------------------------------------------
# The cashbox endpoints used to return bare dicts, so the OpenAPI schema
# (and the frontend's hand-rolled casts) had nothing to check against.
# These models are the wire contract; Decimal stays Decimal end-to-end.


class CashboxBalanceOut(BaseModel):
    balance: Money
    cash_balance: Money
    non_cash_balance: Money
    filtered_balance: Money


class CashboxTrendPointOut(BaseModel):
    date: str
    label: str
    in_: Money = Field(alias="in")
    out: Money
    net: Money
    cash_in: Money
    non_cash_in: Money

    model_config = ConfigDict(populate_by_name=True)


class CashboxTypeTotalOut(BaseModel):
    type: str
    value: Money


class CashboxMethodTotalOut(BaseModel):
    method: str
    value: Money


class CashboxDrawerOut(BaseModel):
    balance: Money
    open_shifts: int
    # Phase 3: expected cash in the drawer (shift_window_totals) while a
    # shift is open; balance carries the same figure for existing clients.
    expected_cash: Optional[Money] = None
    opening_cash: Optional[Money] = None


class CashboxStatsOut(BaseModel):
    summary: DashboardCoreSummary
    trend: List[CashboxTrendPointOut]
    breakdown: List[CashboxTypeTotalOut]
    breakdown_in: List[CashboxTypeTotalOut]
    breakdown_out: List[CashboxTypeTotalOut]
    by_method: List[CashboxMethodTotalOut]
    drawer: CashboxDrawerOut


class CashboxInsightPointOut(BaseModel):
    day: str
    net: Money
    moves_in: int
    moves_out: int


class CashboxLargestOutflowOut(BaseModel):
    id: int
    amount: Money
    type: str
    notes: Optional[str] = None
    created_at: Optional[datetime] = None


class CashboxTopExpenseOut(BaseModel):
    type: str
    value: Money


class CashboxAnomalyOut(BaseModel):
    """A possible mistake/fraud pattern — a flag for human review, never a block."""

    kind: str
    severity: str
    amount: Optional[Money] = None
    count: Optional[int] = None
    actor_user_id: Optional[int] = None
    actor_name: Optional[str] = None
    day: Optional[str] = None
    occurred_at: Optional[datetime] = None
    window_seconds: Optional[int] = None
    transaction_ids: List[int] = Field(default_factory=list)
    transaction_nos: List[str] = Field(default_factory=list)


class CashboxInsightsOut(BaseModel):
    days: int
    total_in: Money
    total_out: Money
    net: Money
    moves_in: int
    moves_out: int
    active_days: int
    avg_daily_net: Money
    best_day: Optional[CashboxInsightPointOut] = None
    worst_day: Optional[CashboxInsightPointOut] = None
    largest_outflow: Optional[CashboxLargestOutflowOut] = None
    top_expense_types: List[CashboxTopExpenseOut]
    series: List[CashboxInsightPointOut]
    anomalies: List[CashboxAnomalyOut] = Field(default_factory=list)


class CashboxOverviewOut(CashboxStatsOut):
    insights: CashboxInsightsOut


class CashboxMonthRefOut(BaseModel):
    year: int
    month: int


class CashboxMonthSummaryOut(BaseModel):
    year: int
    month: int
    total_in: Money
    total_out: Money
    net: Money
    transaction_count: int
    approved: bool
    approved_at: Optional[datetime] = None


class CashboxMonthsOut(BaseModel):
    months: List[CashboxMonthSummaryOut]
    count: int
    first: Optional[CashboxMonthRefOut] = None
    last: Optional[CashboxMonthRefOut] = None
    current_year: int
    first_data_date: Optional[str] = None
    available_years: List[int]


class CashboxMonthDayOut(BaseModel):
    date: str
    day: int
    in_: Money = Field(alias="in")
    out: Money
    net: Money
    count: int

    model_config = ConfigDict(populate_by_name=True)


class CashboxMonthTypeRowOut(BaseModel):
    type: str
    value: Money
    count: int


class CashboxMonthMethodRowOut(BaseModel):
    method: str
    value: Money
    count: int


class CashboxMonthSnapshotOut(BaseModel):
    days: List[CashboxMonthDayOut]
    breakdown_in: List[CashboxMonthTypeRowOut]
    breakdown_out: List[CashboxMonthTypeRowOut]
    by_method_in: List[CashboxMonthMethodRowOut]
    by_method_out: List[CashboxMonthMethodRowOut]


class CashboxMonthClosureOut(BaseModel):
    id: int
    year: int
    month: int
    opening_balance: Money
    total_in: Money
    total_out: Money
    closing_balance: Money
    cash_in: Money
    cash_out: Money
    non_cash_in: Money
    non_cash_out: Money
    transaction_count: int
    notes: Optional[str] = None
    approved_at: Optional[datetime] = None
    approved_by_user_id: Optional[int] = None
    approved_by_name: Optional[str] = None
    snapshot: Optional[CashboxMonthSnapshotOut] = None


class CashboxMonthVarianceOut(BaseModel):
    total_in: Money
    total_out: Money
    net: Money
    closing_balance: Money


class CashboxMonthReportOut(BaseModel):
    year: int
    month: int
    start_date: str
    end_date: str
    is_current_month: bool
    is_future_month: bool
    can_approve: bool
    approved: bool
    opening_balance: Money
    total_in: Money
    total_out: Money
    net: Money
    closing_balance: Money
    cash_in: Money
    cash_out: Money
    cash_balance: Money
    non_cash_in: Money
    non_cash_out: Money
    non_cash_balance: Money
    transaction_count: int
    days: List[CashboxMonthDayOut]
    breakdown_in: List[CashboxMonthTypeRowOut]
    breakdown_out: List[CashboxMonthTypeRowOut]
    by_method_in: List[CashboxMonthMethodRowOut]
    by_method_out: List[CashboxMonthMethodRowOut]
    closure: Optional[CashboxMonthClosureOut] = None
    variance: Optional[CashboxMonthVarianceOut] = None
    has_variance: bool


class CashTransactionListOut(BaseModel):
    """Envelope for GET /cashbox/transactions.

    Replaces the bare list + X-Total-Count headers: pagination metadata
    belongs in the body where clients (and generated types) can see it.
    The headers are still sent for one release of compat.
    """

    items: List[CashTransactionOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class CashboxAccountReconOut(BaseModel):
    payment_method: str
    cached_balance: Optional[Money] = None
    ledger_balance: Money
    delta: Optional[Money] = None
    ok: bool


class CashboxReconciliationOut(BaseModel):
    checked_at: datetime
    all_ok: bool
    accounts: List[CashboxAccountReconOut]
    drifted_accounts: int
    aggregates_ok: bool
    aggregates_movements: int
    ledger_movements: int


class CashboxRebuildOut(BaseModel):
    movements: int
    aggregate_rows: int
    reconciliation: CashboxReconciliationOut
