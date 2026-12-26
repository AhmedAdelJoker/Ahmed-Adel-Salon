"""Payroll analytics roll-ups: monthly summary + employee yearly earnings.

Revision ID: payrollmv20261
Revises: phase6fin20261

The archive/insights screens recompute the same period aggregates on every
request. These two roll-ups capture them once, behind stable names the API
reads (`mv_monthly_payroll_summary`, `mv_employee_yearly_earnings`):

- PostgreSQL: true MATERIALIZED VIEWs (refreshed by
  `POST /payroll/analytics/refresh`), each with a unique index so a future
  CONCURRENTLY refresh stays possible.
- SQLite/other dialects: plain VIEWs with identical names and columns —
  always live, nothing to refresh. The service layer reads through the same
  names either way and falls back to computing the aggregates live when a
  database has not run this migration at all.

Money contract matches /summary and /insights: cancelled records count in
`total_records` but never in any money figure. CASE expressions (not the
PostgreSQL-only FILTER clause) keep the SQL valid on both dialects.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "payrollmv20261"
down_revision = "phase6fin20261"
branch_labels = None
depends_on = None

MONTHLY_VIEW = "mv_monthly_payroll_summary"
YEARLY_VIEW = "mv_employee_yearly_earnings"

MONTHLY_SQL = """
SELECT
    period_year,
    period_month,
    COUNT(*) AS total_records,
    SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
    SUM(CASE WHEN status = 'paid' THEN net_salary ELSE 0 END) AS paid_total,
    SUM(CASE WHEN status <> 'cancelled' THEN net_salary ELSE 0 END) AS active_net_total,
    AVG(CASE WHEN status <> 'cancelled' THEN net_salary END) AS average_net
FROM payroll_records
GROUP BY period_year, period_month
"""

YEARLY_SQL = """
SELECT
    employee_id,
    period_year,
    COUNT(*) AS total_records,
    SUM(base_salary) AS total_base,
    SUM(commission_amount) AS total_commission,
    SUM(bonus_amount) AS total_bonus,
    SUM(CASE WHEN status = 'paid' THEN net_salary ELSE 0 END) AS paid_total,
    SUM(CASE WHEN status <> 'cancelled' THEN net_salary ELSE 0 END) AS active_net_total
FROM payroll_records
WHERE status <> 'cancelled'
GROUP BY employee_id, period_year
"""


def _existing_views(bind) -> set[str]:
    names = set(inspect(bind).get_view_names())
    if bind.dialect.name == "postgresql":
        # Materialized views are not listed by get_view_names on every
        # SQLAlchemy version; ask the catalog directly.
        rows = bind.execute(
            sa.text("SELECT matviewname FROM pg_matviews WHERE schemaname = current_schema()")
        ).fetchall()
        names.update(row[0] for row in rows)
    return names


def upgrade() -> None:
    bind = op.get_bind()
    if "payroll_records" not in set(inspect(bind).get_table_names()):
        return

    existing = _existing_views(bind)
    is_postgres = bind.dialect.name == "postgresql"

    if MONTHLY_VIEW not in existing:
        if is_postgres:
            op.execute(f"CREATE MATERIALIZED VIEW {MONTHLY_VIEW} AS {MONTHLY_SQL}")
            op.execute(
                f"CREATE UNIQUE INDEX uq_{MONTHLY_VIEW}_period "
                f"ON {MONTHLY_VIEW} (period_year, period_month)"
            )
        else:
            op.execute(f"CREATE VIEW {MONTHLY_VIEW} AS {MONTHLY_SQL}")

    if YEARLY_VIEW not in existing:
        if is_postgres:
            op.execute(f"CREATE MATERIALIZED VIEW {YEARLY_VIEW} AS {YEARLY_SQL}")
            op.execute(
                f"CREATE UNIQUE INDEX uq_{YEARLY_VIEW}_employee_year "
                f"ON {YEARLY_VIEW} (employee_id, period_year)"
            )
        else:
            op.execute(f"CREATE VIEW {YEARLY_VIEW} AS {YEARLY_SQL}")


def downgrade() -> None:
    bind = op.get_bind()
    existing = _existing_views(bind)
    is_postgres = bind.dialect.name == "postgresql"

    for view in (YEARLY_VIEW, MONTHLY_VIEW):
        if view not in existing:
            continue
        if is_postgres:
            op.execute(f"DROP MATERIALIZED VIEW IF EXISTS {view}")
        else:
            op.execute(f"DROP VIEW IF EXISTS {view}")
