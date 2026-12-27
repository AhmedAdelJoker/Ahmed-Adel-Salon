from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, JSON, String, Text, text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class InvoiceAdjustmentRequest(Base):
    __tablename__ = "invoice_adjustment_requests"
    __table_args__ = (
        # The approvals inbox lists by status; the invoice index alone
        # forced a scan of every historical request.
        Index("ix_invoice_adjustments_status", "status"),
        # Queue scans also order by age, and the reviewer/requester filters
        # (who asked, who decided) had no index at all.
        Index("ix_invoice_adjustments_status_created", "status", "created_at"),
        Index("ix_invoice_adjustments_requested_by", "requested_by_user_id"),
        Index("ix_invoice_adjustments_approved_by", "approved_by_user_id"),
        # INV-12: the create endpoint answers "is there a pending request for
        # this invoice?" with a read-then-write (serialised by a row lock on
        # PostgreSQL only). This partial unique index is the database-level
        # guard for exactly that predicate: at most one pending request per
        # invoice, whatever path inserts it. Settled rows (approved/rejected/
        # processing) are outside the index. Migration invadj20261.
        Index(
            "uq_invoice_adjustment_pending",
            "invoice_id",
            unique=True,
            sqlite_where=text("status = 'pending'"),
            postgresql_where=text("status = 'pending'"),
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False, index=True)
    
    requested_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    approved_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    
    request_type = Column(String(50), nullable=False)  # discount, payment_method, item, void, price
    reason = Column(Text, nullable=False)
    notes = Column(Text, nullable=True)
    
    old_values = Column(JSON, nullable=True)
    requested_values = Column(JSON, nullable=True)
    
    status = Column(String(20), nullable=False, default="pending")  # pending, approved, rejected
    decision_note = Column(Text, nullable=True)
    
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    
    # Relationships
    invoice = relationship("Invoice", back_populates="adjustment_requests")
    requested_by = relationship("User", foreign_keys=[requested_by_user_id])
    approved_by = relationship("User", foreign_keys=[approved_by_user_id])


