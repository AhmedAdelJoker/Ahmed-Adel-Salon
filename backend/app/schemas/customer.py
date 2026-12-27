from datetime import datetime
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


# Shared with the web form (frontend/src/features/customers/utils/customer.ts):
# digits with optional +, spaces, dashes and parentheses. The stored value is
# the customer's own spelling; phone_norm folds it for identity matching.
PHONE_PATTERN = r"^\+?[0-9\s\-()]{5,30}$"


class CustomerBase(BaseModel):
    first_name: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(default="", max_length=100)
    phone: str = Field(..., min_length=5, max_length=30, pattern=PHONE_PATTERN)
    second_phone: Optional[str] = Field(default=None, max_length=30, pattern=PHONE_PATTERN)
    email: Optional[EmailStr] = Field(default=None, max_length=255)
    notes: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("second_phone", "email", "notes", mode="before")
    @classmethod
    def _blank_to_none(cls, value):
        """Treat "" as absent: callers submit empty optional inputs as strings."""
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("phone", "second_phone")
    @classmethod
    def _valid_phone_digits(cls, value):
        """E.164 bound shared with the web form: 5–15 digits.

        The pattern above rejects letters; this keeps a 25-digit string from
        being stored as a phone number that no real number can match.
        """
        if value is None:
            return value
        digits = "".join(ch for ch in value if ch.isdigit())
        if not 5 <= len(digits) <= 15:
            raise ValueError("رقم الهاتف يجب أن يحتوي بين 5 و15 رقمًا")
        return value


class CustomerCreate(CustomerBase):
    pass


class CustomerUpdate(CustomerBase):
    pass


class CustomerRead(BaseModel):
    customer_id: int
    first_name: str
    last_name: str
    phone: str
    second_phone: Optional[str] = None
    email: Optional[str] = None
    notes: Optional[str] = None
    
    # Loyalty Fields
    loyalty_points: Decimal = Decimal("0.0")
    lifetime_spend: Decimal = Decimal("0.0")
    visits_count: int = 0
    current_tier: str = "bronze"
    cancellation_count: int = 0
    
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class UserBrief(BaseModel):
    id: int
    username: str
    full_name: Optional[str] = None
    role: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class CustomerArchiveRead(CustomerRead):
    """Customer read model for archived customers - includes deletion metadata"""
    is_deleted: bool = True
    deleted_at: Optional[datetime] = None
    deleted_by_user_id: Optional[int] = None
    archive_reason: Optional[str] = None
    deleted_by: Optional[UserBrief] = None

    model_config = ConfigDict(from_attributes=True)


class CustomerSearchRead(CustomerRead):
    last_employee_name: Optional[str] = None
    visits_count: int = 0
