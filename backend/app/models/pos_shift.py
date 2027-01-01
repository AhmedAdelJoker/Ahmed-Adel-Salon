from sqlalchemy import Column, Integer, String, Numeric, DateTime, ForeignKey, Text, Index, CheckConstraint, text
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base

class PosShift(Base):
    __tablename__ = "pos_shifts"
    __table_args__ = (
        # The only two lifecycle states the code writes (model default
        # `open`, `pos_shift_service` closing). Enforced since migration
        # b9f1d5e6b7c2.
        CheckConstraint(
            "status IN ('open', 'closed')",
            name="ck_pos_shifts_status",
        ),
        # "Is there an open shift for this user?" is the first query every
        # POS request makes, and these are what answer it. They used to live
        # only in the Phase-2 migrations, so a fresh `create_all` database
        # had none of them.
        Index("ix_pos_shifts_status", "status"),
        Index("ix_pos_shifts_user_id_opened_at", "user_id", "opened_at"),
        # Serves the daily-summary window scan on `opened_at`; declared here so
        # `alembic check` stops treating the migrated index as "removed" and a
        # fresh `create_all` database gets it too.
        Index("ix_pos_shifts_opened_at", "opened_at"),
        Index("ix_pos_shifts_closed_at", "closed_at"),
        # Req B4: at most ONE open shift per user, enforced at the DB level
        # (closes the app-level TOCTOU race). Partial unique index; NULLs in
        # `status` are not possible. Closed rows don't participate.
        Index(
            "ix_pos_shifts_one_open_per_user",
            "user_id",
            unique=True,
            sqlite_where=text("status = 'open'"),
            postgresql_where=text("status = 'open'"),
        ),
        # Req B4 (salon-wide): at most ONE open shift in the ENTIRE salon.
        # Partial unique index on the constant `status` (all rows in the index
        # have status='open', so unique => exactly one `open` row total).
        # Stricter than per-user; subsumes it. (Multi-cashier intentionally
        # disabled per product decision.)
        Index(
            "ix_pos_shifts_one_open_global",
            "status",
            unique=True,
            sqlite_where=text("status = 'open'"),
            postgresql_where=text("status = 'open'"),
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    
    status = Column(String(20), nullable=False, default="open")  # open, closed
    
    opened_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    closed_at = Column(DateTime(timezone=True), nullable=True)
    
    opening_cash = Column(Numeric(10, 2), nullable=False, default=0)
    actual_closing_cash = Column(Numeric(10, 2), nullable=True)
    expected_closing_cash = Column(Numeric(10, 2), nullable=True)
    
    total_sales = Column(Numeric(10, 2), nullable=False, default=0)
    invoice_count = Column(Integer, nullable=False, default=0)
    discount_total = Column(Numeric(10, 2), nullable=False, default=0)
    
    opening_note = Column(Text, nullable=True)
    closing_note = Column(Text, nullable=True)
    close_reason = Column(String(40), nullable=True)
    denominations_json = Column(Text, nullable=True)
    discrepancy_note = Column(Text, nullable=True)

    opened_by_user_id = Column(
        Integer, ForeignKey("users.id", name="fk_pos_shifts_opened_by_user_id"), nullable=True
    )
    closed_by_user_id = Column(
        Integer, ForeignKey("users.id", name="fk_pos_shifts_closed_by_user_id"), nullable=True
    )
    manager_reviewed_by_user_id = Column(
        Integer,
        ForeignKey("users.id", name="fk_pos_shifts_manager_reviewed_by_user_id"),
        nullable=True,
    )
    manager_review_note = Column(Text, nullable=True)

    user = relationship("User", foreign_keys=[user_id], backref="pos_shifts")
    opened_by = relationship("User", foreign_keys=[opened_by_user_id])
    closed_by = relationship("User", foreign_keys=[closed_by_user_id])
    manager_reviewed_by = relationship("User", foreign_keys=[manager_reviewed_by_user_id])
