"""Trigram index for the normalized second phone (CUST-11).

The customer search filters ``ILIKE '%...%'`` over ``second_phone_norm`` (the
digits-only form used for matching), but ``custtrgm20261`` only indexed the raw
``second_phone`` column -- so the sixth searched column kept a sequential scan
on PostgreSQL. This adds the missing GIN trigram index.

SQLite has no trigram operator class and keeps its correct full-scan
fallback, so the revision is a no-op there (same pattern as custtrgm20261).

Revision ID: custtrgmn20261
Revises: apponly20261
"""

from alembic import op

revision = "custtrgmn20261"
down_revision = "apponly20261"
branch_labels = None
depends_on = None

_INDEX_NAME = "ix_customers_second_phone_norm_trgm"


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    # pg_trgm was installed by custtrgm20261; IF NOT EXISTS keeps this safe on
    # a database that skipped that branch.
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.execute(
        f"CREATE INDEX IF NOT EXISTS {_INDEX_NAME} "
        "ON customers USING gin (second_phone_norm gin_trgm_ops)"
    )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    op.execute(f"DROP INDEX IF EXISTS {_INDEX_NAME}")
    # The pg_trgm extension stays: custtrgm20261's indexes still need it.
