from sqlalchemy import Column, Date, DateTime, Index, Integer, Numeric
from sqlalchemy.sql import func

from app.db.base_class import Base


class DailyRollup(Base):
    """One row per salon day with ledger aggregates (Phase‑1.5 rollup).

    The operational/financial reports re-aggregate the same invoice and
    expense ranges on every request. For closed days those numbers never
    change, so they are computed once, stored here, and served from the
    row. Today stays live until its row is refreshed (see
    `app/services/daily_rollup.py`); past days are immutable unless a
    caller explicitly recomputes them (invoice edits after close are
    themselves month-locked, so drift is bounded and visible via
    `generated_at`).
    """

    __tablename__ = "daily_rollups"
    __table_args__ = (
        Index("ix_daily_rollups_date", "rollup_date", unique=True),
    )

    id = Column(Integer, primary_key=True, index=True)
    rollup_date = Column(Date, nullable=False, index=True)

    gross_sales = Column(Numeric(12, 2), nullable=False, default=0)  # subtotal
    discounts = Column(Numeric(12, 2), nullable=False, default=0)
    tax_total = Column(Numeric(12, 2), nullable=False, default=0)
    net_sales = Column(Numeric(12, 2), nullable=False, default=0)  # gross - discounts
    total_sales = Column(Numeric(12, 2), nullable=False, default=0)  # ledger total
    cash_sales = Column(Numeric(12, 2), nullable=False, default=0)
    card_sales = Column(Numeric(12, 2), nullable=False, default=0)
    split_sales = Column(Numeric(12, 2), nullable=False, default=0)
    invoice_count = Column(Integer, nullable=False, default=0)
    expenses_total = Column(Numeric(12, 2), nullable=False, default=0)  # approved/recorded
    # Financial-reports definition (approved only, business-day coalesce).
    # Nullable: NULL = row written before the financial integration;
    # readers recompute such days on sight. Legacy column above keeps
    # the daily-summary definition untouched for its existing consumers.
    expenses_approved = Column(Numeric(12, 2), nullable=True)

    generated_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
