"""Persist drawer provenance and direct cash-movement attribution.

Revision ID: t8e9f0a1b2c3
Revises: s7d8e9f0a2b1
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "t8e9f0a1b2c3"
down_revision = "s7d8e9f0a2b1"
branch_labels = None
depends_on = None


SHIFT_COLUMNS = (
    ("close_reason", sa.String(40)),
    ("denominations_json", sa.Text()),
    ("discrepancy_note", sa.Text()),
    ("opened_by_user_id", sa.Integer()),
    ("closed_by_user_id", sa.Integer()),
    ("manager_reviewed_by_user_id", sa.Integer()),
    ("manager_review_note", sa.Text()),
)

SHIFT_ACTOR_FKS = {
    "opened_by_user_id": "fk_pos_shifts_opened_by_user_id",
    "closed_by_user_id": "fk_pos_shifts_closed_by_user_id",
    "manager_reviewed_by_user_id": "fk_pos_shifts_manager_reviewed_by_user_id",
}


def _columns(bind, table_name: str) -> set[str]:
    return {column["name"] for column in inspect(bind).get_columns(table_name)}


def _indexes(bind, table_name: str) -> set[str]:
    return {index["name"] for index in inspect(bind).get_indexes(table_name)}


def _foreign_keys(bind, table_name: str) -> set[str]:
    return {fk["name"] for fk in inspect(bind).get_foreign_keys(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    existing_columns = _columns(bind, "pos_shifts")
    missing_shift_columns = [
        sa.Column(name, column_type, nullable=True)
        for name, column_type in SHIFT_COLUMNS
        if name not in existing_columns
    ]
    existing_shift_fks = _foreign_keys(bind, "pos_shifts")
    available_actor_columns = existing_columns | {column.name for column in missing_shift_columns}
    missing_shift_fks = [
        (column_name, constraint_name)
        for column_name, constraint_name in SHIFT_ACTOR_FKS.items()
        if column_name in available_actor_columns and constraint_name not in existing_shift_fks
    ]

    if missing_shift_columns or missing_shift_fks:
        with op.batch_alter_table("pos_shifts") as batch_op:
            for column in missing_shift_columns:
                batch_op.add_column(column)
            for column_name, constraint_name in missing_shift_fks:
                batch_op.create_foreign_key(
                    constraint_name,
                    "users",
                    [column_name],
                    ["id"],
                )

    cash_columns = _columns(bind, "cash_transactions")
    missing_cash_column = "shift_id" not in cash_columns
    cash_fks = _foreign_keys(bind, "cash_transactions")
    missing_cash_fk = "fk_cash_transactions_shift_id" not in cash_fks
    if missing_cash_column or missing_cash_fk:
        with op.batch_alter_table("cash_transactions") as batch_op:
            if missing_cash_column:
                batch_op.add_column(sa.Column("shift_id", sa.Integer(), nullable=True))
            if missing_cash_fk:
                batch_op.create_foreign_key(
                    "fk_cash_transactions_shift_id",
                    "pos_shifts",
                    ["shift_id"],
                    ["id"],
                )
    if "ix_cash_transactions_shift_id" not in _indexes(bind, "cash_transactions"):
        op.create_index(
            "ix_cash_transactions_shift_id",
            "cash_transactions",
            ["shift_id"],
        )

    op.execute(
        "UPDATE pos_shifts SET opened_by_user_id = user_id "
        "WHERE opened_by_user_id IS NULL AND user_id IS NOT NULL"
    )

    op.execute(
        """
        UPDATE cash_transactions
        SET shift_id = reference_id
        WHERE shift_id IS NULL
          AND reference_type = 'pos_shift'
          AND is_voided = FALSE
          AND EXISTS (
              SELECT 1 FROM pos_shifts
              WHERE pos_shifts.id = cash_transactions.reference_id
          )
        """
    )
    # invoices.shift_id / expenses.shift_id were historically added by the
    # runtime schema repair, not by a migration, so a fresh replay reaches
    # this revision without them. Guard the backfills (idempotent migration
    # pattern) instead of dying on missing columns.
    if "shift_id" in _columns(bind, "invoices"):
        op.execute(
            """
            UPDATE cash_transactions
            SET shift_id = (
                SELECT invoices.shift_id
                FROM invoices
                WHERE invoices.id = cash_transactions.reference_id
            )
            WHERE shift_id IS NULL
              AND reference_type = 'invoice'
              AND is_voided = FALSE
            """
        )
    if "shift_id" in _columns(bind, "expenses"):
        op.execute(
            """
            UPDATE cash_transactions
            SET shift_id = (
                SELECT expenses.shift_id
                FROM expenses
                WHERE expenses.id = cash_transactions.reference_id
            )
            WHERE shift_id IS NULL
              AND reference_type = 'expense'
              AND is_voided = FALSE
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    cash_columns = _columns(bind, "cash_transactions")
    cash_indexes = _indexes(bind, "cash_transactions")
    cash_fks = _foreign_keys(bind, "cash_transactions")
    with op.batch_alter_table("cash_transactions") as batch_op:
        if "ix_cash_transactions_shift_id" in cash_indexes:
            batch_op.drop_index("ix_cash_transactions_shift_id")
        if "fk_cash_transactions_shift_id" in cash_fks:
            batch_op.drop_constraint(
                "fk_cash_transactions_shift_id", type_="foreignkey"
            )
        if "shift_id" in cash_columns:
            batch_op.drop_column("shift_id")

    shift_columns = _columns(bind, "pos_shifts")
    shift_fks = _foreign_keys(bind, "pos_shifts")
    with op.batch_alter_table("pos_shifts") as batch_op:
        for column_name, constraint_name in SHIFT_ACTOR_FKS.items():
            if constraint_name in shift_fks:
                batch_op.drop_constraint(constraint_name, type_="foreignkey")
        for column_name, _column_type in reversed(SHIFT_COLUMNS):
            if column_name in shift_columns:
                batch_op.drop_column(column_name)
