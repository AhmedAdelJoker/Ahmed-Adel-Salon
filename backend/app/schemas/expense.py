from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class ExpenseCreator(BaseModel):
    id: int
    username: Optional[str] = None
    full_name: Optional[str] = None
    role: Optional[str] = None
    profile_image_url: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)

class ExpenseBase(BaseModel):
    title: Optional[str] = Field(None, max_length=255)
    amount: Decimal = Field(..., gt=0)
    category: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=500)
    recipient_name: Optional[str] = Field(None, max_length=255)
    payment_method: Optional[str] = Field("cash", max_length=50)
    expense_date: Optional[datetime] = None
    business_date: Optional[date] = None
    invoice_image_url: Optional[str] = Field(None, max_length=500)
    reference_type: Optional[str] = Field(None, max_length=50)
    reference_id: Optional[int] = None
    internal_notes: Optional[str] = Field(None, max_length=500)
    # NOTE: no `status` here on purpose. The lifecycle (pending_audit →
    # approved / rejected) moves only through the /approve and /reject
    # endpoints so an approved expense can never skip the cash-box write or
    # the audit trail. Clients may still *send* a `status` key — Pydantic
    # ignores unknown fields, which keeps older frontends safe.


class ExpenseCreate(ExpenseBase):
    # Phase 0: client-generated key so a retried submit replays the
    # original expense (and its single cash movement) instead of
    # booking a duplicate.
    idempotency_key: Optional[str] = Field(None, max_length=100)


class ExpenseUpdate(ExpenseBase):
    pass


class ExpenseOwnerUpdate(ExpenseUpdate):
    reason: str = Field(min_length=3, max_length=1000)
    # Client-generated key for one direct edit attempt. Stored in the
    # `expense_owner_updated` audit description (never in Expense.idempotency_key,
    # whose unique constraint belongs to create). Optional for legacy callers.
    idempotency_key: Optional[str] = Field(None, max_length=100)


class ExpenseRead(ExpenseBase):
    id: int
    status: str
    # Phase 3: catalog pointer + extracted receipt text.
    category_id: Optional[int] = None
    receipt_text: Optional[str] = None
    created_by_user_id: Optional[int] = None
    created_by_user: Optional[ExpenseCreator] = None
    # alias for frontend convenience
    created_by: Optional[ExpenseCreator] = None
    # P1-4: which shift drawer + which cash_transactions row it produced.
    shift_id: Optional[int] = None
    cash_transaction_id: Optional[int] = None
    created_at: datetime
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True, populate_by_name=True)


class ExpenseSummary(BaseModel):
    total_amount: Decimal
    count: int
    categories: list[dict] = []


class ExpenseArchiveResponse(BaseModel):
    items: list[ExpenseRead]
    total: int
    total_amount: Decimal


# ------------------------------------------------- summary / analytics --- #
# Typed contracts for the four endpoints that used to declare
# `response_model=dict`: the field lists below are exactly what the handlers
# return (verified against the frontend types in types/expenses.ts), so an
# accidental rename now fails loudly instead of silently blanking a chart.


class ExpenseCategorySlice(BaseModel):
    name: str
    label_ar: Optional[str] = None
    value: float


class ExpensePaymentSlice(BaseModel):
    method: str
    amount: float
    count: int


class ExpenseStatusSlice(BaseModel):
    amount: float
    count: int


class ExpenseSummaryResponse(BaseModel):
    total_amount: float
    count: int
    categories: list[ExpenseCategorySlice]
    payment_breakdown: list[ExpensePaymentSlice]
    pending_total: float
    pending_count: int
    today_total: float
    month_total: float
    year_total: float
    top_category: Optional[str] = None
    top_category_ar: Optional[str] = None
    top_amount: float
    status_breakdown: dict[str, ExpenseStatusSlice]


class ExpenseTrendPoint(BaseModel):
    month: str
    total: float
    count: int


class ExpenseTrendResponse(BaseModel):
    months: list[ExpenseTrendPoint]


class ExpenseAnalyticsStats(BaseModel):
    start: str
    end: str
    amount: float
    count: int


class ExpenseAnalyticsCurrentPeriod(ExpenseAnalyticsStats):
    key: str


class ExpenseMonthlyCurrent(ExpenseAnalyticsCurrentPeriod):
    complete: bool
    days: int


