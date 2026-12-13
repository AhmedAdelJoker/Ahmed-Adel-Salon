"""Remove branch tenancy (Phase 4-6 rollback by owner decision).

The salon runs a single branch; the branch plumbing built in
brnch20261 / budgetbr20261 / shiftbr20261 is being stripped at the code
level, and this migration drops its schema footprint:

- `branches` table dropped (all rows were the seeded main branch in
  practice; anything else is preserved in git history if ever needed).
- `branch_id` columns dropped from expenses, expense_budgets,
  expense_recurring_templates, pos_shifts and users.
- expense_budgets returns to UNIQUE(category): per-category duplicates
  merge to the largest budget first (the take the salon actually ran on).

Downgrade recreates the table/columns and backfills the main branch —
the exact inverse, so this stays a reversible decision.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "nobranch20261"
down_revision = "mergebr20263"
branch_labels = None
depends_on = None

_BUDGETS_OLD_DDL = """
CREATE TABLE expense_budgets_new (
    id INTEGER NOT NULL,
    category VARCHAR(100) NOT NULL,
    monthly_amount NUMERIC(12, 2) NOT NULL,
    created_by_user_id INTEGER,
    updated_by_user_id INTEGER,
    created_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
    updated_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_expense_budgets_amount_positive CHECK (monthly_amount > 0),
    FOREIGN KEY(created_by_user_id) REFERENCES users (id),
    FOREIGN KEY(updated_by_user_id) REFERENCES users (id),
    UNIQUE (category)
)
"""

_BUDGETS_NEW_DDL = """
CREATE TABLE expense_budgets_new (
    id INTEGER NOT NULL,
    category VARCHAR(100) NOT NULL,
    branch_id INTEGER NOT NULL REFERENCES branches (id),
    monthly_amount NUMERIC(12, 2) NOT NULL,
    created_by_user_id INTEGER,
    updated_by_user_id INTEGER,
    created_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
    updated_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_expense_budgets_amount_positive CHECK (monthly_amount > 0),
    FOREIGN KEY(created_by_user_id) REFERENCES users (id),
    FOREIGN KEY(updated_by_user_id) REFERENCES users (id),
    UNIQUE (category, branch_id)
)
"""


def _has_column(inspector, table_name: str, column_name: str) -> bool:
    return column_name in {c["name"] for c in inspector.get_columns(table_name)}


def _drop_branch_column(bind, inspector, table: str, fk_name: str | None) -> None:
    if not inspector.has_table(table) or not _has_column(inspector, table, "branch_id"):
        return
    if bind.dialect.name == "postgresql" and fk_name:
        op.drop_constraint(fk_name, table, type_="foreignkey")
    index_names = {i["name"] for i in inspector.get_indexes(table)}
    for idx in (f"ix_{table}_branch_id",):
        if idx in index_names:
            op.drop_index(idx, table_name=table)
    if bind.dialect.name == "sqlite":
        op.execute(f"ALTER TABLE {table} DROP COLUMN branch_id")
    else:
        op.drop_column(table, "branch_id")


def _dedupe_budgets(bind) -> None:
    budgets = sa.table(
        "expense_budgets",
        sa.column("id"),
        sa.column("category"),
        sa.column("monthly_amount"),
    )
    groups: dict[str, list] = {}
    for row_id, category, amount in bind.execute(
        sa.select(budgets.c.id, budgets.c.category, budgets.c.monthly_amount)
    ).all():
        groups.setdefault(str(category), []).append((row_id, amount))
    for group in groups.values():
        if len(group) < 2:
            continue
        keep_id = max(group, key=lambda r: (float(r[1] or 0), r[0]))[0]
        for row_id, _amount in group:
            if row_id != keep_id:
                bind.execute(budgets.delete().where(budgets.c.id == row_id))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)

    # Budgets first: their unique swap drops the FK into branches.
    if inspector.has_table("expense_budgets"):
        _dedupe_budgets(bind)
        if bind.dialect.name == "sqlite":
            op.execute(_BUDGETS_OLD_DDL)
            op.execute(
                "INSERT INTO expense_budgets_new "
                "(id, category, monthly_amount, created_by_user_id, updated_by_user_id, "
                "created_at, updated_at) "
                "SELECT id, category, monthly_amount, created_by_user_id, "
                "updated_by_user_id, created_at, updated_at FROM expense_budgets"
            )
            op.execute("DROP TABLE expense_budgets")
            op.execute("ALTER TABLE expense_budgets_new RENAME TO expense_budgets")
            op.create_index(
                "ix_expense_budgets_category", "expense_budgets", ["category"]
            )
        else:
            op.drop_constraint(
                "uq_expense_budgets_category_branch",
                "expense_budgets",
                type_="unique",
            )
            op.drop_constraint(
                "fk_budgets_branch_id", "expense_budgets", type_="foreignkey"
            )
            op.drop_index(
                "ix_expense_budgets_branch_id", table_name="expense_budgets"
            )
            op.drop_column("expense_budgets", "branch_id")
            op.create_unique_constraint(
                "uq_expense_budgets_category", "expense_budgets", ["category"]
            )

    _drop_branch_column(bind, inspector, "pos_shifts", "fk_pos_shifts_branch_id")
    _drop_branch_column(
        bind, inspector, "expense_recurring_templates", "fk_recurring_branch_id"
    )
    _drop_branch_column(bind, inspector, "users", "fk_users_branch_id")
    _drop_branch_column(bind, inspector, "expenses", None)

    if inspector.has_table("branches"):
        op.drop_table("branches")


def downgrade() -> None:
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

    def _add(table: str, fk_name: str | None) -> None:
        if not inspector.has_table(table) or _has_column(inspector, table, "branch_id"):
            return
        op.add_column(table, sa.Column("branch_id", sa.Integer(), nullable=True))
        op.create_index(f"ix_{table}_branch_id", table, ["branch_id"])
        if bind.dialect.name == "postgresql" and fk_name:
            op.create_foreign_key(
                fk_name, table, "branches", ["branch_id"], ["id"]
            )

    for table, fk in (
        ("expenses", None),
        ("pos_shifts", "fk_pos_shifts_branch_id"),
        ("expense_recurring_templates", "fk_recurring_branch_id"),
        ("users", "fk_users_branch_id"),
    ):
        _add(table, fk)
        if table == "users":
            continue  # NULL pin = unrestricted; nothing to backfill
        if inspector.has_table(table):
            tbl = sa.table(table, sa.column("branch_id"))
            bind.execute(tbl.update().values(branch_id=main_id))

    if inspector.has_table("expense_budgets"):
        if bind.dialect.name == "sqlite":
            op.execute(_BUDGETS_NEW_DDL)
            bind.execute(
                sa.text(
                    "INSERT INTO expense_budgets_new "
                    "(id, category, branch_id, monthly_amount, created_by_user_id, "
                    "updated_by_user_id, created_at, updated_at) "
                    "SELECT id, category, :main_id, monthly_amount, created_by_user_id, "
                    "updated_by_user_id, created_at, updated_at FROM expense_budgets"
                ),
                {"main_id": main_id},
            )
            op.execute("DROP TABLE expense_budgets")
            op.execute("ALTER TABLE expense_budgets_new RENAME TO expense_budgets")
            op.create_index(
                "ix_expense_budgets_category", "expense_budgets", ["category"]
            )
            op.create_index(
                "ix_expense_budgets_branch_id", "expense_budgets", ["branch_id"]
            )
        else:
            op.drop_constraint(
                "uq_expense_budgets_category", "expense_budgets", type_="unique"
            )
            op.add_column(
                "expense_budgets",
                sa.Column("branch_id", sa.Integer(), nullable=True),
            )
            budgets = sa.table("expense_budgets", sa.column("branch_id"))
            bind.execute(budgets.update().values(branch_id=main_id))
            op.alter_column("expense_budgets", "branch_id", nullable=False)
            op.create_unique_constraint(
                "uq_expense_budgets_category_branch",
                "expense_budgets",
                ["category", "branch_id"],
            )
            op.create_foreign_key(
                "fk_budgets_branch_id",
                "expense_budgets",
                "branches",
                ["branch_id"],
                ["id"],
            )
            op.create_index(
                "ix_expense_budgets_branch_id", "expense_budgets", ["branch_id"]
            )
