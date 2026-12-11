from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator


class OfferServiceRead(BaseModel):
    id: int
    name: str
    price: Decimal


class OfferProductRead(BaseModel):
    id: int
    product_id: int
    quantity: Decimal
    product_name: str
    product_price: Decimal


class OfferProductInput(BaseModel):
    product_id: int = Field(..., gt=0)
    quantity: Decimal = Field(default=Decimal("1"), gt=0)


class OfferBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    name_ar: Optional[str] = Field(default=None, max_length=255)
    name_en: Optional[str] = Field(default=None, max_length=255)
    description: Optional[str] = None
    description_ar: Optional[str] = None
    description_en: Optional[str] = None
    image_url: Optional[str] = Field(default=None, max_length=500)
    original_price: Optional[Decimal] = Field(default=None, ge=0)
    offer_price: Decimal = Field(..., ge=0)
    discount_percentage: Optional[Decimal] = Field(default=None, ge=0)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    is_public: bool = True
    is_active: bool = True
    service_ids: list[int] = []
    products: list[OfferProductInput] = []

    @model_validator(mode="after")
    def validate_offer_window_and_explicit_price(self):
        if (
            self.start_date is not None
            and self.end_date is not None
            and self.end_date < self.start_date
        ):
            raise ValueError("end_date must be on or after start_date")
        if (
            self.original_price is not None
            and self.original_price > 0
            and self.offer_price > self.original_price
        ):
            raise ValueError("offer_price cannot exceed original_price")
        return self


class OfferCreate(OfferBase):
    pass


class OfferUpdate(OfferBase):
    # Optimistic-locking expectation (see ProductUpdate.version).
    version: Optional[int] = Field(default=None, ge=1)


class OfferRead(BaseModel):
    id: int
    name: str
    name_ar: Optional[str] = None
    name_en: Optional[str] = None
    description: Optional[str] = None
    description_ar: Optional[str] = None
    description_en: Optional[str] = None
    image_url: Optional[str] = None
    original_price: Optional[Decimal] = None
    offer_price: Decimal
    discount_percentage: Optional[Decimal] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    is_public: bool
    is_active: bool
    is_archived: bool = False
    created_at: datetime
    updated_at: Optional[datetime] = None
    version: int = 1
    services: list[OfferServiceRead] = []
    offer_products: list[OfferProductRead] = []

    model_config = ConfigDict(from_attributes=True)
