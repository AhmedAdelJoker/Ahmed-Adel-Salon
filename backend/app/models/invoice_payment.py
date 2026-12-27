from decimal import Decimal, InvalidOperation

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
)
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship, validates

from app.db.base_class import Base


class InvoicePayment(Base):
    __tablename__ = "invoice_payments"
    __table_args__ = (
        # POS-16: a payment leg can never be negative; refunds are booked as
        # cash-out transactions, not by crediting a negative payment row. The
        # ORM validator below covers Python writes, this is the authority.
        # Migration paychk20261 (SQLite needs a table rebuild for it).
        CheckConstraint(
            "amount >= 0", name="ck_invoice_payments_amount_non_negative"
        ),
        # Shift reconciliation and per-invoice payment history, both always
        # time-ordered (migration d9f1d5e6b7c2).
        Index("ix_invoice_payments_shift_received", "shift_id", "received_at"),
        Index("ix_invoice_payments_invoice_received", "invoice_id", "received_at"),
    )

    id = Column(Integer, primary_key=True, index=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False, index=True)
    
    payment_method = Column(String(30), nullable=False, default="cash") # cash, vodafone_cash, instapay, bank_card
    amount = Column(Numeric(10, 2), nullable=False, default=0)
    # POS-16: deleting a shift must not delete (or block) the payment rows
    # that keep the drawer arithmetic readable; they lose the shift pointer
    # instead. Migration paychk20261 changes this on existing databases
    # (SQLite rebuilds the table).
    shift_id = Column(
        Integer,
        ForeignKey(
            "pos_shifts.id",
            name="fk_invoice_payments_shift_id_pos_shifts",
            ondelete="SET NULL",
        ),
        nullable=True,
        index=True,
    )
    
    reference_no = Column(String(100), nullable=True)
    external_channel = Column(String(100), nullable=True) # e.g. Vodafone Cash Transaction ID
    
    received_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    invoice = relationship("Invoice", back_populates="payments")
    received_by_user = relationship("User")
    shift = relationship("PosShift")

    @validates("amount")
    def _validate_amount(self, _key: str, value):
        """Reject negative payment rows at the ORM boundary.

        The database CHECK is still the authority (see the deferred migration
        in AGENT_REPORTS/pos-low-remaining.md): this guard only covers writes
        that go through the ORM, and keeps a bad refund/import path from
        silently poisoning the drawer arithmetic until that migration lands.
        """
        if value is None:
            return value
        try:
            parsed = Decimal(str(value))
        except (InvalidOperation, TypeError, ValueError):
            raise ValueError("invoice_payments.amount must be a decimal number")
        if not parsed.is_finite() or parsed < 0:
            raise ValueError("invoice_payments.amount must be >= 0")
        return value
