from sqlalchemy import Column, Integer, String, Numeric, DateTime, ForeignKey, Boolean, Text, Index, UniqueConstraint, CheckConstraint, text
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class CashTransaction(Base):
    __tablename__ = "cash_transactions"

    # Lookup path used on every expense create/approve: find_existing_cash_transaction
    # filters on (reference_type, reference_id, type). Without this index that is a
    # full table scan once the box has history.
    __table_args__ = (
        Index("ix_cash_transactions_reference_lookup", "reference_type", "reference_id", "type"),
        Index("ix_cash_transactions_date", "transaction_date"),
        Index("ix_cash_transactions_shift_id", "shift_id"),
        # Phase 1: the composites every vault SUM filters on (balance,
        # monthly statement, dashboard splits) — without them each read
        # scans the ledger the Phase 0 vault account now sits beside.
        Index(
            "ix_cash_transactions_vault_range",
            "is_voided", "direction", "payment_method", "transaction_date",
        ),
        Index(
            "ix_cash_transactions_range_direction",
            "is_voided", "transaction_date", "direction",
        ),
        # Phase 1 integrity: the reports assume these invariants; until
        # now only application code enforced (some of) them, so any
        # side writer (import/script) could store money the screens
        # silently misread.
        CheckConstraint("amount > 0", name="ck_cash_transactions_amount_positive"),
        CheckConstraint(
            "direction IN ('in', 'out')", name="ck_cash_transactions_direction"
        ),
        CheckConstraint(
            "lower(payment_method) IN ('cash', 'card', 'wallet', 'bank_transfer', 'non_cash')",
            name="ck_cash_transactions_payment_method",
        ),
        # Cashbox/daily reconciliation filters non-voided rows in a date
        # window; the voided flag belongs in front of the range.
        Index("ix_cash_transactions_voided_date", "is_voided", "transaction_date"),
        # Migration a1b2c3d4e5f6 creates this partial unique index (expression
        # key + non-voided predicate); declared here for create_all parity.
        # `IS NOT TRUE` is the portable predicate (boolean = 0 fails on PG).
        Index(
            "uq_cash_transactions_live_reference",
            "reference_type",
            "reference_id",
            "type",
            text("COALESCE(reference_no, '')"),
            unique=True,
            sqlite_where=text(
                "is_voided IS NOT TRUE AND reference_type IS NOT NULL "
                "AND reference_id IS NOT NULL"
            ),
            postgresql_where=text(
                "is_voided IS NOT TRUE AND reference_type IS NOT NULL "
                "AND reference_id IS NOT NULL"
            ),
        ),
        # Phase 0: a retried submit (double-click / network retry) must not
        # book the same manual movement twice. NULL keys stay exempt —
        # SQLite/Postgres both treat NULLs as distinct in a unique index.
        UniqueConstraint(
            "created_by_user_id",
            "idempotency_key",
            name="uq_cash_transactions_creator_idempotency_key",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    transaction_no = Column(String(50), unique=True, index=True)
    direction = Column(String(10), nullable=False)  # "in" or "out"
    type = Column(String(50), nullable=False)  # e.g., "manual_deposit", "invoice_payment"
    amount = Column(Numeric(10, 2), nullable=False)
    payment_method = Column(String(50), default="cash")
    reference_no = Column(String(100), nullable=True)
    # Phase 1: the beneficiary used to be encoded inside `notes`
    # ("المستفيد: ...") and scraped back out for display — unfilterable
    # in SQL. It is a real column now; notes keeps the line for history.
    recipient_name = Column(String(255), nullable=True)
    notes = Column(Text, nullable=True)
    is_voided = Column(Boolean, default=False)
    balance_after = Column(Numeric(10, 2), nullable=True)
    transaction_date = Column(DateTime(timezone=True), server_default=func.now())
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    shift_id = Column(
        Integer,
        ForeignKey("pos_shifts.id", name="fk_cash_transactions_shift_id"),
        nullable=True,
    )
    customer_id = Column(Integer, ForeignKey("customers.customer_id"), nullable=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    
    reference_type = Column(String(50), nullable=True)
    reference_id = Column(Integer, nullable=True)
    idempotency_key = Column(String(100), nullable=True)
    
    void_reason = Column(String(255), nullable=True)
    voided_at = Column(DateTime(timezone=True), nullable=True)
    voided_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    
    created_by_user = relationship("User", foreign_keys=[created_by_user_id])
    user = relationship("User", foreign_keys=[user_id])
    voided_by_user = relationship("User", foreign_keys=[voided_by])
    customer = relationship("Customer")
    employee = relationship("Employee")
