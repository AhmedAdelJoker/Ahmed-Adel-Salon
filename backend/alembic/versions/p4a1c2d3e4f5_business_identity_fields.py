"""Add legal identity fields to business settings.

Revision ID: p4a1c2d3e4f5
Revises: d2e3f4a5b6c7
Create Date: 2026-11-28
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "p4a1c2d3e4f5"
down_revision = "d2e3f4a5b6c7"
branch_labels = None
depends_on = None


def _has_column(bind, table: str, column: str) -> bool:
    inspector = inspect(bind)
    return table in inspector.get_table_names() and column in {c["name"] for c in inspector.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    if not _has_column(bind, "business_settings", "legal_name"):
        op.add_column("business_settings", sa.Column("legal_name", sa.String(length=255), nullable=True))
    if not _has_column(bind, "business_settings", "tax_id"):
        op.add_column("business_settings", sa.Column("tax_id", sa.String(length=100), nullable=True))
    if not _has_column(bind, "business_settings", "business_email"):
        op.add_column("business_settings", sa.Column("business_email", sa.String(length=255), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    if _has_column(bind, "business_settings", "business_email"):
        op.drop_column("business_settings", "business_email")
    if _has_column(bind, "business_settings", "tax_id"):
        op.drop_column("business_settings", "tax_id")
    if _has_column(bind, "business_settings", "legal_name"):
        op.drop_column("business_settings", "legal_name")
