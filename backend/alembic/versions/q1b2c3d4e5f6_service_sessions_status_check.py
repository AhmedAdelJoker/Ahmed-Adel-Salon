"""Enforce the service_sessions status vocabulary at the DB level.

Revision ID: q1b2c3d4e5f6
Revises: p0a1b2c3d4e6

The only writers in the codebase store `active` (session_service creates)
and `completed` (appointments complete path). reports.py additionally
filtered on `completed_unpaid`/`checked_out`, values no writer ever
produced — dead branches removed there. Any stray legacy value is folded
to `completed` (historical finished session) before the CHECK lands.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "q1b2c3d4e5f6"
down_revision = "p0a1b2c3d4e6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if "service_sessions" not in inspect(bind).get_table_names():
        return
    op.execute(
        "UPDATE service_sessions SET status = 'completed' "
        "WHERE status NOT IN ('active', 'completed')"
    )
    with op.batch_alter_table("service_sessions") as batch_op:
        batch_op.create_check_constraint(
            "ck_service_sessions_status",
            "status IN ('active', 'completed')",
        )


def downgrade() -> None:
    with op.batch_alter_table("service_sessions") as batch_op:
        batch_op.drop_constraint("ck_service_sessions_status", type_="check")
