from sqlalchemy import Column, Integer, String, Numeric, Boolean, DateTime, Text, CheckConstraint, Index
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (
        # Declared here for create_all parity with c4d7e9f1a3b5; sku is now
        # also unique (imports already skipped duplicate SKUs — direct
        # creates simply never checked).
        Index("ix_products_sku", "sku", unique=True),
        Index("ix_products_category", "category"),
        Index("ix_products_archived", "is_archived"),
        CheckConstraint("cost_price >= 0", name="ck_products_cost_nonnegative"),
        CheckConstraint(
            "sell_price IS NULL OR sell_price >= 0", name="ck_products_sell_nonnegative"
        ),
        CheckConstraint(
            "weight IS NULL OR weight >= 0", name="ck_products_weight_nonnegative"
        ),
        CheckConstraint(
            "min_quantity_alert >= 0", name="ck_products_min_alert_nonnegative"
        ),
        CheckConstraint("quantity >= 0", name="ck_products_quantity_nonnegative"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    category = Column(String(255), nullable=True)
    sku = Column(String(100), nullable=True)
    company_name = Column(String(255), nullable=True)
    quantity = Column(Numeric(10, 2), nullable=False, default=0)
    unit = Column(String(50), nullable=False, default="g")
    cost_price = Column(Numeric(10, 2), nullable=False, default=0)
    sell_price = Column(Numeric(10, 2), nullable=True)
    min_quantity_alert = Column(Numeric(10, 2), nullable=False, default=0)
    weight = Column(Numeric(10, 2), nullable=True)
    image_url = Column(String(500), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    is_archived = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=True
    )
    # Incremented by the mutation paths; reserved for optimistic locking and
    # audit/bulk diagnostics (row locks already serialize stock writers).
    version = Column(Integer, nullable=False, default=1, server_default="1")

    inventory_logs = relationship("InventoryLog", back_populates="product", cascade="all, delete-orphan")
    service_products = relationship("ServiceProduct", back_populates="product", cascade="all, delete-orphan")
