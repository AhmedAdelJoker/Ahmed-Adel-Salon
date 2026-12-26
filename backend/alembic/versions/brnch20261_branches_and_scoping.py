"""Phase 4 branches: catalog table, user pin, expense backfill.

- `branches` table seeded with the main branch.
- `users.branch_id` — NULL = unrestricted (all branches), as the Phase-3
  foundation intended.
- `expense_recurring_templates.branch_id` — the branch generated expenses
  belong to (NULL = main).
- `expenses.branch_id` backfilled to the main branch where NULL, so every
  pre-existing row scopes somewhere concrete.

FK columns are plain on SQLite (ALTER cannot add constraints there) and
real FKs on PostgreSQL — same pattern as expfk20261.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "brnch20261"
down_revision = "expfk20261"
branch_labels = None
depends_on = None


def _has_column(inspector, table_name: str, column_name: str) -> bool:
    return column_name in {c["name"] for c in inspector.get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)

    op.create_table(
        "branches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("name_ar", sa.String(length=100), nullable=False),
        sa.Column("name_en", sa.String(length=100), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("length(trim(code)) > 0", name="ck_branches_code_nonempty"),
        sa.CheckConstraint(
            "length(trim(name_ar)) > 0", name="ck_branches_name_nonempty"
        ),
        sa.UniqueConstraint("code", name="uq_branches_code"),
    )
    op.create_index("ix_branches_code", "branches", ["code"], unique=True)
    op.create_index("ix_branches_is_active", "branches", ["is_active"])

    branches = sa.table(
        "branches",
        sa.column("id"),
        sa.column("code"),
        sa.column("name_ar"),
        sa.column("name_en"),
        sa.column("is_active"),
        sa.column("sort_order"),
    )
    count = bind.execute(sa.select(sa.func.count()).select_from(branches)).scalar()
    if not count:
        bind.execute(
            branches.insert().values(
                code="main",
                name_ar="الفرع الرئيسي",
                name_en="Main Branch",
                is_active=True,
                sort_order=0,
            )
        )
    main_id = bind.execute(
        sa.select(branches.c.id).where(branches.c.code == "main")
    ).scalar()

    if not _has_column(inspector, "users", "branch_id"):
        op.add_column("users", sa.Column("branch_id", sa.Integer(), nullable=True))
        op.create_index("ix_users_branch_id", "users", ["branch_id"])
        if bind.dialect.name == "postgresql":
            op.create_foreign_key(
                "fk_users_branch_id", "users", "branches", ["branch_id"], ["id"]
            )

    if inspector.has_table("expense_recurring_templates") and not _has_column(
        inspector, "expense_recurring_templates", "branch_id"
    ):
        op.add_column(
            "expense_recurring_templates",
            sa.Column("branch_id", sa.Integer(), nullable=True),
        )
        op.create_index(
            "ix_expense_recurring_templates_branch_id",
            "expense_recurring_templates",
            ["branch_id"],
        )
        if bind.dialect.name == "postgresql":
            op.create_foreign_key(
                "fk_recurring_branch_id",
                "expense_recurring_templates",
                "branches",
                ["branch_id"],
                ["id"],
            )

    if inspector.has_table("expenses") and _has_column(inspector, "expenses", "branch_id"):
        expenses = sa.table("expenses", sa.column("branch_id"))
        bind.execute(
            expenses.update()
            .where(expenses.c.branch_id.is_(None))
            .values(branch_id=main_id)
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    is_pg = bind.dialect.name == "postgresql"

    if inspector.has_table("expense_recurring_templates") and _has_column(
        inspector, "expense_recurring_templates", "branch_id"
    ):
        if is_pg:
            op.drop_constraint(
                "fk_recurring_branch_id",
                "expense_recurring_templates",
                type_="foreignkey",
            )
        idx = {
            i["name"]
            for i in inspector.get_indexes("expense_recurring_templates")
        }
        if "ix_expense_recurring_templates_branch_id" in idx:
            op.drop_index(
                "ix_expense_recurring_templates_branch_id",
                table_name="expense_recurring_templates",
            )
        if is_pg:
            op.drop_column("expense_recurring_templates", "branch_id")
        else:
            op.execute(
                "ALTER TABLE expense_recurring_templates DROP COLUMN branch_id"
            )

    if _has_column(inspector, "users", "branch_id"):
        if is_pg:
            op.drop_constraint("fk_users_branch_id", "users", type_="foreignkey")
        idx = {i["name"] for i in inspector.get_indexes("users")}
        if "ix_users_branch_id" in idx:
            op.drop_index("ix_users_branch_id", table_name="users")
        if is_pg:
            op.drop_column("users", "branch_id")
        else:
            op.execute("ALTER TABLE users DROP COLUMN branch_id")

    if inspector.has_table("branches"):
        op.drop_table("branches")
