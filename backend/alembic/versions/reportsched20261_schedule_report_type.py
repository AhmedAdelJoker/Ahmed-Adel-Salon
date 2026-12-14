"""Report schedules: report_type + export_params for payroll archive exports.

Revision ID: reportsched20261
Revises: b7c2e9a4f1d3

Existing rows are financial summaries; the new columns default to that
type with no params, so the scheduler's behaviour is unchanged until a
payroll_archive schedule is created from the archive export builder.
Guarded: re-runs on partially migrated databases are safe.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "reportsched20261"
down_revision = "b7c2e9a4f1d3"
branch_labels = None
depends_on = None

TABLE = "report_schedules"


def _column_names(bind, table_name: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE not in set(inspect(bind).get_table_names()):
        return
    columns = _column_names(bind, TABLE)
    if "report_type" not in columns:
        op.add_column(
            TABLE,
            sa.Column("report_type", sa.String(length=20), nullable=False, server_default="financial_summary"),
        )
    if "export_params" not in columns:
        op.add_column(TABLE, sa.Column("export_params", sa.Text(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    if TABLE not in set(inspect(bind).get_table_names()):
        return
    columns = _column_names(bind, TABLE)
    if bind.dialect.name == "postgresql":
        if "export_params" in columns:
            op.drop_column(TABLE, "export_params")
        if "report_type" in columns:
            op.drop_column(TABLE, "report_type")
    else:
        with op.batch_alter_table(TABLE) as batch_op:
            if "export_params" in columns:
                batch_op.drop_column("export_params")
            if "report_type" in columns:
                batch_op.drop_column("report_type")
