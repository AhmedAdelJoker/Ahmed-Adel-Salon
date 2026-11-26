"""Restore indexes used by the daily-summary page that exist in migrated
databases but are absent from the ORM models.

Alembic `check` reports these as "removed index" because they were created by
earlier migrations but never declared in the model files. Declaring them in the
models (see backend/app/models/{pos_shift,invoice,expense}.py) stops autogenerate
from emitting `drop_index`; this migration adds them to databases that were
upgraded before the model declarations existed.

Covered indexes (all confirmed in use by the daily-summary endpoint's EXPLAIN
QUERY PLAN on a real backup database):
  pos_shifts   : ix_pos_shifts_opened_at
  invoices     : ix_invoices_draft_created, ix_invoices_customer_created,
                 ix_invoices_customer
  expenses     : ix_expenses_created_at, ix_expenses_category_created_at,
                 ix_expenses_payment_method, ix_expenses_status
  (expenses.ix_expenses_expense_date is already declared via Column.index=True)
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "x9z8y7w6v5u4"
down_revision = "a1b2c3d4e5f6"
branch_labels = None
depends_on = None


def _index_exists(bind, table_name: str, index_name: str) -> bool:
    return index_name in {ix["name"] for ix in inspect(bind).get_indexes(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    if not _index_exists(bind, "pos_shifts", "ix_pos_shifts_opened_at"):
        op.create_index("ix_pos_shifts_opened_at", "pos_shifts", ["opened_at"])
    if not _index_exists(bind, "invoices", "ix_invoices_draft_created"):
        op.create_index("ix_invoices_draft_created", "invoices", ["is_draft", "created_at"])
    if not _index_exists(bind, "invoices", "ix_invoices_customer_created"):
        op.create_index("ix_invoices_customer_created", "invoices", ["customer_id", "created_at"])
    if not _index_exists(bind, "invoices", "ix_invoices_customer"):
        op.create_index("ix_invoices_customer", "invoices", ["customer_id"])
    if not _index_exists(bind, "expenses", "ix_expenses_created_at"):
        op.create_index("ix_expenses_created_at", "expenses", ["created_at"])
    if not _index_exists(bind, "expenses", "ix_expenses_category_created_at"):
        op.create_index("ix_expenses_category_created_at", "expenses", ["category", "created_at"])
    if not _index_exists(bind, "expenses", "ix_expenses_payment_method"):
        op.create_index("ix_expenses_payment_method", "expenses", ["payment_method"])
    if not _index_exists(bind, "expenses", "ix_expenses_status"):
        op.create_index("ix_expenses_status", "expenses", ["status"])


def downgrade() -> None:
    bind = op.get_bind()
    if _index_exists(bind, "expenses", "ix_expenses_status"):
        op.drop_index("ix_expenses_status", table_name="expenses")
    if _index_exists(bind, "expenses", "ix_expenses_payment_method"):
        op.drop_index("ix_expenses_payment_method", table_name="expenses")
    if _index_exists(bind, "expenses", "ix_expenses_category_created_at"):
        op.drop_index("ix_expenses_category_created_at", table_name="expenses")
    if _index_exists(bind, "expenses", "ix_expenses_created_at"):
        op.drop_index("ix_expenses_created_at", table_name="expenses")
    if _index_exists(bind, "invoices", "ix_invoices_customer"):
        op.drop_index("ix_invoices_customer", table_name="invoices")
    if _index_exists(bind, "invoices", "ix_invoices_customer_created"):
        op.drop_index("ix_invoices_customer_created", table_name="invoices")
    if _index_exists(bind, "invoices", "ix_invoices_draft_created"):
        op.drop_index("ix_invoices_draft_created", table_name="invoices")
    if _index_exists(bind, "pos_shifts", "ix_pos_shifts_opened_at"):
        op.drop_index("ix_pos_shifts_opened_at", table_name="pos_shifts")
