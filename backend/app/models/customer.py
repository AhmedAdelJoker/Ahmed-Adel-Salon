import re

from sqlalchemy import Column, Index, Integer, String, DateTime, Numeric, Boolean, ForeignKey, event, inspect, text
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


def normalize_phone(phone) -> str:
    """Digits-only phone with Egyptian country prefix folded to a leading 0.

    Mirrors migration c9f1d5e6b7c2 exactly — `0155...`, `+20155...` and
    `0020155...` are the same customer for uniqueness purposes.
    """
    raw = str(phone or "").strip()
    digits = re.sub(r"\D", "", raw)
    if raw.startswith("+20") and digits.startswith("20"):
        return "0" + digits[2:]
    if digits.startswith("0020"):
        return "0" + digits[4:]
    if digits.startswith("20") and len(digits) == 12:
        return "0" + digits[2:]
    return digits


class Customer(Base):
    __tablename__ = "customers"
    __table_args__ = (
        # Composite indexes the endpoint-driven migration c4d7e9f1a3b5 (and
        # 1900e37818c4 for phone) create on migrated databases; declared here
        # so a fresh `create_all` database gets them too.
        Index("ix_customers_phone_is_deleted", "phone", "is_deleted"),
        Index("ix_customers_deleted_archived", "is_deleted", "customer_id"),
        Index("ix_customers_deleted_at", "is_deleted", "deleted_at"),
        Index("ix_customers_is_deleted_created_at", "is_deleted", "created_at"),
        Index("ix_customers_visits", "visits_count"),
        # Segment filters/stats always combine `is_deleted` with a
        # visits_count range; the single-column index cannot serve both.
        Index("ix_customers_deleted_visits", "is_deleted", "visits_count"),
        # One ACTIVE customer per normalized phone. Archived (is_deleted)
        # rows keep their historical number, empty/unset numbers never
        # collide, and the walk-in placeholder '0000000000' (minted by the
        # invoice endpoints for till sales with no customer phone) is exempt
        # so placeholder customers can coexist.
        Index(
            "uq_customers_phone_norm_active",
            "phone_norm",
            unique=True,
            sqlite_where=text(
                "NOT is_deleted AND phone_norm IS NOT NULL "
                "AND phone_norm <> '' AND phone_norm <> '0000000000'"
            ),
            postgresql_where=text(
                "NOT is_deleted AND phone_norm IS NOT NULL "
                "AND phone_norm <> '' AND phone_norm <> '0000000000'"
            ),
        ),
    )

    customer_id = Column(Integer, primary_key=True, index=True)
    first_name = Column(String(100), nullable=False)
    last_name = Column(String(100), nullable=False)
    phone = Column(String(30), nullable=False, index=True)
    # Digits-only, +20/0020 folded to a leading 0 (see migration
    # c9f1d5e6b7c2). Maintained by the before_insert/before_update listeners
    # below; the partial unique index is the backstop when a
    # check-then-insert races.
    phone_norm = Column(String(30), nullable=True)
    second_phone = Column(String(30), nullable=True, index=True)
    # Digits-only folded form of second_phone (same normalization as
    # phone_norm), so the second number resolves identities the same way
    # the primary does — stored spellings like "+2015..." previously
    # failed to match in POS/search resolution. Non-unique by design: a
    # household may legitimately share a number, and duplicates between a
    # primary and a second phone are a merge suggestion, not a violation.
    second_phone_norm = Column(String(30), nullable=True, index=True)
    email = Column(String(255), nullable=True, index=True)
    notes = Column(String(1000), nullable=True)
    
    # Loyalty Fields
    loyalty_points = Column(Numeric(10, 2), nullable=False, default=0)
    lifetime_spend = Column(Numeric(12, 2), nullable=False, default=0)
    visits_count = Column(Integer, nullable=False, default=0)
    current_tier = Column(String(50), nullable=False, default="bronze") # bronze, silver, gold (or a custom tier name)
    loyalty_points_earned_at = Column(DateTime(timezone=True), nullable=True)  # آخر كسب نقاط — أساس حساب انتهاء الصلاحية
    cancellation_count = Column(Integer, nullable=False, default=0)
    
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=True,
    )
    is_deleted = Column(Boolean, default=False, nullable=False, index=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    deleted_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    archive_reason = Column(String(500), nullable=True)

    appointments = relationship("Appointment", back_populates="customer")
    invoices = relationship("Invoice", back_populates="customer")
    sessions = relationship("ServiceSession", back_populates="customer")
    deleted_by = relationship("User", foreign_keys=[deleted_by_user_id])
    member_account = relationship(
        "MemberAccount",
        back_populates="customer",
        uselist=False,
        cascade="all, delete-orphan",
    )


@event.listens_for(Customer, "before_insert")
def _customer_phone_norm_on_insert(mapper, connection, target):
    # Every creation site (endpoints, imports, walk-in auto-create) gets a
    # normalized phone automatically — the partial unique index can only
    # backstop rows that carry phone_norm.
    target.phone_norm = normalize_phone(target.phone)
    target.second_phone_norm = normalize_phone(target.second_phone)


@event.listens_for(Customer, "before_update")
def _customer_phone_norm_on_update(mapper, connection, target):
    if inspect(target).attrs.phone.history.has_changes():
        target.phone_norm = normalize_phone(target.phone)
    if inspect(target).attrs.second_phone.history.has_changes():
        target.second_phone_norm = normalize_phone(target.second_phone)
