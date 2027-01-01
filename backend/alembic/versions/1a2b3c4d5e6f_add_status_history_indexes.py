"""Add the status-history indexes the model declares but rcptbrd20261 missed.

Revision ID: 1a2b3c4d5e6f
Revises: rcptbrd20261

`appointment_status_history` declares `index=True` on `to_status` and
`changed_by_user_id` (fresh `create_all` databases get them), but the
creating migration only built the appointment and composite indexes.
`alembic check` flagged the two missing indexes; this adds them.
Idempotent via IF NOT EXISTS (SQLite and PostgreSQL both support it).
"""

from alembic import op

revision = "1a2b3c4d5e6f"
down_revision = "rcptbrd20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_appointment_status_history_changed_by_user_id "
        "ON appointment_status_history (changed_by_user_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_appointment_status_history_to_status "
        "ON appointment_status_history (to_status)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_appointment_status_history_changed_by_user_id")
    op.execute("DROP INDEX IF EXISTS ix_appointment_status_history_to_status")
