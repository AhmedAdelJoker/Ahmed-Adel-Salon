"""Phase 5: per-branch expense budgets.

Adds `expense_budgets.branch_id` (NOT NULL, FK to branches) and swaps the
salon-wide `UNIQUE(category)` for `UNIQUE(category, branch_id)`. Existing
rows belong to the main branch — they were written when the salon had one
branch, so that is the truthful backfill.

SQLite cannot alter constraints in place, so its path rebuilds the (small)
table copy-and-move style. PostgreSQL alters in place. Downgrade merges
per category back to the largest row before restoring `UNIQUE(category)`.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "budgetbr20261"
down_revision = "mergebr20261"
branch_labels = None
depends_on = None

_OLD_DDL = """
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

_NEW_DDL = """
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


def _main_branch_id(bind) -> int:
    branches = sa.table("branches", sa.column("id"), sa.column("code"))
    main_id = bind.execute(
        sa.select(branches.c.id).where(branches.c.code == "main")
    ).scalar()
    if main_id is None:
        main_id = bind.execute(sa.select(branches.c.id)).scalar()
    return int(main_id)


def _dedupe_to_one_per_category(bind) -> None:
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
    if not inspector.has_table("expense_budgets"):
        return
    main_id = _main_branch_id(bind)

    if bind.dialect.name == "sqlite":
        op.execute(_NEW_DDL)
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
        op.create_index("ix_expense_budgets_category", "expense_budgets", ["category"])
        op.create_index(
            "ix_expense_budgets_branch_id", "expense_budgets", ["branch_id"]
        )
        return

    # PostgreSQL: alter in place.
    op.add_column(
        "expense_budgets", sa.Column("branch_id", sa.Integer(), nullable=True)
    )
    budgets = sa.table("expense_budgets", sa.column("branch_id"))
    bind.execute(budgets.update().values(branch_id=main_id))
    op.alter_column("expense_budgets", "branch_id", nullable=False)
    for constraint in inspector.get_unique_constraints("expense_budgets"):
        if list(constraint.get("column_names") or []) == ["category"]:
            op.drop_constraint(
                constraint["name"], "expense_budgets", type_="unique"
            )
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


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if not inspector.has_table("expense_budgets"):
        return
    _dedupe_to_one_per_category(bind)

    if bind.dialect.name == "sqlite":
        op.execute(_OLD_DDL)
        op.execute(
            "INSERT INTO expense_budgets_new "
            "(id, category, monthly_amount, created_by_user_id, "
            "updated_by_user_id, created_at, updated_at) "
            "SELECT id, category, monthly_amount, created_by_user_id, "
            "updated_by_user_id, created_at, updated_at FROM expense_budgets"
        )
        op.execute("DROP TABLE expense_budgets")
        op.execute("ALTER TABLE expense_budgets_new RENAME TO expense_budgets")
        op.create_index("ix_expense_budgets_category", "expense_budgets", ["category"])
        return

    op.drop_constraint(
        "uq_expense_budgets_category_branch", "expense_budgets", type_="unique"
    )
    op.drop_constraint(
        "fk_budgets_branch_id", "expense_budgets", type_="foreignkey"
    )
    op.drop_index("ix_expense_budgets_branch_id", table_name="expense_budgets")
    op.drop_column("expense_budgets", "branch_id")
    op.create_unique_constraint(
        "uq_expense_budgets_category", "expense_budgets", ["category"]
    )
