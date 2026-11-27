"""At most ONE open shift in the entire salon (Req B4, salon-wide).

Stricter than `ix_pos_shifts_one_open_per_user`. Adds a partial UNIQUE index
`ix_pos_shifts_one_open_global` on `status` WHERE status='open'. Since every
row in the partial index has status='open', unique => exactly one `open` row.

Before creating it, closes any extra open shifts keeping only the single
earliest open one. `closed_at` backfilled to `opened_at`.

NOTE: intentionally disables multi-cashier concurrent shifts per product
decision; `auto_close_expired_shifts` (closes all open) remains compatible.
"""

from alembic import op
import sqlalchemy as sa

revision = "w2c3d4e5f6a7"
down_revision = "z0a1b2c3d4e5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE pos_shifts
        SET status = 'closed',
            closed_at = COALESCE(closed_at, opened_at)
        WHERE status = 'open'
          AND id NOT IN (
            SELECT MIN(id) FROM pos_shifts WHERE status = 'open'
          )
        """
    )
    op.create_index(
        "ix_pos_shifts_one_open_global",
        "pos_shifts",
        ["status"],
        unique=True,
        sqlite_where=sa.text("status = 'open'"),
        postgresql_where=sa.text("status = 'open'"),
    )


def downgrade() -> None:
    op.drop_index("ix_pos_shifts_one_open_global", table_name="pos_shifts")
