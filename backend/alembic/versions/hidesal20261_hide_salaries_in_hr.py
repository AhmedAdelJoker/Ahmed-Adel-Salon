"""hide_salaries_in_hr toggle on business_settings (F-10).

Optional salary hiding in the HR tables: when true, the frontend masks
salary columns for non-owner/admin viewers. Storage-only flag — the
backend never masks values itself (GET /employees already gates salaries
by role; the toggle is a presentation-layer privacy preference).

Guarded like pinlk20261: create_all-built databases already carry the
column from the live models, migrated ones do not — both must pass. The
table itself is inspect-first like droptimeoff20261: the legacy
stamp+upgrade route can land here against a database without
business_settings at all, and there is nothing to add.

Revision ID: hidesal20261
Revises: droptimeoff20261
Create Date: 2026-12-19
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "hidesal20261"
down_revision = "droptimeoff20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if "business_settings" not in inspector.get_table_names():
        return
    existing = {c["name"] for c in inspector.get_columns("business_settings")}
    if "hide_salaries_in_hr" not in existing:
        op.add_column(
            "business_settings",
            sa.Column(
                "hide_salaries_in_hr",
                sa.Boolean(),
                nullable=False,
                server_default="0",
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if "business_settings" not in inspector.get_table_names():
        return
    existing = {c["name"] for c in inspector.get_columns("business_settings")}
    with op.batch_alter_table("business_settings") as batch_op:
        if "hide_salaries_in_hr" in existing:
            batch_op.drop_column("hide_salaries_in_hr")
