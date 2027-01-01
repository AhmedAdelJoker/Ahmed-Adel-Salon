"""Add loyalty points redemption fields to invoices.

Revision ID: c1d2e3f4a5b6
Revises: e5f6a7b8c9d0
Create Date: 2026-11-28

Stores points redeemed at checkout and the discount amount they bought, so
historical invoices remain reconcilable when redemption_rate changes later.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "c1d2e3f4a5b6"
down_revision = "e5f6a7b8c9d0"
branch_labels = None
depends_on = None


def _has_column(bind, table_name: str, column_name: str) -> bool:
    return column_name in {c["name"] for c in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()

    if not _has_column(bind, "invoices", "points_redeemed"):
        op.add_column(
            "invoices",
            sa.Column("points_redeemed", sa.Numeric(10, 2), nullable=False, server_default="0"),
        )

    if not _has_column(bind, "invoices", "redemption_discount_amount"):
        op.add_column(
            "invoices",
            sa.Column(
                "redemption_discount_amount",
                sa.Numeric(10, 2),
                nullable=False,
                server_default="0",
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    if _has_column(bind, "invoices", "redemption_discount_amount"):
        op.drop_column("invoices", "redemption_discount_amount")
    if _has_column(bind, "invoices", "points_redeemed"):
        op.drop_column("invoices", "points_redeemed")
