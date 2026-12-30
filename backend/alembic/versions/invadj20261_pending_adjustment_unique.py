"""One pending invoice adjustment request per invoice (INV-12).

The create endpoint is read-then-write: it locks the invoice row (on
PostgreSQL) and asks "is there a pending request for this invoice?"
before inserting. The lock serialises concurrent creates on PostgreSQL,
but nothing at the database level enforces the predicate -- a direct
insert, a future code path, or a concurrent create on SQLite (no row
locks) can still put two pending requests on one invoice, and each one
is a money decision that can double-reverse cash/stock/loyalty.

This partial UNIQUE index is exactly the predicate the endpoint checks:
``invoice_id`` WHERE ``status = 'pending'``. Settled rows (approved,
rejected, and the transient ``processing`` claim) are outside the index,
so history is unaffected.

Existing duplicates abort the migration instead of being resolved
automatically: deciding which of two pending money requests survives is
a human decision, and a migration must not change request status. The
error message carries the inspection and manual-fix SQL.

Naming: ``uq_...`` follows the audit proposal. ``alembic/env.py`` filters
``uq_*`` indexes out of autogenerate comparison (they are normally SQLite
reflection artefacts), so this one is deliberately not compared -- it is
created by this migration and by ``create_all`` from the model.

Revision ID: invadj20261
Revises: hidesal20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "invadj20261"
down_revision = "hidesal20261"
branch_labels = None
depends_on = None

INDEX_NAME = "uq_invoice_adjustment_pending"
TABLE = "invoice_adjustment_requests"

_DUPLICATES_SQL = (
    "SELECT invoice_id, COUNT(*) AS pending_count FROM "
    "invoice_adjustment_requests WHERE status = 'pending' "
    "GROUP BY invoice_id HAVING COUNT(*) > 1 ORDER BY invoice_id"
)

_ABORT_MESSAGE = """\
INV-12: refusing to create {index} on {table}: duplicate pending adjustment \
requests exist for {rows}, so a UNIQUE index cannot be built without dropping \
a money request.

This migration will NOT change request status automatically. Inspect them:

  SELECT id, invoice_id, request_type, status, created_at, requested_by_user_id
  FROM {table}
  WHERE status = 'pending'
  ORDER BY invoice_id, id;

Resolve each invoice's requests first (approve or reject all but one through
the app, or -- with a backup -- reject the extras):

  UPDATE {table}
  SET status = 'rejected', reviewed_at = CURRENT_TIMESTAMP,
      decision_note = 'resolved manually before {index}'
  WHERE invoice_id = <invoice_id> AND status = 'pending' AND id <> <kept_id>;

Then re-run `alembic upgrade head`."""


def _index_names(bind) -> set[str]:
    return {idx["name"] for idx in inspect(bind).get_indexes(TABLE)}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if TABLE not in inspector.get_table_names():
        # Legacy stamped database whose shape predates the table (same
        # tolerance as hidesal20261): nothing to index.
        return

    duplicates = bind.execute(sa.text(_DUPLICATES_SQL)).fetchall()
    if duplicates:
        rows = ", ".join(
            f"invoice {invoice_id}: {count} pending" for invoice_id, count in duplicates
        )
        raise RuntimeError(
            _ABORT_MESSAGE.format(index=INDEX_NAME, table=TABLE, rows=rows)
        )

    if INDEX_NAME in _index_names(bind):
        return
    op.create_index(
        INDEX_NAME,
        TABLE,
        ["invoice_id"],
        unique=True,
        sqlite_where=sa.text("status = 'pending'"),
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if TABLE not in inspector.get_table_names():
        return
    if INDEX_NAME in _index_names(bind):
        op.drop_index(INDEX_NAME, table_name=TABLE)
