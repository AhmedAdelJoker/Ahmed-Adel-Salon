"""Walk-in ticket counter table (`walk_in_counters`).

Revision ID: e9f1d5e6b7c2
Revises: d9f1d5e6b7c2

Mirrors `invoice_counters` (b8e2f3a4c5d6): one row per day.
`next_ticket` is the last ticket number issued for `counter_date`; the
endpoint advances it inside the creating transaction instead of minting
from `COUNT(*) + 1` over every walk-in row ever inserted (which reissues
numbers after deletes and races under concurrent creates). Switching the
endpoint over is separate endpoint work -- this migration only creates
the table the model `WalkInCounter` declares.
"""

from alembic import op
import sqlalchemy as sa

revision = "e9f1d5e6b7c2"
down_revision = "d9f1d5e6b7c2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if not sa.inspect(bind).has_table("walk_in_counters"):
        op.create_table(
            "walk_in_counters",
            sa.Column("counter_date", sa.Date(), nullable=False),
            sa.Column("next_ticket", sa.Integer(), nullable=False, server_default="0"),
            sa.PrimaryKeyConstraint("counter_date"),
        )


def downgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("walk_in_counters"):
        op.drop_table("walk_in_counters")
