from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class ExpenseBudget(Base):
    """Monthly spending budget per expense category (Phase 3).

    One row per category (the raw category string the expenses carry).
    Actuals are always computed from approved expenses — the budget row
    only stores the limit, so the budget-vs-actual view can never drift
    from the ledger it sits beside.
    """

    __tablename__ = "expense_budgets"
    __table_args__ = (
        CheckConstraint("monthly_amount > 0", name="ck_expense_budgets_amount_positive"),
    )

    id = Column(Integer, primary_key=True, index=True)
    category = Column(String(100), nullable=False, unique=True, index=True)
    monthly_amount = Column(Numeric(12, 2), nullable=False)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    updated_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    created_by_user = relationship("User", foreign_keys=[created_by_user_id])
    updated_by_user = relationship("User", foreign_keys=[updated_by_user_id])
