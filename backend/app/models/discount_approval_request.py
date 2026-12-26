from sqlalchemy import (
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


class DiscountApprovalRequest(Base):
    __tablename__ = "discount_approval_requests"
    __table_args__ = (
        # The approvals inbox filters by status and reads newest first.
        Index("ix_discount_approvals_status_created", "status", "created_at"),
        Index("ix_discount_approvals_requested_by", "requested_by_user_id"),
        Index("ix_discount_approvals_approved_by", "approved_by_user_id"),
        # Business rule the endpoint enforced in Python only: an invoice may
        # have ONE open discount request. Two concurrent requests could both
        # pass the "pending exists?" check; this index makes the second lose.
        Index(
            "uq_discount_approval_open_invoice",
            "invoice_id",
            unique=True,
            sqlite_where=text("status IN ('pending', 'processing')"),
            postgresql_where=text("status IN ('pending', 'processing')"),
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False, index=True)
    requested_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    requested_discount_amount = Column(Numeric(10, 2), nullable=False, default=0)
    reason = Column(Text, nullable=True)
    status = Column(String(20), nullable=False, default="pending")
    decision_note = Column(Text, nullable=True)
    approved_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    invoice = relationship("Invoice", back_populates="discount_approval_requests")
    requested_by_user = relationship("User", foreign_keys=[requested_by_user_id])
    approved_by_user = relationship("User", foreign_keys=[approved_by_user_id])



