"""Optimistic-locking version counter for appointments.

Revision ID: apptver20261
Revises: apptcons20261

`appointments.version` starts at 1 and is incremented by every mutation
path (staff edits, status changes, assignment, invoicing, expiry sweep,
bridge transitions). The staff-facing mutation endpoints accept the
version the client read and reject a stale one with a structured
409 APPOINTMENT_VERSION_CONFLICT instead of silently overwriting a
teammate's concurrent edit. Without an expected version the endpoints
keep their previous behaviour (backward compatible); the counter still
advances so the read model stays truthful.
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision: str = "apptver20261"
down_revision: Union[str, None] = "apptcons20261"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {c["name"] for c in inspect(bind).get_columns("appointments")}
    if "version" not in columns:
        op.add_column(
            "appointments",
            sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        )


def downgrade() -> None:
    bind = op.get_bind()
    columns = {c["name"] for c in inspect(bind).get_columns("appointments")}
    if "version" in columns:
        with op.batch_alter_table("appointments") as batch_op:
            batch_op.drop_column("version")
