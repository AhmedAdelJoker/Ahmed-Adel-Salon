from fastapi.middleware.cors import CORSMiddleware
from datetime import datetime
from decimal import Decimal
from typing import Literal, Optional
from pydantic import BaseModel, Field


class ShopSettingsBase(BaseModel):
    shop_name: Optional[str] = Field(default=None, max_length=255)
    legal_name: Optional[str] = Field(default=None, max_length=255)
    phone: Optional[str] = Field(default=None, max_length=30)
    whatsapp: Optional[str] = Field(default=None, max_length=30)
    email: Optional[str] = Field(default=None, max_length=255)
    address: Optional[str] = Field(default=None, max_length=500)
    tax_number: Optional[str] = Field(default=None, max_length=100)
    commercial_register: Optional[str] = Field(default=None, max_length=100)
    logo_url: Optional[str] = Field(default=None, max_length=500)
    invoice_footer: Optional[str] = Field(default=None, max_length=2000)
    currency_code: Optional[str] = Field(default=None, min_length=3, max_length=10)
    currency_symbol: Optional[str] = Field(default=None, max_length=10)
    default_language: Optional[Literal["ar", "en"]] = None
    default_direction: Optional[Literal["rtl", "ltr"]] = None
    receipt_width: Optional[str] = Field(default=None, max_length=20)
    tax_enabled: Optional[int] = Field(default=None, ge=0, le=1)
    tax_rate: Optional[float] = Field(default=None, ge=0, le=100)
    discount_enabled: Optional[int] = Field(default=None, ge=0, le=1)
    allow_negative_cash: Optional[int] = Field(default=None, ge=0, le=1)
    max_upload_size_mb: Optional[int] = Field(default=None, ge=1, le=100)


class ShopSettingsOut(ShopSettingsBase):
    id: int
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class UserBrief(BaseModel):
    id: int
    username: Optional[str] = None
    full_name: Optional[str] = None
    role: Optional[str] = None
    profile_image_url: Optional[str] = None

    model_config = {"from_attributes": True}


class CashTransactionCreate(BaseModel):
    direction: str
    amount: Decimal
    payment_method: Optional[str] = "cash"
    notes: Optional[str] = None
    reference_no: Optional[str] = None
    recipient_name: Optional[str] = None
    # Phase 0: client-generated key so a retried submit replays the
    # original movement instead of booking a duplicate.
    idempotency_key: Optional[str] = Field(default=None, max_length=100)


class CashTransactionOut(BaseModel):
    id: int
    transaction_no: Optional[str] = None
    type: str
    direction: str
    amount: Decimal
    balance_after: Optional[Decimal] = None
    payment_method: Optional[str] = None
    reference_type: Optional[str] = None
    reference_id: Optional[int] = None
    reference_no: Optional[str] = None
    notes: Optional[str] = None
    is_voided: int
    transaction_date: Optional[datetime] = None
    created_at: Optional[datetime] = None
    # المنشئ — عالمي متوسط: الاسم والدور
    user_id: Optional[int] = None
    created_by_user_id: Optional[int] = None
    shift_id: Optional[int] = None
    created_by_user: Optional[UserBrief] = None
    user: Optional[UserBrief] = None
    # تفاصيل أكثر عند الإنشاء (المستفيد/المرجع)
    recipient_name: Optional[str] = None
    # تفاصيل الإلغاء — كانت مخزنة ولا تصل للواجهة، فبدا الملغي بلا سبب
    void_reason: Optional[str] = None
    voided_at: Optional[datetime] = None
    voided_by: Optional[int] = None
    voided_by_user: Optional[UserBrief] = None

    model_config = {"from_attributes": True}


class AuditLogOut(BaseModel):
    id: int
    user_id: Optional[int] = None
    user_name: Optional[str] = None
    action: str
    entity_name: str
    entity_id: Optional[str] = None
    old_values: Optional[str] = None
    new_values: Optional[str] = None
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    device_name: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class DashboardCoreSummary(BaseModel):
    total_in: Decimal
    total_out: Decimal
    cash_balance: Decimal
    today_sales: Decimal
    today_expenses: Decimal
    today_net: Decimal
    # --- خزنة الكاش vs غير الكاش (تفصيل احترافي) ---
    cash_in: Decimal = Decimal("0")
    cash_out: Decimal = Decimal("0")
    cash_balance_detail: Decimal = Decimal("0")
    non_cash_in: Decimal = Decimal("0")
    non_cash_out: Decimal = Decimal("0")
    non_cash_balance: Decimal = Decimal("0")
    cash_today_sales: Decimal = Decimal("0")
    cash_today_expenses: Decimal = Decimal("0")
    cash_today_net: Decimal = Decimal("0")
    non_cash_today_sales: Decimal = Decimal("0")
    non_cash_today_expenses: Decimal = Decimal("0")
    non_cash_today_net: Decimal = Decimal("0")
    # رصيد ورديات الكاشير المفتوحة (drawer)
    drawer_balance: Decimal = Decimal("0")
    drawer_open_shifts: int = 0
    by_payment_method: dict = {}
    # المدة (يوم/أسبوع/شهر/سنة/مخصص) — حساب شخصي + تقرير حركة
    period_label: str = "الكل"
    period_start: Optional[str] = None
    period_end: Optional[str] = None
    period_in: Decimal = Decimal("0")
    period_out: Decimal = Decimal("0")
    period_net: Decimal = Decimal("0")
    period_cash_in: Decimal = Decimal("0")
    period_cash_out: Decimal = Decimal("0")
    period_cash_net: Decimal = Decimal("0")
    period_non_cash_in: Decimal = Decimal("0")
    period_non_cash_out: Decimal = Decimal("0")
    period_non_cash_net: Decimal = Decimal("0")




