from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    text,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class CashSettlementAudit(Base):
    """Append-only drawer settlement events: settled / approved / reopened.

    The current cycle (latest settle, its approval, any reopen) is derived
    by ordering events; reopening a settlement appends a `reopened` event
    and voids the booked correction instead of rewriting history.
    """

    __tablename__ = "cash_settlement_audits"
    __table_args__ = (
        CheckConstraint(
            "action IN ('settled', 'approved', 'reopened')",
            name="ck_cash_settlement_audits_action",
        ),
        # Half-cent tolerance: NUMERIC columns are REAL on SQLite, where
        # 500.0 - 499.99 is not exactly 0.01 in binary floating point.
        CheckConstraint(
            "ABS(expected_closing_cash - actual_closing_cash - variance) < 0.005",
            name="ck_cash_settlement_audits_variance_consistent",
        ),
        Index(
            "ix_cash_settlement_audits_shift_created",
            "shift_id",
            "created_at",
            "id",
        ),
        # One correction movement belongs to at most one settlement event.
        Index(
            "ix_cash_settlement_audits_correction_unique",
            "correction_transaction_id",
            unique=True,
            sqlite_where=text("correction_transaction_id IS NOT NULL"),
            postgresql_where=text("correction_transaction_id IS NOT NULL"),
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    shift_id = Column(Integer, ForeignKey("pos_shifts.id"), nullable=False)
    action = Column(String(20), nullable=False)
    expected_closing_cash = Column(Numeric(10, 2), nullable=False)
    actual_closing_cash = Column(Numeric(10, 2), nullable=False)
    variance = Column(Numeric(10, 2), nullable=False)
    variance_reason = Column(String(40), nullable=True)
    note = Column(Text, nullable=True)
    correction_transaction_id = Column(Integer, ForeignKey("cash_transactions.id"), nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    shift = relationship("PosShift")
    correction_transaction = relationship("CashTransaction")
    created_by = relationship("User", foreign_keys=[created_by_user_id])
