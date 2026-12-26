"""Payroll period locks (compliance close).

Revision ID: paylock20261
Revises: finroll20261

One row per sealed payroll period. While the row exists the payroll API
refuses every money-moving change inside that period (calculate, pay,
edit beyond notes, audit, cancel, advances); unlocking is owner/admin
only and audited. Guarded like the Phase-0 integrity migration: re-runs
on partially migrated databases are safe.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "paylock20261"
down_revision = "finroll20261"
branch_labels = None
depends_on = None

TABLE = "payroll_period_locks"


def _table_names(bind) -> set[str]:
    return set(inspect(bind).get_table_names())


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE in _table_names(bind):
        return

    op.create_table(
        TABLE,
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("period_year", sa.Integer(), nullable=False),
        sa.Column("period_month", sa.Integer(), nullable=False),
        sa.Column("locked_by_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("locked_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("reason", sa.String(length=500), nullable=True),
        sa.UniqueConstraint("period_year", "period_month", name="uq_payroll_period_locks_period"),
        sa.CheckConstraint("period_month BETWEEN 1 AND 12", name="ck_payroll_period_locks_month"),
    )
    op.create_index("ix_payroll_period_locks_period", TABLE, ["period_year", "period_month"])
    op.create_index("ix_payroll_period_locks_locked_by_id", TABLE, ["locked_by_id"])


def downgrade() -> None:
    bind = op.get_bind()
    if TABLE not in _table_names(bind):
        return
    op.drop_index("ix_payroll_period_locks_locked_by_id", table_name=TABLE)
    op.drop_index("ix_payroll_period_locks_period", table_name=TABLE)
    op.drop_table(TABLE)
