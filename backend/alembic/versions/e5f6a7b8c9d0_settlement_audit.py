"""Append-only drawer settlement audit and approval records.

Revision ID: e5f6a7b8c9d0
Revises: b7e8f9a0c1d3
Create Date: 2026-11-28
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "e5f6a7b8c9d0"
down_revision = "b7e8f9a0c1d3"
branch_labels = None
depends_on = None


def _has_index(bind, table_name: str, index_name: str) -> bool:
    return index_name in {item["name"] for item in inspect(bind).get_indexes(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    if not inspect(bind).has_table("cash_settlement_audits"):
        op.create_table(
            "cash_settlement_audits",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("shift_id", sa.Integer(), nullable=False),
            sa.Column("action", sa.String(length=20), nullable=False),
            sa.Column("expected_closing_cash", sa.Numeric(precision=10, scale=2), nullable=False),
            sa.Column("actual_closing_cash", sa.Numeric(precision=10, scale=2), nullable=False),
            sa.Column("variance", sa.Numeric(precision=10, scale=2), nullable=False),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column("correction_transaction_id", sa.Integer(), nullable=True),
            sa.Column("created_by_user_id", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.ForeignKeyConstraint(["shift_id"], ["pos_shifts.id"]),
            sa.ForeignKeyConstraint(["correction_transaction_id"], ["cash_transactions.id"]),
            sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("shift_id", "action", name="uq_cash_settlement_audit_shift_action"),
        )
        op.create_index("ix_cash_settlement_audits_id", "cash_settlement_audits", ["id"])

    if not _has_index(bind, "pos_shifts", "ix_pos_shifts_closed_at"):
        op.create_index("ix_pos_shifts_closed_at", "pos_shifts", ["closed_at"])
    if not _has_index(bind, "cash_transactions", "ix_cash_transactions_date"):
        op.create_index("ix_cash_transactions_date", "cash_transactions", ["transaction_date"])


def downgrade() -> None:
    bind = op.get_bind()
    if _has_index(bind, "pos_shifts", "ix_pos_shifts_closed_at"):
        op.drop_index("ix_pos_shifts_closed_at", table_name="pos_shifts")
    if inspect(bind).has_table("cash_settlement_audits"):
        op.drop_index("ix_cash_settlement_audits_id", table_name="cash_settlement_audits")
        op.drop_table("cash_settlement_audits")
