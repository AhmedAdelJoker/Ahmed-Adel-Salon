"""Merge the totp-length branch with the parallel phase-3 branch.

Revision ID: d9e0f1a2b3c4
Revises: b8c9d0e1f2a3, c8d9e0f1a2b3

Two sessions branched from a7b8c9d0e1f2/f4a5b6c7d8e9 in parallel again.
Empty mergepoint — no schema change of its own.
"""

revision = "d9e0f1a2b3c4"
down_revision = ("b8c9d0e1f2a3", "c8d9e0f1a2b3")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