class ExpenseAnalyticsComparison(BaseModel):
    start: str
    end: str
    amount: float
    count: int
    key: str
    current_period: ExpenseAnalyticsCurrentPeriod
    change_amount: float
    change_percent: Optional[float] = None
    comparable_days: int


class ExpenseMonthlyAnalyticsResponse(BaseModel):
    month: str
    as_of: str
    days_elapsed: int
    complete: bool
    current: ExpenseMonthlyCurrent
    # mom / qoq / yoy — equal-duration baselines against the current month.
    comparisons: dict[str, ExpenseAnalyticsComparison]


class ExpenseYearMonthRow(BaseModel):
    key: str
    start: str
    end: str
    amount: float
    count: int
    previous_year_amount: Optional[float] = None
    previous_year_count: Optional[int] = None
    change_percent: Optional[float] = None
    future: bool
    complete: bool


class ExpensePeriodView(BaseModel):
    kind: str
    key: str
    start: str
    end: str
    as_of: str
    complete: bool
    days: int
    current: ExpenseAnalyticsCurrentPeriod
    previous: ExpenseAnalyticsComparison
    year_ago: ExpenseAnalyticsComparison
    # Year view only: the twelve month rows beside their previous year.
    months: Optional[list[ExpenseYearMonthRow]] = None


class ExpensePeriodAnalyticsResponse(BaseModel):
    month: str
    as_of: str
    month_view: ExpensePeriodView
    quarter_view: ExpensePeriodView
    year_view: ExpensePeriodView


class ExpenseCategoryRead(BaseModel):
    id: int
    code: str
    label_ar: str
    label_en: Optional[str] = None
    icon: Optional[str] = None
    color: Optional[str] = None
    is_active: bool = True
    sort_order: int = 0

    model_config = ConfigDict(from_attributes=True)


class ExpenseListResponse(BaseModel):
    """Unified list envelope (same shape as the archive response).

    `X-Total-Count`/`X-Page-Size` headers are still emitted for the
    clients that read them; the body now carries the same facts so a
    consumer never needs to peek at headers to paginate.
    """

    items: list[ExpenseRead]
    total: int
    total_amount: float


# ---------------------------------------------------------------- Phase 3

class ExpenseBudgetIn(BaseModel):
    category: str = Field(..., min_length=1, max_length=100)
    monthly_amount: Decimal = Field(..., gt=0)


class ExpenseBudgetRead(BaseModel):
    id: int
    category: str
    monthly_amount: Decimal
    model_config = ConfigDict(from_attributes=True)


class ExpenseBulkDecisionIn(BaseModel):
    ids: list[int] = Field(..., min_length=1, max_length=100)
    action: Literal["approve", "reject"]


class ExpenseRecurringCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    amount: Decimal = Field(..., gt=0)
    category: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=500)
    recipient_name: Optional[str] = Field(None, max_length=255)
    payment_method: str = Field("cash", max_length=50)
    frequency: str = Field(..., pattern="^(weekly|monthly)$")
    day_of_month: Optional[int] = Field(None, ge=1, le=28)
    weekday: Optional[int] = Field(None, ge=0, le=6)
    start_date: date
    end_date: Optional[date] = None


class ExpenseRecurringUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    amount: Optional[Decimal] = Field(None, gt=0)
    category: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=500)
    recipient_name: Optional[str] = Field(None, max_length=255)
    payment_method: Optional[str] = Field(None, max_length=50)
    frequency: Optional[str] = Field(None, pattern="^(weekly|monthly)$")
    day_of_month: Optional[int] = Field(None, ge=1, le=28)
    weekday: Optional[int] = Field(None, ge=0, le=6)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    is_active: Optional[bool] = None


class ExpenseRecurringRead(BaseModel):
    id: int
    title: str
    amount: Decimal
    category: str
    description: Optional[str] = None
    recipient_name: Optional[str] = None
    payment_method: str
    frequency: str
    day_of_month: Optional[int] = None
    weekday: Optional[int] = None
    start_date: date
    end_date: Optional[date] = None
    is_active: bool
    last_generated_date: Optional[date] = None
    next_due_date: Optional[date] = None
    created_by_user_id: Optional[int] = None
    model_config = ConfigDict(from_attributes=True)
