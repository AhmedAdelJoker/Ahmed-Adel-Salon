from sqlalchemy import (
    JSON,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class CashboxMonthClosure(Base):
    """An approved, immutable monthly statement for the cashbox.

    This is deliberately separate from ``month_closures``: that row locks the
    invoice/attendance/expense archive for a month and reopening it has
    side-effects on those modules. Approving the vault is an accounting act:
    the month's opening balance, inflows, outflows, closing balance and their
    breakdowns are frozen as a reference, while the live ledger stays usable
    (a payout can still be voided after the fact — the report then shows the
    live numbers next to the approved ones and the variance between them).

    There is no status column: a row exists only once a human approved it.
    """

    __tablename__ = "cashbox_month_closures"
    __table_args__ = (
        UniqueConstraint(
            "year", "month", name="uq_cashbox_month_closures_year_month"
        ),
        CheckConstraint("month BETWEEN 1 AND 12", name="ck_cashbox_month_closures_month"),
        CheckConstraint(
            "year BETWEEN 2000 AND 2100", name="ck_cashbox_month_closures_year"
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    year = Column(Integer, nullable=False, index=True)
    month = Column(Integer, nullable=False, index=True)

    opening_balance = Column(Numeric(14, 2), nullable=False, default=0)
    total_in = Column(Numeric(14, 2), nullable=False, default=0)
    total_out = Column(Numeric(14, 2), nullable=False, default=0)
    closing_balance = Column(Numeric(14, 2), nullable=False, default=0)

    cash_in = Column(Numeric(14, 2), nullable=False, default=0)
    cash_out = Column(Numeric(14, 2), nullable=False, default=0)
    non_cash_in = Column(Numeric(14, 2), nullable=False, default=0)
    non_cash_out = Column(Numeric(14, 2), nullable=False, default=0)

    transaction_count = Column(Integer, nullable=False, default=0)
    notes = Column(String(500), nullable=True)

    # The detail behind the totals: daily flow, type and payment-method
    # breakdowns at approval time. Keeping it in the row means a printed
    # statement can be recreated years later even if the live rows changed.
    snapshot = Column(JSON, nullable=True)

    approved_at = Column(DateTime(timezone=True), nullable=False)
    approved_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    approved_by_user = relationship("User", foreign_keys=[approved_by_user_id])
