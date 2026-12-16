"""add created_at index to financial_rule_versions

Revision ID: frvix20261
Revises: templates20261
Create Date: 2026-12-16
"""
from alembic import op


revision = "frvix20261"
down_revision = "templates20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # The audit history filters and sorts on created_at; without this index
    # every date-range filter is a full scan of all saved versions.
    op.create_index(
        "ix_financial_rule_versions_created_at",
        "financial_rule_versions",
        ["created_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_financial_rule_versions_created_at",
        table_name="financial_rule_versions",
    )
