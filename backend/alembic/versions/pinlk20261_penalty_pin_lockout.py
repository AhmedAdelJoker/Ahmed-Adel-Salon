"""Penalty-cancellation PIN lockout counters on business_settings.

Adds `penalty_pin_failed_attempts` (consecutive failed verifications)
and `penalty_pin_locked_until` (cooldown expiry). The cancellation PIN
itself already exists as a hash; accept 4- or 6-digit PINs going forward
(existing 4-digit hashes keep verifying unchanged).

Guarded like attidx20261: create_all-built databases already carry the
columns from the live models, migrated ones do not — both must pass.

Revision ID: pinlk20261
Revises: driftfix20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "pinlk20261"
down_revision = "driftfix20261"
branch_labels = None
depends_on = None


def _columns(bind):
    return {c["name"] for c in inspect(bind).get_columns("business_settings")}


def upgrade() -> None:
    bind = op.get_bind()
    existing = _columns(bind)
    if "penalty_pin_failed_attempts" not in existing:
        op.add_column(
            "business_settings",
            sa.Column(
                "penalty_pin_failed_attempts",
                sa.Integer(),
                nullable=False,
                server_default="0",
            ),
        )
    if "penalty_pin_locked_until" not in existing:
        op.add_column(
            "business_settings",
            sa.Column("penalty_pin_locked_until", sa.DateTime(timezone=True), nullable=True),
        )


def downgrade() -> None:
    bind = op.get_bind()
    existing = _columns(bind)
    with op.batch_alter_table("business_settings") as batch_op:
        if "penalty_pin_locked_until" in existing:
            batch_op.drop_column("penalty_pin_locked_until")
        if "penalty_pin_failed_attempts" in existing:
            batch_op.drop_column("penalty_pin_failed_attempts")
