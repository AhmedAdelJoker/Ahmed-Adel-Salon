"""Converge legacy `create_all` + `alembic stamp head` databases to the models.

The migration chain already drops these retired objects in earlier revisions
(`f6a7b8c9d0e1`, `shopsingle20261`, `archdrop20261`, `droptimeoff20261`,
`f9e8d7c6b5a4`). A database created by `Base.metadata.create_all` and then
stamped at head never ran those drops, so `alembic check` reports 7 spurious
"removed" operations (DROP index/table/column).

This revision is inspect-first and a strict no-op on clean-room/CI databases.
It refuses to drop any object that still contains data rather than silently
destroying it: every retired table must be empty, and `invoices.is_closed`
may only be dropped when it never disagrees with `invoices.is_voided`.

Revision ID: driftconv202701
Revises: custtrgmn20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect, text

revision = "driftconv202701"
down_revision = "custtrgmn20261"
branch_labels = None
depends_on = None

# Retired tables already dropped by earlier migrations in the chain.
_LEGACY_TABLES = (
    "booking_audit_logs",
    "attendance_archives",
    "employee_time_off",
    "shop_settings",
)


def _has_table(bind, table_name: str) -> bool:
    return table_name in inspect(bind).get_table_names()


def _has_column(bind, table_name: str, column_name: str) -> bool:
    if not _has_table(bind, table_name):
        return False
    return column_name in {c["name"] for c in inspect(bind).get_columns(table_name)}


def _has_index(bind, table_name: str, index_name: str) -> bool:
    if not _has_table(bind, table_name):
        return False
    return index_name in {i["name"] for i in inspect(bind).get_indexes(table_name)}


def _row_count(bind, table_name: str) -> int:
    return int(bind.execute(text(f'SELECT COUNT(*) FROM "{table_name}"')).scalar() or 0)


def upgrade() -> None:
    bind = op.get_bind()

    for table_name in _LEGACY_TABLES:
        if not _has_table(bind, table_name):
            continue
        rows = _row_count(bind, table_name)
        if rows:
            raise RuntimeError(
                f"Refusing to drop retired table '{table_name}' with {rows} rows; "
                "migrate that data before converging the schema."
            )
        # Dropping the table cascades its indexes on both SQLite and PostgreSQL.
        op.drop_table(table_name)

    # Defensive: an orphaned legacy index on a surviving table.
    if _has_index(bind, "attendance_archives", "ix_attendance_archives_employee_id"):
        op.drop_index("ix_attendance_archives_employee_id", table_name="attendance_archives")
    if _has_index(bind, "employee_time_off", "ix_employee_time_off_employee_id"):
        op.drop_index("ix_employee_time_off_employee_id", table_name="employee_time_off")

    # `invoices.is_closed` was renamed to `is_voided`. A stamped create_all DB
    # can have both; drop the stale column only when the values never diverge.
    if _has_column(bind, "invoices", "is_closed"):
        if not _has_column(bind, "invoices", "is_voided"):
            raise RuntimeError(
                "Refusing to drop 'invoices.is_closed': 'invoices.is_voided' is absent."
            )
        divergent = int(
            bind.execute(
                text(
                    "SELECT COUNT(*) FROM invoices "
                    "WHERE COALESCE(is_closed, 0) != COALESCE(is_voided, 0)"
                )
            ).scalar()
            or 0
        )
        if divergent:
            raise RuntimeError(
                f"Refusing to drop 'invoices.is_closed': {divergent} rows diverge "
                "from 'invoices.is_voided'."
            )
        with op.batch_alter_table("invoices") as batch_op:
            batch_op.drop_column("is_closed")


def downgrade() -> None:
    # Restoring retired tables/columns would reintroduce the drift this
    # revision converges; earlier migrations own their retirement.
    pass
