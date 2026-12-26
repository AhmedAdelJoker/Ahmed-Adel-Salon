"""add appointment_templates to business_settings

Revision ID: templates20261
Revises: chairs20261
Create Date: 2026-12-14
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "templates20261"
down_revision = "chairs20261"
branch_labels = None
depends_on = None


def _column_names(bind, table_name: str) -> set[str]:
    if table_name not in set(inspect(bind).get_table_names()):
        return set()
    return {c["name"] for c in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    # A small owner-managed list of saved service bundles. JSON keeps the
    # first version schema-free; it is validated at the API boundary.
    # Guarded: a legacy packaged DB stamped at chairs20261 may not carry
    # business_settings yet (migrate_on_startup stamps then upgrades).
    bind = op.get_bind()
    if "appointment_templates" in _column_names(bind, "business_settings"):
        return
    if "business_settings" not in set(inspect(bind).get_table_names()):
        return
    op.add_column(
        "business_settings",
        sa.Column("appointment_templates", sa.JSON(), nullable=True),
    )


def downgrade() -> None:
    bind = op.get_bind()
    if "appointment_templates" in _column_names(bind, "business_settings"):
        op.drop_column("business_settings", "appointment_templates")
