"""Enforce the settings singletons in the database (CHECK id = 1).

Revision ID: b1c2d3e4f5a6
Revises: m1a2b3c4d5e6

`business_settings` and `shop_settings` are each exactly one row by design;
every reader does `.first()`. Nothing in the schema prevented a second row,
which would make behavior depend on storage order. The models carry the same
constraint; creation sites pin id=1 explicitly.
"""

from alembic import op
from sqlalchemy import inspect

revision = "b1c2d3e4f5a6"
down_revision = "m1a2b3c4d5e6"
branch_labels = None
depends_on = None

_CHECKS = (
    ("business_settings", "ck_business_settings_singleton"),
    ("shop_settings", "ck_shop_settings_singleton"),
)


def _existing_checks(bind, table: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_check_constraints(table)}


def _table_exists(bind, table: str) -> bool:
    return table in inspect(bind).get_table_names()


def upgrade() -> None:
    # Guarded: c9fe786b61e8 creates tables from current model metadata, which
    # already carries these CHECKs — a blind re-create fails on PostgreSQL
    # with DuplicateObject (SQLite's batch rebuild silently dedupes).
    # shop_settings may legitimately be absent on fresh installs (dropped by
    # shopsingle20261); inspecting a missing table raises NoSuchTableError.
    bind = op.get_bind()
    for table, name in _CHECKS:
        if not _table_exists(bind, table):
            continue
        if name in _existing_checks(bind, table):
            continue
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.create_check_constraint(name, "id = 1")


def downgrade() -> None:
    bind = op.get_bind()
    for table, name in _CHECKS:
        if not _table_exists(bind, table):
            continue
        if name not in _existing_checks(bind, table):
            continue
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.drop_constraint(name, type_="check")
