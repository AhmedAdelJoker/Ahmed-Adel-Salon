"""Normalized singleton tables for the two JSON settings documents.

`business_settings.loyalty_settings` and `.print_settings` started as free
JSON columns. That is fine for storage but forces every reader to re-parse a
blob and makes typed constraints (ranges, enums) unenforceable. These tables
carry the same documents with real columns; the settings write path keeps
both representations in one transaction (see
`app/services/settings_sections.py`), and readers prefer the tables with the
JSON column as a pre-migration fallback.

Both tables are singletons (`id = 1`, CHECK-pinned) mirroring the parent
`business_settings` row, exactly like `public_site_content`.
"""

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    Numeric,
)
from sqlalchemy.sql import func

from app.db.base_class import Base


class LoyaltyConfig(Base):
    __tablename__ = "loyalty_config"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_loyalty_config_singleton"),
    )

    id = Column(
        Integer,
        ForeignKey("business_settings.id"),
        primary_key=True,
        default=1,
    )
    enabled = Column(Boolean, nullable=False, default=False, server_default="0")
    points_per_egp = Column(Numeric(8, 4), nullable=False, default=0.1, server_default="0.1")
    redemption_rate = Column(Numeric(8, 4), nullable=False, default=0.5, server_default="0.5")
    points_expiry_months = Column(Integer, nullable=False, default=0, server_default="0")
    # [{name, min_visits, discount_percent, color}] — validated by
    # `validate_loyalty_settings` before any write reaches this table.
    tiers = Column(JSON, nullable=False, default=list, server_default="[]")

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class PrintConfig(Base):
    __tablename__ = "print_config"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_print_config_singleton"),
    )

    id = Column(
        Integer,
        ForeignKey("business_settings.id"),
        primary_key=True,
        default=1,
    )
    paper_width = Column(Integer, nullable=False, default=80, server_default="80")  # 58 | 80
    show_logo = Column(Boolean, nullable=False, default=True, server_default="1")
    show_tax = Column(Boolean, nullable=False, default=True, server_default="1")
    auto_print = Column(Boolean, nullable=False, default=False, server_default="0")

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
