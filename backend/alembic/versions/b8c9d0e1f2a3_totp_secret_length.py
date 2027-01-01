"""Widen users.totp_secret to the model's String(255).

Revision ID: b8c9d0e1f2a3
Revises: a7b8c9d0e1f2

The column was created as VARCHAR(64) by an early migration while the
model declares 255. SQLite ignores declared lengths so the dev database
never noticed; PostgreSQL enforces them and a real Fernet token
(~100 chars) fails with StringDataRightTruncation on copy/insert —
found by copying the live salon database into PostgreSQL.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "b8c9d0e1f2a3"
down_revision = "a7b8c9d0e1f2"
branch_labels = None
depends_on = None


def _totp_length(bind) -> int | None:
    for col in inspect(bind).get_columns("users"):
        if col["name"] == "totp_secret":
            return getattr(col["type"], "length", None)
    return None


def upgrade() -> None:
    bind = op.get_bind()
    if "users" not in inspect(bind).get_table_names():
        return
    length = _totp_length(bind)
    if length is not None and length >= 255:
        return
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "totp_secret",
            existing_type=sa.String(64),
            type_=sa.String(255),
            existing_nullable=True,
        )


def downgrade() -> None:
    bind = op.get_bind()
    if "users" not in inspect(bind).get_table_names():
        return
    length = _totp_length(bind)
    if length is None or length < 255:
        return
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "totp_secret",
            existing_type=sa.String(255),
            type_=sa.String(64),
            existing_nullable=True,
        )
