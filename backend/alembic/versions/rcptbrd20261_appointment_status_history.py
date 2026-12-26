"""appointment status history + checked_in_at

Adds the append-only audit trail for status transitions (who moved a
booking where, and when) and the arrival stamp the reception board uses
to measure real waiting time.

Revision ID: rcptbrd20261
Revises: 7c8d9e0f1a2b
Create Date: 2026-12-07
"""

from alembic import op
import sqlalchemy as sa

revision = "rcptbrd20261"
down_revision = "7c8d9e0f1a2b"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    columns = {c["name"] for c in inspector.get_columns("appointments")}
    if "checked_in_at" not in columns:
        op.add_column(
            "appointments",
            sa.Column("checked_in_at", sa.DateTime(timezone=True), nullable=True),
        )

    if "appointment_status_history" not in inspector.get_table_names():
        op.create_table(
            "appointment_status_history",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "appointment_id",
                sa.Integer(),
                sa.ForeignKey("appointments.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("from_status", sa.String(length=30), nullable=True),
            sa.Column("to_status", sa.String(length=30), nullable=False),
            sa.Column(
                "changed_by_user_id",
                sa.Integer(),
                sa.ForeignKey("users.id"),
                nullable=True,
            ),
            sa.Column("source", sa.String(length=50), nullable=True),
            sa.Column("reason", sa.Text(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
        )
        op.create_index(
            "ix_appointment_status_history_id",
            "appointment_status_history",
            ["id"],
        )
        op.create_index(
            "ix_appointment_status_history_appointment_id",
            "appointment_status_history",
            ["appointment_id"],
        )
        op.create_index(
            "ix_appt_status_history_appt_created",
            "appointment_status_history",
            ["appointment_id", "created_at"],
        )


def downgrade() -> None:
    op.drop_table("appointment_status_history")
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {c["name"] for c in inspector.get_columns("appointments")}
    if "checked_in_at" in columns:
        op.drop_column("appointments", "checked_in_at")
