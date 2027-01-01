"""Merge the per-branch budgets line with the public-site split line.

Both chains forked from mergebr20261 in parallel (budgetbr20261 here,
pgsplit20261 for the public-site content split). migrate_on_startup runs
`upgrade head`, which refuses multiple heads — this no-op merge reunifies
them into a single head again.
"""

from alembic import op

revision = "mergebr20262"
down_revision = ("budgetbr20261", "pgsplit20261")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
