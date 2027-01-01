from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.sql import func

from app.db.base_class import Base


class PayrollPeriodLock(Base):
    """One row per closed payroll period (compliance lock).

    A locked period is a closed book: no recalculation, payment, edit,
    audit, cancel or advance dated inside it may change a figure after the
    owner has sealed the month. The lock row is the evidence — who sealed
    it and when — and removing it (unlock, owner/admin only) is itself an
    audited event.
    """

    __tablename__ = "payroll_period_locks"

    id = Column(Integer, primary_key=True, index=True)
    period_year = Column(Integer, nullable=False)
    period_month = Column(Integer, nullable=False)
    locked_by_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    locked_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    reason = Column(String(500), nullable=True)

    __table_args__ = (
        UniqueConstraint("period_year", "period_month", name="uq_payroll_period_locks_period"),
        CheckConstraint("period_month BETWEEN 1 AND 12", name="ck_payroll_period_locks_month"),
        Index("ix_payroll_period_locks_period", "period_year", "period_month"),
    )
