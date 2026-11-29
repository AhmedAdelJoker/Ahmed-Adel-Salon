"""Expense edit requests — an approval-gated alternative to direct edits.

Mirrors the invoice adjustment-request flow: an editor submits the proposed
values + a reason, and an owner/admin/manager approves or rejects before the
expense (and its cash-box movement) changes.
"""

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class ExpenseEditRequest(Base):
    __tablename__ = "expense_edit_requests"

    id = Column(Integer, primary_key=True, index=True)
    expense_id = Column(
        Integer, ForeignKey("expenses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    requested_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    approved_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    reason = Column(Text, nullable=False)
    notes = Column(Text, nullable=True)
    old_values = Column(JSON, nullable=True)
    requested_values = Column(JSON, nullable=True)

    status = Column(String(20), nullable=False, default="pending", index=True)
    decision_note = Column(Text, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

    expense = relationship("Expense")
    requested_by = relationship("User", foreign_keys=[requested_by_user_id])
    approved_by = relationship("User", foreign_keys=[approved_by_user_id])
