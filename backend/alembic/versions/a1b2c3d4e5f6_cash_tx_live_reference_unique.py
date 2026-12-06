"""Unique live cash-transaction reference guard.

Revision ID: a1b2c3d4e5f6
Revises: d4e6f8a2b1c3
Create Date: 2026-11-21

`find_existing_cash_transaction()` asks for one non-voided movement per
(reference_type, reference_id, type[, reference_no]). That is an application
guard only: two concurrent requests can both pass it and both insert, which is
exactly the double-pay risk on payroll/expense/advance flows.

A partial UNIQUE index moves the guarantee into the database. Voided rows are
excluded so reversals/re-issues remain legal, and `reference_no` is part of the
key so split invoice payments (several movements for one invoice) still work.

SQLite and PostgreSQL support partial indexes; MySQL does not, so the upgrade
is a documented no-op there (the application guard still applies there).
"""

from alembic import op
from sqlalchemy import text

revision = "a1b2c3d4e5f6"
down_revision = "d4e6f8a2b1c3"
branch_labels = None
depends_on = None

INDEX_NAME = "uq_cash_transactions_live_reference"


def _dialect():
    return op.get_bind().dialect.name


def _index_names():
    # SQLAlchemy reflection skips expression-based indexes on SQLite, so read
    # the catalogues directly -- otherwise a re-run would try to re-create the
    # index and fail with "index already exists".
    bind = op.get_bind()
    if _dialect() == "sqlite":
        rows = bind.execute(
            text("SELECT name FROM sqlite_master WHERE type = 'index'")
        ).fetchall()
    elif _dialect() == "postgresql":
        rows = bind.execute(
            text("SELECT indexname FROM pg_indexes WHERE tablename = 'cash_transactions'")
        ).fetchall()
    else:
        return set()
    return {str(row[0]) for row in rows}


def _duplicate_groups():
    rows = op.get_bind().execute(
        text(
            """
            SELECT reference_type, reference_id, type,
                   COALESCE(reference_no, '') AS ref_no, COUNT(*) AS n
            FROM cash_transactions
            WHERE is_voided IS NOT TRUE
              AND reference_type IS NOT NULL
              AND reference_id IS NOT NULL
            GROUP BY reference_type, reference_id, type, ref_no
            HAVING COUNT(*) > 1
            LIMIT 5
            """
        )
    ).fetchall()
    return list(rows)


def upgrade() -> None:
    if _dialect() not in {"sqlite", "postgresql"}:
        return
    if INDEX_NAME in _index_names():
        return

    duplicates = _duplicate_groups()
    if duplicates:
        raise RuntimeError(
            "Cannot create the live cash-reference unique index: duplicate non-voided "
            "cash transactions exist for "
            + ", ".join(
                f"({r[0]}, {r[1]}, {r[2]}, {r[3]!r}) x{r[4]}" for r in duplicates
            )
            + ". Void the stale duplicates first, then rerun the migration."
        )

    op.execute(
        text(
            f"""
            CREATE UNIQUE INDEX {INDEX_NAME}
            ON cash_transactions (reference_type, reference_id, type, COALESCE(reference_no, ''))
            WHERE is_voided IS NOT TRUE
              AND reference_type IS NOT NULL
              AND reference_id IS NOT NULL
            """
        )
    )


def downgrade() -> None:
    if _dialect() not in {"sqlite", "postgresql"}:
        return
    if INDEX_NAME in _index_names():
        op.drop_index(INDEX_NAME, table_name="cash_transactions")
