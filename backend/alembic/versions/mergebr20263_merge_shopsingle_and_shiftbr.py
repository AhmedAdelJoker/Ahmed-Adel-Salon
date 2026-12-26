"""Merge the shop-settings single-source line with the pos-shift branch line.

Two migrations branched from mergebr20262 in parallel (shopsingle20261 here,
shiftbr20261 on the branch-scoping work). This merge revision reunites them
into the single head the startup migrator and CI expect; it changes no schema.

Revision ID: mergebr20263
Revises: shopsingle20261, shiftbr20261
"""

revision = "mergebr20263"
down_revision = ("shopsingle20261", "shiftbr20261")
branch_labels = None
depends_on = None


def upgrade():
    pass


def downgrade():
    pass
