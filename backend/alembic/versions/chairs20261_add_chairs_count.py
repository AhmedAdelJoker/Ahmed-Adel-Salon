"""add chairs_count to business_settings

Revision ID: chairs20261
Revises: reportsched20261
Create Date: 2026-12-14
"""
from alembic import op
import sqlalchemy as sa


revision = "chairs20261"
down_revision = "reportsched20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Nullable on purpose: existing installs keep working and fall back to
    # one station per active provider until the owner sets the real count.
    op.add_column(
        "business_settings",
        sa.Column("chairs_count", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("business_settings", "chairs_count")
