from decimal import Decimal

from sqlalchemy import Column, Date, Integer, Numeric, PrimaryKeyConstraint, String

from app.db.base_class import Base


class CashboxDailyAggregate(Base):
    """Materialized daily cashbox totals (Phase 3, item 5).

    One row per (salon-local day, direction, payment method, type),
    maintained incrementally by every movement writer (the create_cash_
    transaction choke point, the settlement-correction insert, and the
    two void flips) and rebuildable wholesale from the ledger. Reads
    (month list) may use it only when its movement count matches the
    ledger exactly; the reconciliation endpoint verifies both the
    aggregates and the cached vault balances against the ledger, so a
    missed writer surfaces as drift instead of silently wrong months.
    """

    __tablename__ = "cashbox_daily_aggregates"
    __table_args__ = (
        PrimaryKeyConstraint(
            "salon_day", "direction", "payment_method", "type", name="pk_cashbox_daily_aggregates"
        ),
    )

    salon_day = Column(Date, nullable=False)
    direction = Column(String(10), nullable=False)
    payment_method = Column(String(50), nullable=False, default="cash")
    type = Column(String(50), nullable=False)
    total_amount = Column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    movement_count = Column(Integer, nullable=False, default=0)


__all__ = ["CashboxDailyAggregate"]
