"""P1-4: link expenses to their shift drawer + cash_transactions row.

Adds `expenses.shift_id` (FK pos_shifts.id) and
`expenses.cash_transaction_id` (FK cash_transactions.id), both nullable.
Backfills `cash_transaction_id` from existing
cash_transactions(reference_type='expense', reference_id=expense.id,
type='expense_payment', is_voided=0). `shift_id` cannot be inferred for
historical rows and is left NULL.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "v3d4e5f6a7b8"
down_revision = "w2c3d4e5f6a7"
branch_labels = None
depends_on = None


def _has_column(bind, table_name: str, column_name: str) -> bool:
    return column_name in {c["name"] for c in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()

    if not _has_column(bind, "expenses", "shift_id"):
        op.add_column("expenses", sa.Column("shift_id", sa.Integer(), nullable=True))
        op.create_foreign_key("fk_expenses_shift_id", "expenses", "pos_shifts", ["shift_id"], ["id"])
        op.create_index("ix_expenses_shift_id", "expenses", ["shift_id"])

    if not _has_column(bind, "expenses", "cash_transaction_id"):
        op.add_column("expenses", sa.Column("cash_transaction_id", sa.Integer(), nullable=True))
        op.create_foreign_key("fk_expenses_cash_transaction_id", "expenses", "cash_transactions", ["cash_transaction_id"], ["id"])
        op.create_index("ix_expenses_cash_transaction_id", "expenses", ["cash_transaction_id"])

    # Backfill cash_transaction_id from the existing cashbox linkage.
    op.execute(
        """
        UPDATE expenses
        SET cash_transaction_id = (
            SELECT ct.id FROM cash_transactions ct
            WHERE ct.reference_type = 'expense'
              AND ct.reference_id = expenses.id
              AND ct.type = 'expense_payment'
              AND ct.is_voided = 0
            ORDER BY ct.id ASC
            LIMIT 1
        )
        WHERE cash_transaction_id IS NULL
        """
    )


def downgrade() -> None:
    bind = op.get_bind()
    if _has_column(bind, "expenses", "cash_transaction_id"):
        op.drop_index("ix_expenses_cash_transaction_id", table_name="expenses")
        op.drop_constraint("fk_expenses_cash_transaction_id", "expenses", type_="foreignkey")
        op.drop_column("expenses", "cash_transaction_id")
    if _has_column(bind, "expenses", "shift_id"):
        op.drop_index("ix_expenses_shift_id", table_name="expenses")
        op.drop_constraint("fk_expenses_shift_id", "expenses", type_="foreignkey")
        op.drop_column("expenses", "shift_id")
