"""Merge the branches-phase4 and HR work-days revision lines.

`command.upgrade(config, "head")` in migrate_on_startup refuses to run
with multiple heads, and the two lines developed in parallel:
expenses (… → expcat2026a → expfk20261 → brnch20261) and HR work-days
(… → hrcols20261 → hrwd20261). This no-op merge reunifies them into a
single head; both lines' upgrades have already run independently.
"""

from alembic import op

revision = "mergebr20261"
down_revision = ("brnch20261", "hrwd20261")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
