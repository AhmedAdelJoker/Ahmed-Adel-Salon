"""Optimistic-locking columns for services and service categories.

Adds ``updated_at``/``version`` to ``services`` and ``service_categories``,
mirroring products/offers (migration invint20261). The staff update
endpoints accept the version the client read and reject a stale one with
409 instead of silently overwriting a concurrent edit; the counter still
advances on version-less legacy calls.

Inspect-first and idempotent. ``updated_at`` is added without a server
default because SQLite refuses ADD COLUMN ... DEFAULT CURRENT_TIMESTAMP on
a populated table; existing rows are backfilled from ``created_at`` and
the ORM onupdate maintains the column afterwards.

Revision ID: svcver20261
Revises: invint20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "svcver20261"
down_revision = "invint20261"
branch_labels = None
depends_on = None


def _bind():
    return op.get_bind()


def _columns(table):
    return {c["name"] for c in inspect(_bind()).get_columns(table)}


def _add_audit_columns(table):
    bind = _bind()
    existing = _columns(table)
    if "updated_at" not in existing:
        op.add_column(
            table,
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
    if "version" not in existing:
        op.add_column(
            table,
            sa.Column(
                "version", sa.Integer(), nullable=False, server_default=sa.text("1")
            ),
        )
    if "created_at" in _columns(table):
        bind.execute(
            sa.text(
                f"UPDATE {table} SET updated_at = created_at "
                "WHERE updated_at IS NULL"
            )
        )
    bind.execute(sa.text(f"UPDATE {table} SET version = 1 WHERE version IS NULL"))


def upgrade() -> None:
    tables = set(inspect(_bind()).get_table_names())
    for table in ("services", "service_categories"):
        if table in tables:
            _add_audit_columns(table)


def downgrade() -> None:
    tables = set(inspect(_bind()).get_table_names())
    for table in ("services", "service_categories"):
        if table not in tables:
            continue
        for column in ("version", "updated_at"):
            if column in _columns(table):
                op.drop_column(table, column)
