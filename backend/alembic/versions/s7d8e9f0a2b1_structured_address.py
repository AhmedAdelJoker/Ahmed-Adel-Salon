"""Add structured address parts to business settings.

Revision ID: s7d8e9f0a2b1
Revises: r6c7d8e9f0a1
Create Date: 2026-11-29
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "s7d8e9f0a2b1"
down_revision = "r6c7d8e9f0a1"
branch_labels = None
depends_on = None

COLUMNS = (
    ("address_country", sa.String(length=100)),
    ("address_city", sa.String(length=100)),
    ("address_area", sa.String(length=100)),
    ("address_street", sa.String(length=200)),
    ("address_building", sa.String(length=50)),
    # Free-form landmark/directions, kept separate from the structured parts.
    ("address_details", sa.String(length=500)),
)


def _has_column(bind, table: str, column: str) -> bool:
    inspector = inspect(bind)
    return table in inspector.get_table_names() and column in {c["name"] for c in inspector.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    for name, column_type in COLUMNS:
        if not _has_column(bind, "business_settings", name):
            op.add_column("business_settings", sa.Column(name, column_type, nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    for name, _ in reversed(COLUMNS):
        if _has_column(bind, "business_settings", name):
            op.drop_column("business_settings", name)
