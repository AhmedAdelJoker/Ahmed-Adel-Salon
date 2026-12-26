"""Phase 3: expense budgets + recurring expense templates.

Revision ID: f4a5b6c7d8e9
Revises: f5a6b7c8d9e0

Two additive tables, both guarded by inspector checks so a
`create_all`-built database (which already has them from the models)
skips cleanly:

- `expense_budgets` — one monthly limit per expense category.
- `expense_recurring_templates` — repeating expenses materialised by
  the scheduler / manual generate action into normal Expense rows.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "f4a5b6c7d8e9"
down_revision = "f5a6b7c8d9e0"
branch_labels = None
depends_on = None


def _table_names(bind) -> set[str]:
    return set(inspect(bind).get_table_names())


def upgrade() -> None:
    bind = op.get_bind()
    tables = _table_names(bind)

    if "expense_budgets" not in tables:
        op.create_table(
            "expense_budgets",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("category", sa.String(length=100), nullable=False),
            sa.Column("monthly_amount", sa.Numeric(12, 2), nullable=False),
            sa.Column("created_by_user_id", sa.Integer(), nullable=True),
            sa.Column("updated_by_user_id", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.CheckConstraint("monthly_amount > 0", name="ck_expense_budgets_amount_positive"),
            sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"]),
            sa.ForeignKeyConstraint(["updated_by_user_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("category"),
        )
        op.create_index("ix_expense_budgets_category", "expense_budgets", ["category"])
        print("+ expense_budgets")

    if "expense_recurring_templates" not in tables:
        op.create_table(
            "expense_recurring_templates",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("amount", sa.Numeric(12, 2), nullable=False),
            sa.Column("category", sa.String(length=100), nullable=False),
            sa.Column("description", sa.String(length=500), nullable=True),
            sa.Column("recipient_name", sa.String(length=255), nullable=True),
            sa.Column("payment_method", sa.String(length=50), nullable=False),
            sa.Column("frequency", sa.String(length=10), nullable=False),
            sa.Column("day_of_month", sa.Integer(), nullable=True),
            sa.Column("weekday", sa.Integer(), nullable=True),
            sa.Column("start_date", sa.Date(), nullable=False),
            sa.Column("end_date", sa.Date(), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False),
            sa.Column("last_generated_date", sa.Date(), nullable=True),
            sa.Column("created_by_user_id", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.CheckConstraint("amount > 0", name="ck_recurring_amount_positive"),
            sa.CheckConstraint("frequency IN ('weekly', 'monthly')", name="ck_recurring_frequency"),
            sa.CheckConstraint(
                "day_of_month IS NULL OR day_of_month BETWEEN 1 AND 28",
                name="ck_recurring_day_of_month",
            ),
            sa.CheckConstraint(
                "weekday IS NULL OR weekday BETWEEN 0 AND 6", name="ck_recurring_weekday"
            ),
            sa.CheckConstraint(
                "lower(payment_method) IN ('cash', 'card', 'wallet', 'bank_transfer')",
                name="ck_recurring_payment_method",
            ),
            sa.CheckConstraint(
                "end_date IS NULL OR end_date >= start_date", name="ck_recurring_date_range"
            ),
            sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index(
            "ix_expense_recurring_templates_category",
            "expense_recurring_templates",
            ["category"],
        )
        op.create_index(
            "ix_expense_recurring_templates_is_active",
            "expense_recurring_templates",
            ["is_active"],
        )
        print("+ expense_recurring_templates")


def downgrade() -> None:
    bind = op.get_bind()
    tables = _table_names(bind)
    if "expense_recurring_templates" in tables:
        op.drop_table("expense_recurring_templates")
    if "expense_budgets" in tables:
        op.drop_table("expense_budgets")
