"""Financial rule version history table.

Revision ID: p3a4b5c6d7e8
Revises: m1a2b3c4d5e6

Structured, append-only history of financial-rules saves (who, why,
before/after documents, resulting version). Guarded: a create_all database
that already has the table skips creation.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "p3a4b5c6d7e8"
down_revision = "m1a2b3c4d5e6"
branch_labels = None
depends_on = None

TABLE = "financial_rule_versions"


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE in set(inspect(bind).get_table_names()):
        return
    op.create_table(
        TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("changed_by_id", sa.Integer(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("old_values", sa.JSON(), nullable=True),
        sa.Column("new_values", sa.JSON(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["changed_by_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(f"ix_{TABLE}_version", TABLE, ["version"])
    op.create_index(f"ix_{TABLE}_changed_by_id", TABLE, ["changed_by_id"])


def downgrade() -> None:
    bind = op.get_bind()
    if TABLE not in set(inspect(bind).get_table_names()):
        return
    op.drop_table(TABLE)
