from datetime import datetime
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ProductBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    category: Optional[str] = Field(default=None, max_length=255)
    sku: Optional[str] = Field(default=None, max_length=100)
    company_name: Optional[str] = Field(default=None, max_length=255)
    unit: str = Field(default="g", max_length=50, description="Stock unit: g, ml, piece, etc.")
    cost_price: Decimal = Field(default=Decimal("0"), ge=0)
    sell_price: Optional[Decimal] = Field(default=None, ge=0)
    min_quantity_alert: Decimal = Field(default=Decimal("0"), ge=0)
    weight: Optional[Decimal] = Field(
        default=None,
        ge=0,
        description="Pack capacity/size in the product unit (e.g. grams or ml per pack). Used for stock conversion; not shipment weight.",
    )
    image_url: Optional[str] = None
    is_active: bool = True
    is_archived: bool = False

    @field_validator("sku", mode="before")
    @classmethod
    def _blank_sku_is_none(cls, value):
        """A blank SKU means "no SKU", not the literal "".

        The inventory form always sends the field, empty by default, and the
        unique index treats every "" as the same value -- so the second product
        created without a code collided with the first. NULLs are exempt, and
        that is exactly the semantics an optional code wants.
        """
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value


class ProductCreate(ProductBase):
    pass


class ProductUpdate(ProductBase):
    # Optimistic-locking expectation: the version the client read. When
    # provided and stale, the update is rejected with 409 instead of
    # overwriting a concurrent edit (same contract as appointments).
    version: Optional[int] = Field(default=None, ge=1)


class ProductSummary(BaseModel):
    total: int
    active: int
    archived: int
    low_stock: int
    total_cost: Decimal
    total_value: Decimal
    categories: int


class ProductRead(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    category: Optional[str] = None
    sku: Optional[str] = None
    company_name: Optional[str] = None
    quantity: Decimal
    unit: str
    cost_price: Decimal
    sell_price: Optional[Decimal] = None
    min_quantity_alert: Decimal
    weight: Optional[Decimal] = None
    image_url: Optional[str] = None
    is_active: bool
    is_archived: bool
    created_at: datetime
    updated_at: Optional[datetime] = None
    version: int = 1

    model_config = ConfigDict(from_attributes=True)

    @field_validator(
        "quantity",
        "cost_price",
        "min_quantity_alert",
        "sell_price",
        "weight",
        mode="before",
    )
    @classmethod
    def _decimal_from_driver_value(cls, value):
        """Coerce what the driver returned into Decimal.

        SQLite hands whole-number NUMERIC columns back as ints (and the model's
        Python-side defaults are ints too), which made Pydantic emit
        serializer warnings for every such row. The wire shape stays Decimal.
        """
        if value is None:
            return None
        return Decimal(str(value))
