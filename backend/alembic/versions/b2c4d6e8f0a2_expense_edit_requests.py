"""Create expense_edit_requests table (approval-gated expense edits)."""

from alembic import op
import sqlalchemy as sa

revision = "b2c4d6e8f0a2"
# The chain had two heads: this migration and the salary-discharge revision
# both pointed at b2c4d6e8f0a1, so `alembic upgrade head` refused to run.
# This table was added last, so it sits on top of the discharge revision.
down_revision = "c7f9a3d4e6b2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("expense_edit_requests"):
        return
    op.create_table(
        "expense_edit_requests",
        sa.Column("id", sa.Integer(), primary_key=True, index=True),
        sa.Column(
            "expense_id",
            sa.Integer(),
            sa.ForeignKey("expenses.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "requested_by_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id"),
            nullable=False,
        ),
        sa.Column("approved_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("old_values", sa.JSON(), nullable=True),
        sa.Column("requested_values", sa.JSON(), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending", index=True),
        sa.Column("decision_note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("expense_edit_requests")
