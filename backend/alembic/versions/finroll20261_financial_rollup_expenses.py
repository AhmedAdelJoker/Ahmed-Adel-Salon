"""Financial-approved expenses on daily rollups.

Adds ``expenses_approved``: approved-only expenses bucketed by the
financial summary's business-day rule (``business_date`` first, salon
day of ``expense_date`` as fallback). The legacy ``expenses_total``
column (approved+recorded, business_date only) is untouched — the
daily-summary/operational consumers keep their definitions, and the
financial series reads the new column for closed days. NULL marks rows
written before this migration; readers recompute those days on sight.

Revision ID: finroll20261
Revises: cagg20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "finroll20261"
down_revision = "cagg20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if "daily_rollups" not in inspector.get_table_names():
        return
    columns = {c["name"] for c in inspector.get_columns("daily_rollups")}
    if "expenses_approved" in columns:
        return
    with op.batch_alter_table("daily_rollups") as batch_op:
        batch_op.add_column(sa.Column("expenses_approved", sa.Numeric(12, 2), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if "daily_rollups" not in inspector.get_table_names():
        return
    columns = {c["name"] for c in inspector.get_columns("daily_rollups")}
    if "expenses_approved" not in columns:
        return
    with op.batch_alter_table("daily_rollups") as batch_op:
        batch_op.drop_column("expenses_approved")
