"""Alert acknowledgements (per-owner ack/snooze for derived alerts).

Revision ID: f5a6b7c8d9e0
Revises: d4e5f6a7b8c9

Guarded: a create_all database that already has the table skips creation.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "f5a6b7c8d9e0"
down_revision = "d4e5f6a7b8c9"
branch_labels = None
depends_on = None

TABLE = "alert_acknowledgements"


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE in set(inspect(bind).get_table_names()):
        return
    op.create_table(
        TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("alert_key", sa.String(length=200), nullable=False),
        sa.Column("snoozed_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("acked_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "alert_key", name="uq_alert_ack_user_key"),
    )
    op.create_index("ix_alert_acknowledgements_user_id", TABLE, ["user_id"])
    op.create_index("ix_alert_acknowledgements_alert_key", TABLE, ["alert_key"])


def downgrade() -> None:
    op.drop_table(TABLE)
