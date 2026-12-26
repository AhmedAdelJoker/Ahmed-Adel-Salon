"""`updated_at` for customers, invoices, service_sessions, walk_in_queue.

Revision ID: f9f1d5e6b7c2
Revises: e9f1d5e6b7c2

Those four tables tracked creation but not the last modification, so
"when did this change?" depended on audit logs existing. The column is
nullable (existing rows predate it) with `onupdate=func.now()` in the
models, matching `appointments.updated_at`.

The server default is set on PostgreSQL only. SQLite refuses
`ADD COLUMN ... DEFAULT CURRENT_TIMESTAMP` on a populated table ("Cannot
add a column with non-constant default"), which is exactly the production
shape, so on SQLite the column arrives without a database default and the
models' `server_default` applies to `create_all` databases. Existing rows
are backfilled from their own `created_at` -- the closest honest value --
rather than the migration time.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "f9f1d5e6b7c2"
down_revision = "e9f1d5e6b7c2"
branch_labels = None
depends_on = None

TABLES = ("customers", "invoices", "service_sessions", "walk_in_queue")


def _column_names(bind, table_name: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    table_names = set(inspect(bind).get_table_names())
    for table_name in TABLES:
        if table_name not in table_names:
            continue
        columns = _column_names(bind, table_name)
        if "updated_at" not in columns:
            op.add_column(
                table_name,
                sa.Column(
                    "updated_at",
                    sa.DateTime(timezone=True),
                    nullable=True,
                ),
            )
            columns = columns | {"updated_at"}
        if bind.dialect.name == "postgresql":
            op.alter_column(
                table_name,
                "updated_at",
                server_default=sa.func.now(),
            )
        if "created_at" in columns:
            op.execute(
                f"UPDATE {table_name} SET updated_at = created_at "
                f"WHERE updated_at IS NULL"
            )


def downgrade() -> None:
    bind = op.get_bind()
    table_names = set(inspect(bind).get_table_names())
    for table_name in TABLES:
        if table_name not in table_names:
            continue
        if "updated_at" in _column_names(bind, table_name):
            with op.batch_alter_table(table_name) as batch_op:
                batch_op.drop_column("updated_at")
