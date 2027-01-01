"""Unify booking audit rows into the canonical activity_logs table.

Revision ID: f6a7b8c9d0e1
Revises: d9e0f1a2b3c4

`booking_audit_logs` had a writer but no readers anywhere — booking changes
never appeared in /activity-logs. This migration copies every historical
row into activity_logs (marked with `booking_audit_id=<id>` so re-runs are
idempotent) and then drops the redundant table. Downgrade recreates the
empty table; copied rows stay in activity_logs.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "f6a7b8c9d0e1"
down_revision = "d9e0f1a2b3c4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())
    if "booking_audit_logs" not in tables:
        return
    if "activity_logs" in tables:
        op.execute(
            """
            INSERT INTO activity_logs (user_id, action, entity_type, entity_id, description, created_at)
            SELECT
                b.user_id,
                b.action,
                'appointment',
                b.appointment_id,
                ('changes: ' || COALESCE(b.changes, '{}') || ' booking_audit_id=' || CAST(b.id AS TEXT)),
                b.timestamp
            FROM booking_audit_logs b
            WHERE NOT EXISTS (
                SELECT 1 FROM activity_logs a
                WHERE a.description LIKE '%booking_audit_id=' || CAST(b.id AS TEXT) || '%'
            )
            """
        )
    op.drop_table("booking_audit_logs")


def downgrade() -> None:
    bind = op.get_bind()
    if "booking_audit_logs" in set(inspect(bind).get_table_names()):
        return
    op.create_table(
        "booking_audit_logs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("appointment_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("action", sa.String(length=50), nullable=False),
        sa.Column("changes", sa.Text(), nullable=True),
        sa.Column("timestamp", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["appointment_id"], ["appointments.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
