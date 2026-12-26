"""Report-shaped indexes for the finance pages.

Revision ID: p1a2b3c4d5e6
Revises: a9b8c7d6e5f4

The six-page audit (Phase 1) found the hot report queries filtering on
column combinations the existing single-column indexes cannot serve
(equality flags first, then the date range). Each index below mirrors a
declared model index; creation is guarded by an inspector check so
create_all databases and partially migrated ones skip what they have.

* invoices(is_draft, is_closed, created_at) — every ledger aggregate.
* invoices(barber_id, is_draft, is_closed, created_at) — per-barber cuts.
* expenses(status, business_date) — approved spend by salon day.
* cash_transactions(is_voided, transaction_date) — cash reconciliation.
* payroll_records(period_year, period_month, status) — archive/period cuts.
* salary_advances(is_deducted, advance_date) — insights aging scan.
* report_schedules(is_active, next_run_at) — the due-schedule poll.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "p1a2b3c4d5e6"
down_revision = "a9b8c7d6e5f4"
branch_labels = None
depends_on = None

INDEXES = (
    ("ix_invoices_draft_closed_created", "invoices", ("is_draft", "is_closed", "created_at")),
    (
        "ix_invoices_barber_draft_closed_created",
        "invoices",
        ("barber_id", "is_draft", "is_closed", "created_at"),
    ),
    ("ix_expenses_status_business_date", "expenses", ("status", "business_date")),
    (
        "ix_cash_transactions_voided_date",
        "cash_transactions",
        ("is_voided", "transaction_date"),
    ),
    (
        "ix_payroll_period_status",
        "payroll_records",
        ("period_year", "period_month", "status"),
    ),
    (
        "ix_salary_advances_deducted_date",
        "salary_advances",
        ("is_deducted", "advance_date"),
    ),
    (
        "ix_report_schedules_active_next",
        "report_schedules",
        ("is_active", "next_run_at"),
    ),
)


def _existing_indexes(bind, table_name: str) -> set[str]:
    return {idx["name"] for idx in inspect(bind).get_indexes(table_name)}


def _columns(bind, table_name: str) -> set[str]:
    return {col["name"] for col in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())
    for name, table, columns in INDEXES:
        if table not in tables:
            continue
        if not set(columns) <= _columns(bind, table):
            continue
        if name in _existing_indexes(bind, table):
            continue
        op.create_index(name, table, list(columns))


def downgrade() -> None:
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())
    for name, table, _columns_ in INDEXES:
        if table not in tables:
            continue
        if name in _existing_indexes(bind, table):
            op.drop_index(name, table_name=table)
