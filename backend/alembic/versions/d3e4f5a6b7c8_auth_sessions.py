"""Real login sessions table (sid-claim backed, revocable).

Revision ID: d3e4f5a6b7c8
Revises: p4b5c6d7e8f9

Guarded: a create_all database that already has the table skips creation.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "d3e4f5a6b7c8"
down_revision = "p4b5c6d7e8f9"
branch_labels = None
depends_on = None

TABLE = "auth_sessions"


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE in set(inspect(bind).get_table_names()):
        return
    op.create_table(
        TABLE,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("sid", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("access_jti", sa.String(length=64), nullable=True),
        sa.Column("refresh_jti", sa.String(length=64), nullable=True),
        sa.Column("ip_address", sa.String(length=64), nullable=True),
        sa.Column("user_agent", sa.String(length=500), nullable=True),
        sa.Column("issued_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoke_reason", sa.String(length=100), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_auth_sessions_sid", TABLE, ["sid"], unique=True)
    op.create_index("ix_auth_sessions_user_id", TABLE, ["user_id"])
    op.create_index("ix_auth_sessions_access_jti", TABLE, ["access_jti"])


def downgrade() -> None:
    op.drop_table(TABLE)
