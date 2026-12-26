"""Merge the front-desk session-check branch with the payroll phase branch.

Revision ID: m1a2b3c4d5e6
Revises: q1b2c3d4e5f6, f3a4b5c6d7e8

Two sessions branched migrations from p0a1b2c3d4e5 in parallel:
q1b2c3d4e5f6 (service_sessions CHECK, off p0a1b2c3d4e6) and
f3a4b5c6d7e8 (phase 0/1 money safety). This empty mergepoint reunites
them into a single head; no schema change of its own.
"""

revision = "m1a2b3c4d5e6"
down_revision = ("q1b2c3d4e5f6", "f3a4b5c6d7e8")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
