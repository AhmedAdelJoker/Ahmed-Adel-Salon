"""Settings revision history (diff per business-settings write, restorable).

Revision ID: e4f5a6b7c8d9
Revises: d3e4f5a6b7c8

Guarded: a create_all database that already has the table skips creation.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "e4f5a6b7c8d9"
down_revision = "d3e4f5a6b7c8"
branch_labels = None
depends_on = None

TABLE = "settings_revisions"


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE in set(inspect(bind).get_table_names()):
        return
    op.create_table(
        TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("business_settings_id", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("actor_user_id", sa.Integer(), nullable=True),
        sa.Column("diff", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_settings_revisions_version", TABLE, ["version"])
    op.create_index("ix_settings_revisions_business_settings_id", TABLE, ["business_settings_id"])


def downgrade() -> None:
    op.drop_table(TABLE)
