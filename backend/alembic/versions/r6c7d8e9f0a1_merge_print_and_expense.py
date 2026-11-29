"""Merge the print-settings and expense-governance branches.

Revision ID: r6c7d8e9f0a1
Revises: q5b6c7d8e9a1, q5e6f7a8b9c0
Create Date: 2026-11-29
"""

from alembic import op


revision = "r6c7d8e9f0a1"
down_revision = ("q5b6c7d8e9a1", "q5e6f7a8b9c0")
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Both branches only add independent columns; the merge itself needs no DDL.
    pass


def downgrade() -> None:
    pass
