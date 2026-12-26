"""Runtime-schema cutover repairs: the pieces ensure_runtime_schema owned.

Until this revision the packaged/legacy path relied on
``app/db/runtime_schema.py`` at boot for a handful of repairs that no
migration had ever carried:

* ``employee_presence_logs.late_reason`` and ``report_schedules.last_pdf_url``
  were only ever added by runtime ALTERs. Both tables are created by
  ``c9fe786b61e8`` from live metadata, so a from-empty upgrade already has
  them; a pre-existing table created before the model gained the column
  never gets it through Alembic.
* Eight model-declared indexes were only ever created by the runtime
  repair (activity-log composites, invoice_items.employee_id,
  invoices.shift_id, invoice_payments.shift_id).
* Two data backfills ran on every unmigrated boot: ``products.unit='g'``
  for NULL/''/'pcs', and ``services.category='عام'`` for blank categories.

This revision adds all of them idempotently (inspect-first), so it is safe
on every shape of database: fresh, Alembic-managed, or legacy packaged
(never stamped, shaped by the runtime repair). Downgrade is a no-op --
dropping columns/indexes/data a later schema may depend on is not a safe
reversal, and the backfills are one-way data fixes.

Revision ID: rtcut20261
Revises: custtrgm20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "rtcut20261"
down_revision = "custtrgm20261"
branch_labels = None
depends_on = None


# (table, column, type, nullable)
_COLUMNS = (
    ("employee_presence_logs", "late_reason", sa.String(length=500), True),
    ("report_schedules", "last_pdf_url", sa.String(length=500), True),
)

# (index_name, table, [columns])
_INDEXES = (
    ("ix_activity_logs_user_created", "activity_logs", ["user_id", "created_at"]),
    ("ix_activity_logs_created_action", "activity_logs", ["created_at", "action"]),
    ("ix_activity_logs_action_created", "activity_logs", ["action", "created_at"]),
    ("ix_activity_logs_entity_created", "activity_logs", ["entity_type", "created_at"]),
    (
        "ix_activity_logs_entity_id_created",
        "activity_logs",
        ["entity_type", "entity_id", "created_at"],
    ),
    ("ix_invoice_items_employee_id", "invoice_items", ["employee_id"]),
    ("ix_invoices_shift_id", "invoices", ["shift_id"]),
    ("ix_invoice_payments_shift_id", "invoice_payments", ["shift_id"]),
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


def upgrade() -> None:
    bind = op.get_bind()

    for table_name, column_name, col_type, nullable in _COLUMNS:
        if _has_table(bind, table_name) and not _has_column(bind, table_name, column_name):
            op.add_column(
                table_name,
                sa.Column(column_name, col_type, nullable=nullable),
            )

    for index_name, table_name, columns in _INDEXES:
        if _has_table(bind, table_name) and not _has_index(bind, table_name, index_name):
            # Duplicate employee identities on a legacy DB make the two
            # employee unique indexes fail; those are NOT in this list
            # (they are migration-owned), so every index here tolerates a
            # plain CREATE. concurrent=True needs care outside a txn; the
            # default (transactional) creation is fine for one-shot repair.
            op.create_index(index_name, table_name, columns, unique=False)

    # Data backfills previously applied on every unmigrated boot. Guarded
    # by table/column existence so a partial legacy shape cannot abort the
    # whole upgrade; matches the runtime repair's WHERE clauses verbatim.
    if _has_table(bind, "products") and _has_column(bind, "products", "unit"):
        op.execute(
            "UPDATE products SET unit = 'g' "
            "WHERE unit IS NULL OR unit = '' OR unit = 'pcs'"
        )
    if _has_table(bind, "services") and _has_column(bind, "services", "category"):
        op.execute(
            "UPDATE services SET category = 'عام' "
            "WHERE category IS NULL OR TRIM(category) = ''"
        )


def downgrade() -> None:
    # One-way data repairs and additive indexes/columns: nothing safe to
    # reverse without risking columns later code may depend on.
    pass
