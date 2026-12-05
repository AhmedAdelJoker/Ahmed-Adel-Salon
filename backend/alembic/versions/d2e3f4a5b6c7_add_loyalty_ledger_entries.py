"""Add loyalty ledger entries table.

Revision ID: d2e3f4a5b6c7
Revises: c1d2e3f4a5b6
Create Date: 2026-11-28
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "d2e3f4a5b6c7"
down_revision = "c1d2e3f4a5b6"
branch_labels = None
depends_on = None


def _has_table(bind, name: str) -> bool:
    return name in inspect(bind).get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    if _has_table(bind, "loyalty_ledger_entries"):
        return
    op.create_table(
        "loyalty_ledger_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("customer_id", sa.Integer(), sa.ForeignKey("customers.customer_id"), nullable=False),
        sa.Column("invoice_id", sa.Integer(), sa.ForeignKey("invoices.id"), nullable=True),
        sa.Column("entry_type", sa.String(length=20), nullable=False),
        sa.Column("points", sa.Numeric(10, 2), nullable=False, server_default="0"),
        sa.Column("balance_after", sa.Numeric(10, 2), nullable=True),
        sa.Column("note", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_loyalty_ledger_entries_id", "loyalty_ledger_entries", ["id"])
    op.create_index("ix_loyalty_ledger_entries_customer_id", "loyalty_ledger_entries", ["customer_id"])
    op.create_index("ix_loyalty_ledger_entries_invoice_id", "loyalty_ledger_entries", ["invoice_id"])
    op.create_index("ix_loyalty_ledger_entries_entry_type", "loyalty_ledger_entries", ["entry_type"])
    op.create_index("ix_loyalty_ledger_entries_created_at", "loyalty_ledger_entries", ["created_at"])


def downgrade() -> None:
    bind = op.get_bind()
    if not _has_table(bind, "loyalty_ledger_entries"):
        return
    op.drop_index("ix_loyalty_ledger_entries_created_at", table_name="loyalty_ledger_entries")
    op.drop_index("ix_loyalty_ledger_entries_entry_type", table_name="loyalty_ledger_entries")
    op.drop_index("ix_loyalty_ledger_entries_invoice_id", table_name="loyalty_ledger_entries")
    op.drop_index("ix_loyalty_ledger_entries_customer_id", table_name="loyalty_ledger_entries")
    op.drop_index("ix_loyalty_ledger_entries_id", table_name="loyalty_ledger_entries")
    op.drop_table("loyalty_ledger_entries")
