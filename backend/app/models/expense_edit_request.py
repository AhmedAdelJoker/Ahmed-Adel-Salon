"""Two-stage expense edit requests: manager review, then owner approval."""

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class ExpenseEditRequest(Base):
    __tablename__ = "expense_edit_requests"
    __table_args__ = (
        # The approvals inbox reads one status at a time, oldest first.
        Index("ix_expense_edit_requests_status_created", "status", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)
    expense_id = Column(
        Integer, ForeignKey("expenses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    requested_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    requested_by_role_snapshot = Column(String(30), nullable=True)
    manager_reviewed_by_user_id = Column(
        Integer,
        ForeignKey(
            "users.id",
            name="fk_expense_edit_requests_manager_reviewer_users",
        ),
        nullable=True,
    )
    manager_reviewed_at = Column(DateTime(timezone=True), nullable=True)
    manager_decision_note = Column(Text, nullable=True)
    approved_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    reason = Column(Text, nullable=False)
    notes = Column(Text, nullable=True)
    old_values = Column(JSON, nullable=True)
    requested_values = Column(JSON, nullable=True)

    status = Column(String(20), nullable=False, default="pending_manager", server_default="pending_manager", index=True)
    decision_note = Column(Text, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

    expense = relationship("Expense")
    requested_by = relationship("User", foreign_keys=[requested_by_user_id])
    manager_reviewed_by = relationship("User", foreign_keys=[manager_reviewed_by_user_id])
    approved_by = relationship("User", foreign_keys=[approved_by_user_id])
