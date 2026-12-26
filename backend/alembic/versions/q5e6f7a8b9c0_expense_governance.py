"""Add manager review stage to expense edit requests.

Revision ID: q5e6f7a8b9c0
Revises: p4a1c2d3e4f5
Create Date: 2026-11-29
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "q5e6f7a8b9c0"
down_revision = "p4a1c2d3e4f5"
branch_labels = None
depends_on = None


def _columns(bind, table_name: str) -> set[str]:
    return {column["name"] for column in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    if not inspect(bind).has_table("expense_edit_requests"):
        return
    existing = _columns(bind, "expense_edit_requests")
    additions = [
        ("requested_by_role_snapshot", sa.Column("requested_by_role_snapshot", sa.String(length=30), nullable=True)),
        (
            "manager_reviewed_by_user_id",
            sa.Column(
                "manager_reviewed_by_user_id",
                sa.Integer(),
                sa.ForeignKey(
                    "users.id",
                    name="fk_expense_edit_requests_manager_reviewer_users",
                ),
                nullable=True,
            ),
        ),
        ("manager_reviewed_at", sa.Column("manager_reviewed_at", sa.DateTime(timezone=True), nullable=True)),
        ("manager_decision_note", sa.Column("manager_decision_note", sa.Text(), nullable=True)),
    ]
    missing = [column for name, column in additions if name not in existing]
    if missing:
        with op.batch_alter_table("expense_edit_requests") as batch_op:
            for column in missing:
                batch_op.add_column(column)
    op.execute(
        "UPDATE expense_edit_requests SET status = 'pending_manager' "
        "WHERE status = 'pending'"
    )
    with op.batch_alter_table("expense_edit_requests") as batch_op:
        batch_op.alter_column(
            "status",
            existing_type=sa.String(length=20),
            server_default="pending_manager",
            existing_nullable=False,
        )


def downgrade() -> None:
    bind = op.get_bind()
    if not inspect(bind).has_table("expense_edit_requests"):
        return
    existing = _columns(bind, "expense_edit_requests")
    with op.batch_alter_table("expense_edit_requests") as batch_op:
        batch_op.alter_column(
            "status",
            existing_type=sa.String(length=20),
            server_default="pending",
            existing_nullable=False,
        )
        for name in (
            "manager_decision_note",
            "manager_reviewed_at",
            "manager_reviewed_by_user_id",
            "requested_by_role_snapshot",
        ):
            if name in existing:
                batch_op.drop_column(name)
    op.execute(
        "UPDATE expense_edit_requests SET status = 'pending' "
        "WHERE status = 'pending_manager'"
    )
