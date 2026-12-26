from sqlalchemy import (
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class InventoryLog(Base):
    """One row per stock movement.

    `source_type` / `source_id` identify *what caused* the movement, and the
    unique constraint on (source_type, source_id, product_id) is what makes a
    deduction idempotent.

    Why this exists
    ---------------
    Stock was previously deducted from three independent places: creating a
    service session, completing that session, and issuing the invoice. A single
    haircut could therefore decrement the same product two or three times, and
    nothing in the schema recorded which invoice or session had already been
    applied. The quantities were simply wrong, with no way to detect it after
    the fact.

    Application-level "have I already done this?" checks are not sufficient
    here: two requests can both pass the check before either writes. The
    constraint is the only place where the guarantee actually holds, so it
    lives in the database and the service layer treats a uniqueness violation
    as "already applied, skip it".

    Nullable by design: manual adjustments made from the inventory screen have
    no source document. SQL treats each NULL as distinct, so those rows are
    never constrained against each other.
    """

    __tablename__ = "inventory_logs"
    __table_args__ = (
        UniqueConstraint(
            "source_type",
            "source_id",
            "product_id",
            name="uq_inventory_logs_source_product",
        ),
        # Declared here for create_all parity with c4d7e9f1a3b5.
        Index("ix_inventory_logs_product_created", "product_id", "created_at"),
        Index("ix_inventory_logs_created_at", "created_at"),
        Index("ix_inventory_logs_type", "type"),
        Index("ix_inventory_logs_product_id", "product_id"),
        Index("ix_inventory_logs_business_date", "business_date", "id"),
        Index("ix_inventory_logs_type_created", "type", "created_at"),
        # The movement vocabulary every writer uses (session_service writes
        # "auto_from_session"); anything else is a caller bug, caught here
        # instead of silently skewing the add/remove counters.
        CheckConstraint(
            "type IN ('add', 'remove', 'adjust', 'auto_from_session')",
            name="ck_inventory_logs_type",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    change_amount = Column(Numeric(10, 2), nullable=False)
    type = Column(String(50), nullable=False)
    note = Column(Text, nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    # Salon calendar day the movement belongs to (mirrors expenses.business_date).
    # Writers set it explicitly; legacy/backfilled rows may be null.
    business_date = Column(Date, nullable=True)

    # "invoice" | "session" | "appointment" — NULL for manual stock edits.
    source_type = Column(String(30), nullable=True, index=True)
    source_id = Column(Integer, nullable=True, index=True)

    product = relationship("Product", back_populates="inventory_logs")
    created_by_user = relationship("User")
