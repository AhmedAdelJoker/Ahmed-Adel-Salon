"""Expense-category catalog table + category backfill (Phase 2).

Creates `expense_categories` (code/label_ar/label_en/icon/color/active/
sort), seeds the 13 canonical categories, and normalizes the stored
category text on expenses / expense_budgets / expense_recurring_templates
to canonical codes:

- Arabic labels ("رواتب") and English aliases ("salaries") become codes.
- Unknown texts stay as-is and gain their own catalog row (code == text),
  so no filter by code can hide pre-catalog rows.
- Budgets are unique per category: colliding rows merge to the most
  recently updated one.

Downgrade maps canonical codes back to Arabic labels and drops the table.
The mapping below is a frozen snapshot — migrations must not import
moving application code.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "expcat2026a"
down_revision = "attidx20261"
branch_labels = None
depends_on = None

# (code, label_ar, label_en, icon, color)
CANONICAL = [
    ("salaries", "رواتب", "Salaries", "Users", "var(--chart-2)"),
    ("rent", "إيجار", "Rent", "Building2", "var(--chart-4)"),
    ("purchases", "مشتريات", "Purchases", "Package", "var(--chart-3)"),
    ("tools", "أدوات", "Tools", "Wrench", "var(--chart-1)"),
    ("power", "كهرباء", "Electricity & Power", "TrendingUp", "var(--chart-6)"),
    ("water", "مياه", "Water", "PieChart", "var(--chart-8)"),
    ("internet", "إنترنت", "Internet", "BarChart3", "var(--chart-5)"),
    ("maintenance", "صيانة", "Maintenance", "ShieldCheck", "var(--chart-7)"),
    ("marketing", "تسويق", "Marketing", "TrendingDown", "var(--chart-1)"),
    ("hospitality", "ضيافة", "Hospitality", "Receipt", "var(--warning)"),
    ("advance", "سلف", "Advances", "DollarSign", "var(--info)"),
    ("utilities", "مرافق", "Utilities", "Zap", "var(--chart-4)"),
    ("other", "أخرى", "Other", "FileText", "var(--text-content-secondary)"),
]
CODES = {row[0] for row in CANONICAL}
LABEL_TO_CODE = {row[1]: row[0] for row in CANONICAL}
CODE_TO_LABEL = {row[0]: row[1] for row in CANONICAL}
ALIAS_TO_LABEL = {
    "salaries": "رواتب", "salary": "رواتب", "payroll": "رواتب", "wages": "رواتب",
    "rent": "إيجار", "rents": "إيجار",
    "purchases": "مشتريات", "supplies": "مشتريات", "products": "مشتريات",
    "stock": "مشتريات", "inventory": "مشتريات",
    "tools": "أدوات", "equipment": "أدوات",
    "electricity": "كهرباء", "electric": "كهرباء", "power": "كهرباء",
    "water": "مياه", "internet": "إنترنت", "wifi": "إنترنت",
    "maintenance": "صيانة", "repair": "صيانة", "repairs": "صيانة",
    "marketing": "تسويق", "ads": "تسويق", "advertising": "تسويق",
    "hospitality": "ضيافة",
    "advance": "سلف", "advances": "سلف", "loan": "سلف", "loans": "سلف",
    "utilities": "مرافق",
    "other": "أخرى", "others": "أخرى", "general": "أخرى", "misc": "أخرى",
    "miscellaneous": "أخرى",
}

MONEY_TABLES = ("expenses", "expense_recurring_templates")


def _code_for(raw) -> str:
    text = str(raw or "").strip()
    if not text:
        return "other"
    if text in CODES:
        return text
    if text in LABEL_TO_CODE:
        return LABEL_TO_CODE[text]
    label = ALIAS_TO_LABEL.get(text.lower())
    if label in LABEL_TO_CODE:
        return LABEL_TO_CODE[label]
    return text


def _label_for_code(code: str) -> str:
    return CODE_TO_LABEL.get(code, code)


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)

    op.create_table(
        "expense_categories",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("label_ar", sa.String(length=100), nullable=False),
        sa.Column("label_en", sa.String(length=100), nullable=True),
        sa.Column("icon", sa.String(length=50), nullable=True),
        sa.Column("color", sa.String(length=50), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("length(trim(code)) > 0", name="ck_expense_categories_code_nonempty"),
        sa.CheckConstraint(
            "length(trim(label_ar)) > 0", name="ck_expense_categories_label_nonempty"
        ),
        sa.UniqueConstraint("code", name="uq_expense_categories_code"),
    )
    op.create_index("ix_expense_categories_code", "expense_categories", ["code"], unique=True)
    op.create_index("ix_expense_categories_is_active", "expense_categories", ["is_active"])

    categories = sa.table(
        "expense_categories",
        sa.column("code"),
        sa.column("label_ar"),
        sa.column("label_en"),
        sa.column("icon"),
        sa.column("color"),
        sa.column("is_active"),
        sa.column("sort_order"),
    )
    for index, (code, label_ar, label_en, icon, color) in enumerate(CANONICAL):
        bind.execute(
            categories.insert().values(
                code=code, label_ar=label_ar, label_en=label_en,
                icon=icon, color=color, is_active=True, sort_order=index,
            )
        )

    # Unknown legacy texts become their own catalog rows (code == text).
    known = set(CODES)
    unknown_sort = 100
    for table_name in MONEY_TABLES + ("expense_budgets",):
        if not inspector.has_table(table_name):
            continue
        tbl = sa.table(table_name, sa.column("category"))
        for (raw,) in bind.execute(sa.select(tbl.c.category).distinct()).all():
            text = str(raw or "").strip()
            if not text or text in known or _code_for(text) != text:
                continue
            known.add(text)
            bind.execute(
                categories.insert().values(
                    code=text[:50], label_ar=_label_for_code(text)[:100],
                    label_en=None, icon="FileText",
                    color="var(--text-content-secondary)",
                    is_active=True, sort_order=unknown_sort,
                )
            )
            unknown_sort += 1

    # Normalize stored category text in the two append-only money tables.
    for table_name in MONEY_TABLES:
        if not inspector.has_table(table_name):
            continue
        tbl = sa.table(table_name, sa.column("category"))
        for (raw,) in bind.execute(sa.select(tbl.c.category).distinct()).all():
            code = _code_for(raw)
            if code != raw:
                bind.execute(
                    tbl.update().where(tbl.c.category == raw).values(category=code)
                )

    # Budgets are unique per category: merge collisions to the freshest row.
    if inspector.has_table("expense_budgets"):
        budgets = sa.table(
            "expense_budgets",
            sa.column("id"),
            sa.column("category"),
            sa.column("updated_at"),
        )
        rows = bind.execute(
            sa.select(budgets.c.id, budgets.c.category, budgets.c.updated_at)
        ).all()
        groups: dict[str, list] = {}
        for row_id, raw, updated_at in rows:
            groups.setdefault(_code_for(raw), []).append((row_id, raw, updated_at))
        for code, group in groups.items():
            if len(group) == 1:
                row_id, raw, _ = group[0]
                if code != raw:
                    bind.execute(
                        budgets.update()
                        .where(budgets.c.id == row_id)
                        .values(category=code)
                    )
                continue
            keep_id = max(group, key=lambda r: (str(r[2] or ""), r[0]))[0]
            for row_id, raw, _ in group:
                if row_id == keep_id:
                    if code != raw:
                        bind.execute(
                            budgets.update()
                            .where(budgets.c.id == row_id)
                            .values(category=code)
                        )
                else:
                    bind.execute(budgets.delete().where(budgets.c.id == row_id))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    for table_name in MONEY_TABLES + ("expense_budgets",):
        if not inspector.has_table(table_name):
            continue
        tbl = sa.table(table_name, sa.column("category"))
        for (raw,) in bind.execute(sa.select(tbl.c.category).distinct()).all():
            label = CODE_TO_LABEL.get(str(raw or "").strip())
            if label and label != raw:
                bind.execute(
                    tbl.update().where(tbl.c.category == raw).values(category=label)
                )
    op.drop_table("expense_categories")
