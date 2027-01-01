"""Store the owner's financial rules with the salon settings.

Revision ID: a1b2c3d4e5f7
Revises: w2c3d4e5f6a7
Create Date: 2026-11-26

The rules used to live only in runtime_data/runtime_settings.json behind a
thread-local lock. That file is invisible to the database transaction, is not
backed up with the salon's data, and diverges between workers. The canonical
copy now lives on business_settings; the JSON file is read as a fallback until
the owner saves once (the save writes both).
"""

from alembic import op
from sqlalchemy import Column, JSON

revision = "a1b2c3d4e5f7"
# Linearised on top of the shift branch: both migrations were authored from
# the same base revision in parallel, which left two heads and broke the
# single-chain invariant the first-login migration test enforces. This change
# only re-orders history; neither migration alters the other's tables.
down_revision = "w2c3d4e5f6a7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("business_settings", Column("financial_rules", JSON, nullable=True))
    # No backfill: the read path falls back to the legacy file until the owner
    # saves once, and a JSON bind would need a dialect-specific cast here.


def downgrade() -> None:
    op.drop_column("business_settings", "financial_rules")
