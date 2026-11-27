"""At most one open shift per user (Req B4).

Adds a partial UNIQUE index `ix_pos_shifts_one_open_per_user` on `user_id`
WHERE status='open' so concurrent `POST /pos-shifts/open` calls for the same
user can't both insert an open shift (app-level check is TOCTOU).

Before creating it, closes any pre-existing duplicate open shifts per user,
keeping the earliest one open. `closed_at` is backfilled to `opened_at` for
rows being force-closed so reports have a non-null end.
"""

from alembic import op
import sqlalchemy as sa

revision = "z0a1b2c3d4e5"
down_revision = "y8x7w6v5u4t3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1) De-duplicate any existing open shifts per user.
    op.execute(
        """
        UPDATE pos_shifts
        SET status = 'closed',
            closed_at = COALESCE(closed_at, opened_at)
        WHERE status = 'open'
          AND id NOT IN (
            SELECT MIN(id) FROM pos_shifts WHERE status = 'open' GROUP BY user_id
          )
        """
    )
    # 2) Partial unique index (SQLite + Postgres syntax share this form).
    op.create_index(
        "ix_pos_shifts_one_open_per_user",
        "pos_shifts",
        ["user_id"],
        unique=True,
        sqlite_where=sa.text("status = 'open'"),
        postgresql_where=sa.text("status = 'open'"),
    )


def downgrade() -> None:
    op.drop_index("ix_pos_shifts_one_open_per_user", table_name="pos_shifts")
