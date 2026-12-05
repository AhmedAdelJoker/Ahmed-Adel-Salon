from sqlalchemy import Column, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class CashSettlementAudit(Base):
    __tablename__ = "cash_settlement_audits"
    __table_args__ = (
        UniqueConstraint("shift_id", "action", name="uq_cash_settlement_audit_shift_action"),
    )

    id = Column(Integer, primary_key=True, index=True)
    shift_id = Column(Integer, ForeignKey("pos_shifts.id"), nullable=False)
    action = Column(String(20), nullable=False)
    expected_closing_cash = Column(Numeric(10, 2), nullable=False)
    actual_closing_cash = Column(Numeric(10, 2), nullable=False)
    variance = Column(Numeric(10, 2), nullable=False)
    note = Column(Text, nullable=True)
    correction_transaction_id = Column(Integer, ForeignKey("cash_transactions.id"), nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    shift = relationship("PosShift")
    correction_transaction = relationship("CashTransaction")
    created_by = relationship("User", foreign_keys=[created_by_user_id])
