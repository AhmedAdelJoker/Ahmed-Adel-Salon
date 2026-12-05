"""Expense data-model hardening for the daily-summary page (W2 of the
backend review).

Changes, all backward compatible on existing rows:
  1. Add `expenses.business_date` (DATE, nullable, indexed) — the calendar day
     the expense belongs to. Reports filter on this instead of the UTC
     `expense_date` instant, so a midnight row can no longer slip into the
     previous day under a negative-offset timezone.
  2. Alter `expenses.amount` from Float to Numeric(12, 2) — money should not
     be approximate. All other money columns in the project are Numeric.
  3. Backfill `business_date = DATE(expense_date)` so existing rows keep
     belonging to the day they were written on.

See: backend/app/core/invoice_totals.py (unified invoice totals),
     backend/app/models/expense.py, backend/app/schemas/expense.py,
     backend/app/api/v1/endpoints/{expenses,pos_shifts}.py
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "y8x7w6v5u4t3"
down_revision = "x9z8y7w6v5u4"
branch_labels = None
depends_on = None


def _has_column(bind, table_name: str, column_name: str) -> bool:
    return column_name in {c["name"] for c in inspect(bind).get_columns(table_name)}


def _has_index(bind, table_name: str, index_name: str) -> bool:
    return index_name in {i["name"] for i in inspect(bind).get_indexes(table_name)}


def _column_type(bind, table_name: str, column_name: str):
    for c in inspect(bind).get_columns(table_name):
        if c["name"] == column_name:
            return c["type"]
    return None


def upgrade() -> None:
    bind = op.get_bind()

    # 1. Add business_date if missing.
    if not _has_column(bind, "expenses", "business_date"):
        op.add_column(
            "expenses",
            sa.Column("business_date", sa.Date(), nullable=True),
        )
    if not _has_index(bind, "expenses", "ix_expenses_business_date"):
        op.create_index("ix_expenses_business_date", "expenses", ["business_date"])

    # 2. Alter amount from Float to Numeric(12, 2) if it's still Float.
    col_type = _column_type(bind, "expenses", "amount")
    if col_type is not None and isinstance(col_type, sa.Float):
        # SQLite needs a batch alter for column type changes.
        with op.batch_alter_table("expenses") as batch_op:
            batch_op.alter_column(
                "amount",
                existing_type=sa.Float(),
                type_=sa.Numeric(12, 2),
                existing_nullable=False,
                postgresql_using="amount::numeric(12,2)",
            )

    # 3. Backfill business_date from expense_date for rows that lack it.
    op.execute(
        "UPDATE expenses SET business_date = DATE(expense_date) "
        "WHERE business_date IS NULL AND expense_date IS NOT NULL"
    )


def downgrade() -> None:
    bind = op.get_bind()
    with op.batch_alter_table("expenses") as batch_op:
        batch_op.drop_index("ix_expenses_business_date")
        batch_op.drop_column("business_date")
