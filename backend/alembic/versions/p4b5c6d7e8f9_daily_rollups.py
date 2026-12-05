"""Daily rollup aggregates table (merge heads p3 + b1).

Revision ID: p4b5c6d7e8f9
Revises: p3a4b5c6d7e8, b1c2d3e4f5a6

One row per salon day with ledger aggregates matching the daily-summary
definitions. Guarded: a create_all database that already has the table
skips creation.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "p4b5c6d7e8f9"
down_revision = ("p3a4b5c6d7e8", "b1c2d3e4f5a6")
branch_labels = None
depends_on = None

TABLE = "daily_rollups"


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE in set(inspect(bind).get_table_names()):
        return
    op.create_table(
        TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("rollup_date", sa.Date(), nullable=False),
        sa.Column("gross_sales", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("discounts", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("tax_total", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("net_sales", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("total_sales", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("cash_sales", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("card_sales", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("split_sales", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("invoice_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("expenses_total", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column(
            "generated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_daily_rollups_date", TABLE, ["rollup_date"], unique=True)


def downgrade() -> None:
    bind = op.get_bind()
    if TABLE not in set(inspect(bind).get_table_names()):
        return
    op.drop_table(TABLE)
