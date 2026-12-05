from datetime import date, datetime
from decimal import Decimal
from typing import Optional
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
