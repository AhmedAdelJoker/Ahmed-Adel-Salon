"""Phase 6: pos_shifts.branch_id — branch attribution for revenue.

The single-open-shift invariant (Req B4) stays salon-wide; the branch is
stamped from the opener (forced pin → requested → main) so historical
revenue can be scoped by branch through the shift join in
`financial_summary.invoice_scope`. Existing shifts backfill to main.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "shiftbr20261"
down_revision = "shopsingle20261"
branch_labels = None
depends_on = None


def _has_column(inspector, table_name: str, column_name: str) -> bool:
    return column_name in {c["name"] for c in inspector.get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if not inspector.has_table("pos_shifts"):
        return
    if not _has_column(inspector, "pos_shifts", "branch_id"):
        op.add_column(
            "pos_shifts", sa.Column("branch_id", sa.Integer(), nullable=True)
        )
        op.create_index("ix_pos_shifts_branch_id", "pos_shifts", ["branch_id"])
        if bind.dialect.name == "postgresql":
            op.create_foreign_key(
                "fk_pos_shifts_branch_id",
                "pos_shifts",
                "branches",
                ["branch_id"],
                ["id"],
            )

    branches = sa.table("branches", sa.column("id"), sa.column("code"))
    shifts = sa.table("pos_shifts", sa.column("branch_id"))
    main_id = bind.execute(
        sa.select(branches.c.id).where(branches.c.code == "main")
    ).scalar()
    if main_id is not None:
        bind.execute(
            shifts.update()
            .where(shifts.c.branch_id.is_(None))
            .values(branch_id=main_id)
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if not inspector.has_table("pos_shifts"):
        return
    if bind.dialect.name == "postgresql" and _has_column(
        inspector, "pos_shifts", "branch_id"
    ):
        op.drop_constraint(
            "fk_pos_shifts_branch_id", "pos_shifts", type_="foreignkey"
        )
    index_names = {i["name"] for i in inspector.get_indexes("pos_shifts")}
    if "ix_pos_shifts_branch_id" in index_names:
        op.drop_index("ix_pos_shifts_branch_id", table_name="pos_shifts")
    if _has_column(inspector, "pos_shifts", "branch_id"):
        if bind.dialect.name == "sqlite":
            op.execute("ALTER TABLE pos_shifts DROP COLUMN branch_id")
        else:
            op.drop_column("pos_shifts", "branch_id")
