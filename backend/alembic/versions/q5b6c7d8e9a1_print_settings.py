"""Add persisted receipt print settings to business settings.

Revision ID: q5b6c7d8e9a1
Revises: p4a1c2d3e4f5
Create Date: 2026-11-29
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "q5b6c7d8e9a1"
down_revision = "p4a1c2d3e4f5"
branch_labels = None
depends_on = None


def _has_column(bind, table: str, column: str) -> bool:
    inspector = inspect(bind)
    return table in inspector.get_table_names() and column in {c["name"] for c in inspector.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    if not _has_column(bind, "business_settings", "print_settings"):
        # NULL means "never configured": readers fall back to the documented
        # defaults instead of guessing at a half-written JSON object.
        op.add_column("business_settings", sa.Column("print_settings", sa.JSON(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    if _has_column(bind, "business_settings", "print_settings"):
        op.drop_column("business_settings", "print_settings")
