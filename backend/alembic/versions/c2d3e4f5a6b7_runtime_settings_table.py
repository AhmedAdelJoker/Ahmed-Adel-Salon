"""DB-backed runtime settings table (replaces runtime_settings.json).

Revision ID: c2d3e4f5a6b7
Revises: b1c2d3e4f5a6, p3a4b5c6d7e8

This revision also reunites the two heads created in parallel (settings
singleton checks / financial rule versions) into a single head.

Guarded like p3a4b5c6d7e8: a create_all database that already has the table
skips creation.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "c2d3e4f5a6b7"
down_revision = ("b1c2d3e4f5a6", "p3a4b5c6d7e8")
branch_labels = None
depends_on = None

TABLE = "runtime_settings"


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE in set(inspect(bind).get_table_names()):
        return
    op.create_table(
        TABLE,
        sa.Column("namespace", sa.String(length=100), nullable=False),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_by_user_id", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["updated_by_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("namespace"),
    )


def downgrade() -> None:
    op.drop_table(TABLE)
