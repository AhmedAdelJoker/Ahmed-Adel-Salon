"""Reconcile index drift between models and migrated databases.

Revision ID: 7c8d9e0f1a2b
Revises: f9e8d7c6b5a4

Part of the 2026-12 `alembic check` cleanup. Two kinds of drift, both
resolved without touching data:

  * Exact duplicate indexes that earlier migrations created under
    different names than the models declare (same columns, same order):
    `ix_activity_created_action`, `ix_activity_logs_created_at` and
    `ix_activity_logs_user_id_created_at` duplicate activity-log indexes
    the model already declares; `ix_customers_created` duplicates the
    `created_at` index; `ix_appointments_customer` is a subset of
    `ix_appointments_customer_date` and `ix_appointments_time` served no
    query shape the composites do not. The model side was aligned in the
    same change (single-column `index=True` removed where a composite
    leads with the column; genuinely distinct indexes declared).
  * `expense_budgets.category` is declared unique in the model ("one row
    per category") but the migrated index is non-unique. The table is
    empty at migration time in practice; the index is recreated unique.
    Downgrade restores the non-unique index.
"""

from alembic import op

revision = "7c8d9e0f1a2b"
down_revision = "f9e8d7c6b5a4"
branch_labels = None
depends_on = None

_DROPPED_INDEXES = (
    "ix_activity_created_action",
    "ix_activity_logs_created_at",
    "ix_activity_logs_user_id_created_at",
    "ix_appointments_customer",
    "ix_appointments_time",
    "ix_customers_created",
)

_DROPPED_DDL = (
    "CREATE INDEX ix_activity_created_action ON activity_logs (created_at, action)",
    "CREATE INDEX ix_activity_logs_created_at ON activity_logs (created_at)",
    "CREATE INDEX ix_activity_logs_user_id_created_at ON activity_logs (user_id, created_at)",
    "CREATE INDEX ix_appointments_customer ON appointments (customer_id)",
    "CREATE INDEX ix_appointments_time ON appointments (appointment_time)",
    "CREATE INDEX ix_customers_created ON customers (created_at)",
)


def upgrade() -> None:
    for name in _DROPPED_INDEXES:
        op.execute(f"DROP INDEX IF EXISTS {name}")
    op.execute("DROP INDEX IF EXISTS ix_expense_budgets_category")
    op.execute(
        "CREATE UNIQUE INDEX ix_expense_budgets_category "
        "ON expense_budgets (category)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_expense_budgets_category")
    op.execute(
        "CREATE INDEX ix_expense_budgets_category ON expense_budgets (category)"
    )
    for ddl in _DROPPED_DDL:
        op.execute(ddl)
