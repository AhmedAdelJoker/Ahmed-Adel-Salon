"""Attendance idempotency keys for unattended punch writers.

Creates `attendance_idempotency_keys` (completed-response store for the
fingerprint endpoint). Guarded: create_all-built databases created from
the live models already carry the table.

Revision ID: idempo20261
Revises: phase5fin20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "idempo20261"
down_revision = "phase5fin20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if "attendance_idempotency_keys" in inspect(bind).get_table_names():
        return
    op.create_table(
        "attendance_idempotency_keys",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column(
            "endpoint",
            sa.String(length=50),
            nullable=False,
            server_default="fingerprint",
        ),
        sa.Column(
            "employee_id",
            sa.Integer(),
            sa.ForeignKey("employees.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("status_type", sa.String(length=20), nullable=False),
        sa.Column("response_json", sa.JSON(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.UniqueConstraint("idempotency_key", name="uq_attendance_idempotency_key"),
    )
    op.create_index(
        "ix_attendance_idempotency_keys_employee_id",
        "attendance_idempotency_keys",
        ["employee_id"],
    )
    op.create_index(
        "ix_attendance_idempotency_keys_id",
        "attendance_idempotency_keys",
        ["id"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    if "attendance_idempotency_keys" in inspect(bind).get_table_names():
        op.drop_table("attendance_idempotency_keys")
