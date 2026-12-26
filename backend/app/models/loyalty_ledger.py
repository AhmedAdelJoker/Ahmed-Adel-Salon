from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, Numeric, String
from sqlalchemy.sql import func

from app.db.base_class import Base


class LoyaltyLedgerEntry(Base):
    __tablename__ = "loyalty_ledger_entries"
    __table_args__ = (
        # Time-ordered ledger lookups (migration d9f1d5e6b7c2); the
        # single-column customer/entry_type/created_at indexes already come
        # from `index=True` below.
        Index("ix_loyalty_customer_created", "customer_id", "created_at", "id"),
        Index("ix_loyalty_entry_type_created", "entry_type", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)
    customer_id = Column(Integer, ForeignKey("customers.customer_id"), nullable=False, index=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id"), nullable=True, index=True)
    entry_type = Column(String(20), nullable=False, index=True)  # earn | redeem | expire | adjust
    points = Column(Numeric(10, 2), nullable=False, default=0)
    balance_after = Column(Numeric(10, 2), nullable=True)
    note = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
