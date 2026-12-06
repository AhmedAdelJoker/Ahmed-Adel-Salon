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


class ExpenseRead(ExpenseBase):
    id: int
    status: str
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
