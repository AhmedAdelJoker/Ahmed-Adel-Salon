"""Partial settlement for salary advances.

Revision ID: p0a1b2c3d4e5
Revises: 7c1d9e2a4b6f

`is_deducted` alone cannot express "partly recovered": a payslip that could
only cover part of an advance either forgave the rest or left the whole
balance pending to be deducted twice. `settled_amount` records what payslips
have taken back so far and `settled_at` stamps full settlement; the boolean
keeps its meaning (fully settled) for existing readers. Rows already marked
deducted are backfilled as fully settled.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "p0a1b2c3d4e5"
down_revision = "7c1d9e2a4b6f"
branch_labels = None
depends_on = None

TABLE = "salary_advances"
INDEX_NAME = "ix_salary_advances_employee_date_deducted"


def _column_names(bind, table_name: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE not in set(inspect(bind).get_table_names()):
        return
    columns = _column_names(bind, TABLE)
    if "settled_amount" not in columns:
        op.add_column(
            TABLE,
            sa.Column(
                "settled_amount",
                sa.Numeric(10, 2),
                nullable=False,
                server_default="0",
            ),
        )
    if "settled_at" not in columns:
        op.add_column(
            TABLE,
            sa.Column("settled_at", sa.DateTime(timezone=True), nullable=True),
        )
    # Backfill: advances already deducted were settled in full.
    op.execute(
        f"UPDATE {TABLE} SET settled_amount = amount "
        f"WHERE is_deducted AND (settled_amount IS NULL OR settled_amount < amount)"
    )
    if "updated_at" in columns:
        op.execute(
            f"UPDATE {TABLE} SET settled_at = updated_at "
            f"WHERE is_deducted AND settled_at IS NULL"
        )
    existing_indexes = {
        idx["name"] for idx in inspect(bind).get_indexes(TABLE)
    }
    if INDEX_NAME not in existing_indexes:
        op.create_index(
            INDEX_NAME,
            TABLE,
            ["employee_id", "advance_date", "is_deducted"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    if TABLE not in set(inspect(bind).get_table_names()):
        return
    existing_indexes = {
        idx["name"] for idx in inspect(bind).get_indexes(TABLE)
    }
    if INDEX_NAME in existing_indexes:
        op.drop_index(INDEX_NAME, table_name=TABLE)
    columns = _column_names(bind, TABLE)
    with op.batch_alter_table(TABLE) as batch_op:
        if "settled_at" in columns:
            batch_op.drop_column("settled_at")
        if "settled_amount" in columns:
            batch_op.drop_column("settled_amount")
