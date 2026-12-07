from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class Invoice(Base):
    __tablename__ = "invoices"
    __table_args__ = (
        Index("ix_invoices_barber_created", "barber_id", "created_at"),
        # Equality columns first, then the range column. The barber earnings
        # aggregates filter `barber_id = ? AND is_draft = 0 AND created_at >= ?`,
        # so only this ordering lets the planner satisfy all three from the index.
        Index("ix_invoices_barber_draft_created", "barber_id", "is_draft", "created_at"),
        Index("ix_invoices_created_draft", "created_at", "is_draft"),
        # Daily-summary ledger filter: is_draft=? AND created_at between ? AND ?
        Index("ix_invoices_draft_created", "is_draft", "created_at"),
        # Customer scoping used by owner reports and the daily summary.
        Index("ix_invoices_customer_created", "customer_id", "created_at"),
        Index("ix_invoices_customer", "customer_id"),
        # Report ledger shape: every money aggregate filters
        # is_draft=false AND is_voided=false AND created_at in range.
        # Equality columns first, then the range column, for both the
        # whole-ledger and per-barber variants.
        Index("ix_invoices_draft_voided_created", "is_draft", "is_voided", "created_at"),
        Index(
            "ix_invoices_barber_draft_voided_created",
            "barber_id",
            "is_draft",
            "is_voided",
            "created_at",
        ),
        UniqueConstraint(
            "created_by_user_id",
            "idempotency_key",
            name="uq_invoices_creator_idempotency_key",
        ),
        # Money columns are never negative: discounts/VAT/points are stored as
        # positive amounts and subtracted, so a negative here is always a bug
        # (migration c8d9e0f1a2b3 adds the same constraint to migrated DBs).
        CheckConstraint(
            "subtotal_amount >= 0 AND discount_amount >= 0 "
            "AND total_amount >= 0 AND tax_amount >= 0 "
            "AND points_redeemed >= 0 AND redemption_discount_amount >= 0 "
            "AND service_charge_amount >= 0",
            name="ck_invoices_amounts_nonnegative",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    invoice_no = Column(String(50), unique=True, nullable=False, index=True)

    # Shift this invoice was raised on. Null for rows predating the link — the
    # shift totals still work off the (user_id, window) fallback, so existing
    # reports are unaffected.
    shift_id = Column(Integer, ForeignKey("pos_shifts.id"), nullable=True, index=True)

    # One invoice per appointment. `index=True` alone cannot express this: it
    # answers "which invoices point here" and not "at most one may", and the two
    # look identical in a model file. Without the unique part, two concurrent
    # issuances both pass the endpoint's pre-check and both insert.
    #
    # `unique=True` without `index=True` is deliberate -- SQLAlchemy would
    # otherwise emit a second, redundant non-unique index over the same column.
    #
    # The NULL case is what makes this safe: an invoice raised at the till has
    # no appointment behind it, and several of those is normal. Both supported
    # engines treat NULLs as distinct under a unique constraint, so the manual
    # invoices are unaffected. The migration `f8b3c5d7e9a2` makes the intent
    # explicit with a partial index for databases where that NULL behaviour is
    # configured rather than guaranteed.
    appointment_id = Column(Integer, ForeignKey("appointments.id"), nullable=True, unique=True)
    customer_id = Column(Integer, ForeignKey("customers.customer_id"), nullable=False, index=True)
    # Name as typed at the till for this sale. The customer row stays the
    # loyalty/contact record; the snapshot is what this invoice printed, so a
    # later rename (or a family member using the same phone) cannot rewrite an
    # old receipt.
    customer_name_snapshot = Column(String(200), nullable=True)
    barber_id = Column(Integer, ForeignKey("employees.id"), nullable=True, index=True)

    payment_method = Column(String(30), nullable=False, default="cash")
    subtotal_amount = Column(Numeric(10, 2), nullable=False, default=0)
    discount_amount = Column(Numeric(10, 2), nullable=False, default=0)
    # Points redeemed at checkout. The discount they bought is snapshotted in
    # redemption_discount_amount at the redemption_rate that was in force, so a
    # later rate change never rewrites what this sale owed.
    points_redeemed = Column(Numeric(10, 2), nullable=False, default=0, server_default="0")
    redemption_discount_amount = Column(Numeric(10, 2), nullable=False, default=0, server_default="0")
    # Snapshot of the settings' tax_rate at the time of sale, and the amount it
    # added. Storing both (rather than recomputing from today's rate) is what
    # keeps a year-old invoice reconciling after the owner changes the rate.
    tax_rate = Column(Numeric(5, 2), nullable=False, default=0, server_default="0")
    tax_amount = Column(Numeric(10, 2), nullable=False, default=0, server_default="0")
    # Service charge snapshotted at sale time (financial rule, % of the
    # post-discount amount). 0 when the rule is disabled.
    service_charge_amount = Column(
        Numeric(10, 2), nullable=False, default=0, server_default="0"
    )
    total_amount = Column(Numeric(10, 2), nullable=False, default=0)

    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    # Who approved this invoice (e.g. a manager overriding a discount cap or
    # closing a shift with a discrepancy). Nullable: invoices raised before
    # the approval trail existed have no approver on record.
    approver_user_id = Column(
        Integer,
        ForeignKey("users.id", name="fk_invoices_approver_user_id"),
        nullable=True,
    )
    idempotency_key = Column(String(128), nullable=True)
    request_hash = Column(String(64), nullable=True)
    pdf_path = Column(String(500), nullable=True)

    # `is_voided` is the void flag (set when an approved adjustment voids
    # the invoice) -- it does NOT mean "paid" or "reconciled". It was named
    # `is_closed` until the 2026-12 rename; `closed_at`/`closed_by_user_id`
    # keep their historical column names and stamp that same voiding.
    is_voided = Column(Boolean, default=False, nullable=False, index=True)
    closed_at = Column(DateTime(timezone=True), nullable=True)
    closed_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    is_draft = Column(Boolean, default=False, nullable=False, index=True)
    draft_saved_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=True,
    )

    appointment = relationship("Appointment", back_populates="invoices")
    customer = relationship("Customer", back_populates="invoices")
    barber = relationship("Employee", back_populates="invoices")
    items = relationship("InvoiceItem", back_populates="invoice", cascade="all, delete-orphan")
    created_by_user = relationship("User", foreign_keys=[created_by_user_id])
    approver_user = relationship(
        "User", foreign_keys=[approver_user_id], backref="approved_invoices"
    )
    closed_by_user = relationship("User", foreign_keys=[closed_by_user_id])
    discount_approval_requests = relationship(
        "DiscountApprovalRequest",
        back_populates="invoice",
        cascade="all, delete-orphan",
    )
    adjustment_requests = relationship(
        "InvoiceAdjustmentRequest",
        back_populates="invoice",
        cascade="all, delete-orphan",
    )
    payments = relationship(
        "InvoicePayment",
        back_populates="invoice",
        cascade="all, delete-orphan",
    )
