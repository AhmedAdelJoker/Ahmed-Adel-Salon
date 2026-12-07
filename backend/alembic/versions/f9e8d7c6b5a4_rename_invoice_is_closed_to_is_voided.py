"""Rename invoices.is_closed to invoices.is_voided.

Revision ID: f9e8d7c6b5a4
Revises: f6a7b8c9d0e1

`is_closed` was the void flag (set when an approved adjustment voids an
invoice), not "paid" -- every report in the codebase already had to carry
a comment saying so, and new readers kept guessing wrong. The column is
renamed to say what it means; the two composite ledger indexes are
recreated under voided names to match the model. Data is untouched: this
is a column rename, not a new column.

Idempotent by inspection: if `runtime_schema` already renamed the column
on an unmigrated database, or the column is already called `is_voided`,
the rename step is skipped. `closed_at` / `closed_by_user_id` keep their
historical names (they stamp the same voiding).
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "f9e8d7c6b5a4"
down_revision = "f6a7b8c9d0e1"
branch_labels = None
depends_on = None

_OLD_INDEXES = (
    "ix_invoices_draft_closed_created",
    "ix_invoices_barber_draft_closed_created",
    "ix_invoices_is_closed",
)

_NEW_INDEXES = (
    "CREATE INDEX ix_invoices_draft_voided_created ON invoices (is_draft, is_voided, created_at)",
    "CREATE INDEX ix_invoices_barber_draft_voided_created ON invoices (barber_id, is_draft, is_voided, created_at)",
    "CREATE INDEX ix_invoices_is_voided ON invoices (is_voided)",
)

_OLD_INDEX_DDL = (
    "CREATE INDEX ix_invoices_draft_closed_created ON invoices (is_draft, is_closed, created_at)",
    "CREATE INDEX ix_invoices_barber_draft_closed_created ON invoices (barber_id, is_draft, is_closed, created_at)",
    "CREATE INDEX ix_invoices_is_closed ON invoices (is_closed)",
)


def _column_names(bind) -> set[str]:
    return {c["name"] for c in inspect(bind).get_columns("invoices")}


def upgrade() -> None:
    bind = op.get_bind()
    columns = _column_names(bind)
    if "is_closed" in columns and "is_voided" not in columns:
        # RENAME COLUMN is supported by both SQLite (>= 3.25) and
        # PostgreSQL, and carries indexes/constraints with it.
        op.execute("ALTER TABLE invoices RENAME COLUMN is_closed TO is_voided")
    for name in _OLD_INDEXES:
        op.execute(f"DROP INDEX IF EXISTS {name}")
    existing = {i["name"] for i in inspect(bind).get_indexes("invoices")}
    for name, ddl in zip(
        (
            "ix_invoices_draft_voided_created",
            "ix_invoices_barber_draft_voided_created",
            "ix_invoices_is_voided",
        ),
        _NEW_INDEXES,
    ):
        if name not in existing:
            op.execute(ddl)


def downgrade() -> None:
    bind = op.get_bind()
    for name in (
        "ix_invoices_draft_voided_created",
        "ix_invoices_barber_draft_voided_created",
        "ix_invoices_is_voided",
    ):
        op.execute(f"DROP INDEX IF EXISTS {name}")
    columns = _column_names(bind)
    if "is_voided" in columns and "is_closed" not in columns:
        op.execute("ALTER TABLE invoices RENAME COLUMN is_voided TO is_closed")
    existing = {i["name"] for i in inspect(bind).get_indexes("invoices")}
    for name, ddl in zip(_OLD_INDEXES, _OLD_INDEX_DDL):
        if name not in existing:
            op.execute(ddl)
