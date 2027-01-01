"""Drop the dead `attendance_archives` table.

The AttendanceArchive model was never written or read by any endpoint
(the archive tab is served by /month-register); the table only existed
as schema weight. Guarded like attidx20261: create_all-built databases
(created from live models after the class removal) may not have it.

Revision ID: archdrop20261
Revises: pinlk20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "archdrop20261"
down_revision = "pinlk20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if "attendance_archives" in inspect(bind).get_table_names():
        op.drop_table("attendance_archives")


def downgrade() -> None:
    bind = op.get_bind()
    if "attendance_archives" in inspect(bind).get_table_names():
        return
    op.create_table(
        "attendance_archives",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "employee_id",
            sa.Integer(),
            sa.ForeignKey("employees.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("year_month", sa.String(length=7), nullable=False),
        sa.Column("total_work_days", sa.Integer(), server_default="0"),
        sa.Column("total_work_hours", sa.Float(), server_default="0"),
        sa.Column("total_late_count", sa.Integer(), server_default="0"),
        sa.Column("total_late_minutes", sa.Integer(), server_default="0"),
        sa.Column("total_break_minutes", sa.Integer(), server_default="0"),
        sa.Column("avg_daily_hours", sa.Float(), server_default="0"),
        sa.Column("penalty_amount", sa.Numeric(10, 2), server_default="0"),
        sa.Column("archive_data", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_attendance_archives_employee_id", "attendance_archives", ["employee_id"]
    )
    op.create_index("ix_attendance_archives_id", "attendance_archives", ["id"])
