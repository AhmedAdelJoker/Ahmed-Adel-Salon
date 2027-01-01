from sqlalchemy import (
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    CheckConstraint,
)
from sqlalchemy import text as sa_text
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class Expense(Base):
    __tablename__ = "expenses"
    # `expense_date` keeps the moment the row was written (server_default
    # UTC now). `business_date` is the calendar day the expense belongs to —
    # the value reports filter on, so a negative-offset timezone can no
    # longer slip a midnight row into the previous day.
    __table_args__ = (
        Index("ix_expenses_created_at", "created_at"),
        Index("ix_expenses_category_created_at", "category", "created_at"),
        Index("ix_expenses_payment_method", "payment_method"),
        Index("ix_expenses_status", "status"),
        Index("ix_expenses_business_date", "business_date"),
        # Reports filter approved rows by business day; this ordering serves
        # both predicates from one index.
        Index("ix_expenses_status_business_date", "status", "business_date"),
        # Phase 0: a retried create must return the original expense (and
        # its single cash movement), never book a duplicate. NULL keys
        # stay exempt — both engines treat NULLs as distinct here.
        UniqueConstraint(
            "created_by_user_id",
            "idempotency_key",
            name="uq_expenses_creator_idempotency_key",
        ),
        # Phase 1: composites behind expense_scope + the summary/archive
        # GROUP BYs, so the approved-money reads stop scanning the table.
        Index("ix_expenses_status_business_category", "status", "business_date", "category"),
        Index("ix_expenses_status_business_payment", "status", "business_date", "payment_method"),
        Index("ix_expenses_status_business_creator", "status", "business_date", "created_by_user_id"),
        Index("ix_expenses_business_date_id", "business_date", "id"),
        # Phase 1 integrity (same reasoning as cash_transactions).
        CheckConstraint("amount > 0", name="ck_expenses_amount_positive"),
        CheckConstraint(
            "status IN ('pending_audit', 'approved', 'rejected', 'recorded', 'cancelled')",
            name="ck_expenses_status_vocabulary",
        ),
        CheckConstraint(
            "lower(payment_method) IN ('cash', 'card', 'wallet', 'bank_transfer')",
            name="ck_expenses_payment_method",
        ),
        # One expense owns at most one live cash movement pointer.
        Index(
            "uq_expenses_cash_transaction_id",
            "cash_transaction_id",
            unique=True,
            sqlite_where=sa_text("cash_transaction_id IS NOT NULL"),
            postgresql_where=sa_text("cash_transaction_id IS NOT NULL"),
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=True)
    amount = Column(Numeric(12, 2), nullable=False)
    category = Column(String(100), nullable=False, index=True)
    # Phase 3: FK to the category catalog (by canonical code). The string
    # column stays the denormalized code the reports group by; this pointer
    # keeps the catalog join honest and lets a rename stay a one-row edit.
    category_id = Column(Integer, ForeignKey("expense_categories.id"), nullable=True, index=True)
    # Best-effort text layer extracted from a born-digital PDF receipt at
    # save time (see services/receipt_text). NULL for images/scans — there
    # is no OCR engine in the deployment yet, and an empty snippet must
    # never look like "the receipt had no text".
    receipt_text = Column(Text, nullable=True)
    description = Column(String(500), nullable=True)
    recipient_name = Column(String(255), nullable=True)
    payment_method = Column(String(50), nullable=True, default="cash")
    expense_date = Column(DateTime(timezone=True), server_default=func.now(), nullable=True, index=True)
    business_date = Column(Date, nullable=True)

    status = Column(String(30), nullable=False, default="pending_audit") # pending_audit, approved, rejected, recorded
    invoice_image_url = Column(String(500), nullable=True)
    reference_type = Column(String(50), nullable=True)  # payroll/invoice/product/null
    reference_id = Column(Integer, nullable=True)
    internal_notes = Column(String(500), nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    idempotency_key = Column(String(100), nullable=True)

    # P1-4: link the expense to its cash-drawer shift + the cash_transactions
    # row that actually moved the money, so the day report can say which
    # drawer it left and reconcile against the cashbox ledger.
    shift_id = Column(Integer, ForeignKey("pos_shifts.id"), nullable=True, index=True)
    cash_transaction_id = Column(Integer, ForeignKey("cash_transactions.id"), nullable=True, index=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    created_by_user = relationship("User")
    category_ref = relationship("ExpenseCategory", foreign_keys=[category_id])

    @property
    def created_by(self):
        return self.created_by_user
