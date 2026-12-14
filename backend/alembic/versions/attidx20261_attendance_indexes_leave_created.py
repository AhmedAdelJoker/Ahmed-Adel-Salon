"""Attendance read indexes + leave_requests.created_at Date -> DateTime.

* `ix_presence_created` on `employee_presence_logs(created_at)`: every
  history / analytics / month-register read filters a created_at range;
  only the composite (employee_id, created_at) index existed, which cannot
  serve a pure date-range scan.
* `ix_penalties_date` on `attendance_penalties(date)`: penalty reports
  filter by date range without an employee, which the
  (employee_id, date, source) composite cannot serve either.
* `leave_requests.created_at` was a Date, so same-day requests ordered
  randomly under `created_at DESC`. Becomes a real timestamp; existing
  date strings midnight-convert on both SQLite (batch recreate) and
  PostgreSQL (CAST ... USING).

Guarded/idempotent on purpose: c9fe786b61e8 creates these tables from the
live models (`table.create(checkfirst=True)`), so on a fresh replay the
indexes and the DateTime column already exist by the time this runs —
and on an older migrated database they do not. Both paths must succeed.

Revision ID: attidx20261
Revises: onbd20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "attidx20261"
down_revision = "onbd20261"
branch_labels = None
depends_on = None


def _has_index(bind, table_name: str, index_name: str) -> bool:
    return index_name in {
        index["name"] for index in inspect(bind).get_indexes(table_name)
    }


def _create_index(bind, index_name: str, table_name: str, columns) -> None:
    if not _has_index(bind, table_name, index_name):
        op.create_index(index_name, table_name, columns, unique=False)


def _drop_index(bind, index_name: str, table_name: str) -> None:
    if _has_index(bind, table_name, index_name):
        op.drop_index(index_name, table_name=table_name)


def _created_at_is_datetime(bind) -> bool:
    # NB: DateTime subclasses Date in SQLAlchemy — test DateTime first.
    for column in inspect(bind).get_columns("leave_requests"):
        if column["name"] == "created_at":
            return isinstance(column["type"], sa.DateTime)
    return False


def _set_created_at_type(bind, *, to_datetime: bool) -> None:
    if _created_at_is_datetime(bind) == to_datetime:
        return
    new_type = sa.DateTime(timezone=True) if to_datetime else sa.Date()
    old_type = sa.Date() if to_datetime else sa.DateTime(timezone=True)
    if bind.dialect.name == "postgresql":
        op.alter_column(
            "leave_requests",
            "created_at",
            type_=new_type,
            existing_type=old_type,
            existing_nullable=False,
            postgresql_using=(
                "CAST(created_at AS timestamp with time zone)"
                if to_datetime
                else "CAST(created_at AS date)"
            ),
        )
    else:
        with op.batch_alter_table("leave_requests") as batch_op:
            batch_op.alter_column(
                "created_at",
                type_=new_type,
                existing_type=old_type,
                existing_nullable=False,
            )


def upgrade() -> None:
    bind = op.get_bind()
    _create_index(bind, "ix_presence_created", "employee_presence_logs", ["created_at"])
    _create_index(bind, "ix_penalties_date", "attendance_penalties", ["date"])
    _set_created_at_type(bind, to_datetime=True)


def downgrade() -> None:
    bind = op.get_bind()
    _set_created_at_type(bind, to_datetime=False)
    _drop_index(bind, "ix_penalties_date", "attendance_penalties")
    _drop_index(bind, "ix_presence_created", "employee_presence_logs")
