"""Phase 3 expense columns: category FK, branch tenancy, receipt text.

- `expenses.category_id` — FK to the Phase-2 catalog, backfilled from the
  canonical `category` code every row already carries. The string column
  stays (reports group by it; it is the denormalized code).
- `expenses.branch_id` — nullable tenancy foundation. No branches table
  exists yet and nothing filters on it; rows written today read as NULL.
- `expenses.receipt_text` — best-effort PDF text-layer snippet extracted
  at save time (services/receipt_text). NULL = not extracted.

Downgrade drops all three columns (batch mode for SQLite).
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "expfk20261"
down_revision = "expcat2026a"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if not inspector.has_table("expenses"):
        return

    # Plain ADD COLUMN on both dialects: a column-level FK cannot be added
    # to SQLite with ALTER (NotImplementedError), and batch-recreating this
    # table trips over its unnamed legacy constraints. The catalog pointer
    # is maintained by app-level resolution (services.expense_categories);
    # PostgreSQL additionally gets the real FK constraint below.
    op.add_column("expenses", sa.Column("category_id", sa.Integer(), nullable=True))
    op.add_column("expenses", sa.Column("branch_id", sa.Integer(), nullable=True))
    op.add_column("expenses", sa.Column("receipt_text", sa.Text(), nullable=True))
    if bind.dialect.name == "postgresql":
        op.create_foreign_key(
            "fk_expenses_category_id",
            "expenses",
            "expense_categories",
            ["category_id"],
            ["id"],
        )
    op.create_index("ix_expenses_category_id", "expenses", ["category_id"])
    op.create_index("ix_expenses_branch_id", "expenses", ["branch_id"])

    if not inspector.has_table("expense_categories"):
        return
    categories = sa.table(
        "expense_categories",
        sa.column("id"),
        sa.column("code"),
        sa.column("label_ar"),
        sa.column("label_en"),
        sa.column("icon"),
        sa.column("color"),
        sa.column("is_active"),
        sa.column("sort_order"),
    )
    expenses = sa.table(
        "expenses", sa.column("category"), sa.column("category_id")
    )
    known = {
        code: cid
        for cid, code in bind.execute(
            sa.select(categories.c.id, categories.c.code)
        ).all()
    }
    for (raw,) in bind.execute(sa.select(expenses.c.category).distinct()).all():
        code = str(raw or "").strip()
        if not code:
            continue
        if code not in known:
            bind.execute(
                categories.insert().values(
                    code=code[:50],
                    label_ar=code[:100],
                    label_en=None,
                    icon="FileText",
                    color="var(--text-content-secondary)",
                    is_active=True,
                    sort_order=100,
                )
            )
            known[code] = bind.execute(
                sa.select(categories.c.id).where(categories.c.code == code)
            ).scalar()
        bind.execute(
            expenses.update()
            .where(expenses.c.category == raw)
            .values(category_id=known[code])
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if not inspector.has_table("expenses"):
        return
    if bind.dialect.name == "postgresql":
        op.drop_constraint("fk_expenses_category_id", "expenses", type_="foreignkey")
    # Indexes on the columns block SQLite's DROP COLUMN — remove them first.
    index_names = {i["name"] for i in inspector.get_indexes("expenses")}
    for idx in ("ix_expenses_category_id", "ix_expenses_branch_id"):
        if idx in index_names:
            op.drop_index(idx, table_name="expenses")
    cols = {c["name"] for c in inspector.get_columns("expenses")}
    # Batch-recreating this table trips over its unnamed legacy constraints,
    # so drop plainly: SQLite >= 3.35 supports DROP COLUMN natively.
    for name in ("receipt_text", "branch_id", "category_id"):
        if name not in cols:
            continue
        if bind.dialect.name == "sqlite":
            op.execute(f"ALTER TABLE expenses DROP COLUMN {name}")
        else:
            op.drop_column("expenses", name)
