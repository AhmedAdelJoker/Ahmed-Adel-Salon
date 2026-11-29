from sqlalchemy import (
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
)
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class Expense(Base):
    __tablename__ = "expenses"
    # `expense_date` keeps the moment the row was written (server_default
    # UTC now). `business_date` is the calendar day the expense belongs to —
    # the value reports filter on, so a negative-offset timezone can no
    # longer slip a midnight row into the previous day.
    __table_args__ = (
        Index("ix_expenses_created_at", "created_at"),
        Index("ix_expenses_category_created_at", "category", "created_at"),
        Index("ix_expenses_payment_method", "payment_method"),
        Index("ix_expenses_status", "status"),
        Index("ix_expenses_business_date", "business_date"),
    )

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=True)
    amount = Column(Numeric(12, 2), nullable=False)
    category = Column(String(100), nullable=False, index=True)
    description = Column(String(500), nullable=True)
    recipient_name = Column(String(255), nullable=True)
    payment_method = Column(String(50), nullable=True, default="cash")
    expense_date = Column(DateTime(timezone=True), server_default=func.now(), nullable=True, index=True)
    business_date = Column(Date, nullable=True)

    status = Column(String(30), nullable=False, default="pending_audit") # pending_audit, approved, rejected, recorded
    invoice_image_url = Column(String(500), nullable=True)
    reference_type = Column(String(50), nullable=True)  # payroll/invoice/product/null
    reference_id = Column(Integer, nullable=True)
    internal_notes = Column(String(500), nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    # P1-4: link the expense to its cash-drawer shift + the cash_transactions
    # row that actually moved the money, so the day report can say which
    # drawer it left and reconcile against the cashbox ledger.
    shift_id = Column(Integer, ForeignKey("pos_shifts.id"), nullable=True, index=True)
    cash_transaction_id = Column(Integer, ForeignKey("cash_transactions.id"), nullable=True, index=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    created_by_user = relationship("User")

    @property
    def created_by(self):
        return self.created_by_user
