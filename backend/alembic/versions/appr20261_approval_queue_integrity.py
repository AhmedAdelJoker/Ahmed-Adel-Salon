"""Approval queues: supporting indexes and one open discount request per invoice.

The approval center reads five queues by status, oldest first, and every
queue ordered on ``created_at`` -- but only ``status`` was indexed, so each
page paid for a filter plus a sort of the whole history. The discount queue
had no status index at all.

It also carried a race the endpoint could not close: it checked for an
existing pending request and then inserted, so two concurrent discount
requests for one invoice could both pass the check. A partial unique index
on ``invoice_id`` for open rows (pending/processing) makes the second lose
at the database instead of trusting application timing.

Idempotent and inspect-first, like the runtime cutover repairs before it,
so it is safe on fresh, Alembic-managed, and legacy databases. Downgrade
drops only the indexes this revision created.

Revision ID: appr20261
Revises: rtcut20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "appr20261"
down_revision = "rtcut20261"
branch_labels = None
depends_on = None

_OPEN_DISCOUNT_STATUSES = "status IN ('pending', 'processing')"

# (table, index name, columns)
_INDEXES = (
    ("discount_approval_requests", "ix_discount_approvals_status_created", ["status", "created_at"]),
    ("discount_approval_requests", "ix_discount_approvals_requested_by", ["requested_by_user_id"]),
    ("discount_approval_requests", "ix_discount_approvals_approved_by", ["approved_by_user_id"]),
    ("invoice_adjustment_requests", "ix_invoice_adjustments_status_created", ["status", "created_at"]),
    ("invoice_adjustment_requests", "ix_invoice_adjustments_requested_by", ["requested_by_user_id"]),
    ("invoice_adjustment_requests", "ix_invoice_adjustments_approved_by", ["approved_by_user_id"]),
    ("expense_edit_requests", "ix_expense_edit_requests_status_created", ["status", "created_at"]),
    ("payroll_records", "ix_payroll_records_status_created", ["status", "created_at"]),
)

_PARTIAL_UNIQUE_INDEX = "uq_discount_approval_open_invoice"
_PARTIAL_UNIQUE_TABLE = "discount_approval_requests"


def _has_table(bind, table_name: str) -> bool:
    return table_name in inspect(bind).get_table_names()


def _has_index(bind, table_name: str, index_name: str) -> bool:
    if not _has_table(bind, table_name):
        return False
    return index_name in {index["name"] for index in inspect(bind).get_indexes(table_name)}


def upgrade() -> None:
    bind = op.get_bind()

    for table_name, index_name, columns in _INDEXES:
        if _has_table(bind, table_name) and not _has_index(bind, table_name, index_name):
            op.create_index(index_name, table_name, columns)

    if _has_table(bind, _PARTIAL_UNIQUE_TABLE) and not _has_index(
        bind, _PARTIAL_UNIQUE_TABLE, _PARTIAL_UNIQUE_INDEX
    ):
        op.create_index(
            _PARTIAL_UNIQUE_INDEX,
            _PARTIAL_UNIQUE_TABLE,
            ["invoice_id"],
            unique=True,
            sqlite_where=sa.text(_OPEN_DISCOUNT_STATUSES),
            postgresql_where=sa.text(_OPEN_DISCOUNT_STATUSES),
        )


def downgrade() -> None:
    bind = op.get_bind()

    if _has_index(bind, _PARTIAL_UNIQUE_TABLE, _PARTIAL_UNIQUE_INDEX):
        op.drop_index(_PARTIAL_UNIQUE_INDEX, table_name=_PARTIAL_UNIQUE_TABLE)

    # Reverse order keeps dependencies obvious even though indexes are independent.
    for table_name, index_name, _columns in reversed(_INDEXES):
        if _has_index(bind, table_name, index_name):
            op.drop_index(index_name, table_name=table_name)
