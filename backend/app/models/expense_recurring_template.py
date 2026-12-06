from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class ExpenseRecurringTemplate(Base):
    """A repeating expense (rent, subscriptions) generated on schedule.

    Generation lives in `app.services.expense_recurring`: the daily
    scheduler (and the manual "generate now" action) materialises each
    due occurrence as a normal Expense — through the same approval
    rules and Maker-Checker threshold as a hand-entered one — linked
    back via expenses.reference_type='recurring' + reference_id.
    `last_generated_date` + that link make generation idempotent: a
    re-run for an already-generated due date creates nothing.
    """

    __tablename__ = "expense_recurring_templates"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_recurring_amount_positive"),
        CheckConstraint(
            "frequency IN ('weekly', 'monthly')", name="ck_recurring_frequency"
        ),
        CheckConstraint(
            "day_of_month IS NULL OR day_of_month BETWEEN 1 AND 28",
            name="ck_recurring_day_of_month",
        ),
        CheckConstraint(
            "weekday IS NULL OR weekday BETWEEN 0 AND 6",
            name="ck_recurring_weekday",
        ),
        CheckConstraint(
            "lower(payment_method) IN ('cash', 'card', 'wallet', 'bank_transfer')",
            name="ck_recurring_payment_method",
        ),
        CheckConstraint(
            "end_date IS NULL OR end_date >= start_date",
            name="ck_recurring_date_range",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    amount = Column(Numeric(12, 2), nullable=False)
    category = Column(String(100), nullable=False, index=True)
    description = Column(String(500), nullable=True)
    recipient_name = Column(String(255), nullable=True)
    payment_method = Column(String(50), nullable=False, default="cash")
    frequency = Column(String(10), nullable=False)  # weekly | monthly
    day_of_month = Column(Integer, nullable=True)  # monthly: 1..28
    weekday = Column(Integer, nullable=True)  # weekly: Mon=0 .. Sun=6
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=True)
    is_active = Column(Boolean, nullable=False, default=True, index=True)
    last_generated_date = Column(Date, nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    created_by_user = relationship("User", foreign_keys=[created_by_user_id])
