"""appointment_tips

Revision ID: apptips20261
Revises: uniqemail20261
Create Date: 2026-12-16

The barber's tip used to be appended to `appointments.notes` as a text line:
unqueryable, unreportable, and it polluted the one field every board renders.
A tip is money, so it gets its own table with an owner and an index — the
same treatment a salary advance already has.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'apptips20261'
down_revision: Union[str, None] = 'uniqemail20261'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "appointment_tips",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("appointment_id", sa.Integer(), nullable=False),
        sa.Column("employee_id", sa.Integer(), nullable=False),
        sa.Column(
            "amount",
            sa.Numeric(precision=10, scale=2),
            nullable=False,
            server_default="0",
        ),
        sa.Column("recorded_by_user_id", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["appointment_id"], ["appointments.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["employee_id"], ["employees.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recorded_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "uq_appointment_tips_appointment",
        "appointment_tips",
        ["appointment_id"],
        unique=True,
    )
    op.create_index(
        "ix_appointment_tips_employee_created",
        "appointment_tips",
        ["employee_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_appointment_tips_employee_created", table_name="appointment_tips")
    op.drop_index("uq_appointment_tips_appointment", table_name="appointment_tips")
    op.drop_table("appointment_tips")