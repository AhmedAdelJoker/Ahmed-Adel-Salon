"""Expense-category catalog: canonical codes, seeding and resolution.

Before Phase 2 the category was free text duplicated in three places: the
frontend constants, `app.utils.expense_labels`, and whatever string a
client happened to send ("رواتب" in one row, "salaries" in another, a typo
in a third — each splitting the reports). This module is now the single
backend source of truth:

- `CANONICAL_CATEGORIES` — the 13 governed categories with their stable
  codes. The catalog table is seeded from it; the migration freezes its
  own copy (migrations must not import moving app code).
- `code_for_category(raw)` — resolves any legacy spelling (Arabic label,
  English alias, or an already-canonical code) to the stored code.
  Unknown texts pass through unchanged: they become their own code.
- `seed_catalog(db)` — idempotent: inserts missing canonical rows plus a
  catalog row per distinct legacy category already present in the money
  tables, so filters by code never hide pre-catalog rows.
"""

from sqlalchemy.orm import Session

from app.models.expense import Expense
from app.models.expense_budget import ExpenseBudget
from app.models.expense_category import ExpenseCategory
from app.models.expense_recurring_template import ExpenseRecurringTemplate
from app.utils.expense_labels import EXPENSE_CATEGORY_AR, expense_label_ar

CANONICAL_CATEGORIES: list[dict] = [
    {"code": "salaries", "label_ar": "رواتب", "label_en": "Salaries", "icon": "Users", "color": "var(--chart-2)"},
    {"code": "rent", "label_ar": "إيجار", "label_en": "Rent", "icon": "Building2", "color": "var(--chart-4)"},
    {"code": "purchases", "label_ar": "مشتريات", "label_en": "Purchases", "icon": "Package", "color": "var(--chart-3)"},
    {"code": "tools", "label_ar": "أدوات", "label_en": "Tools", "icon": "Wrench", "color": "var(--chart-1)"},
    {"code": "power", "label_ar": "كهرباء", "label_en": "Electricity & Power", "icon": "TrendingUp", "color": "var(--chart-6)"},
    {"code": "water", "label_ar": "مياه", "label_en": "Water", "icon": "PieChart", "color": "var(--chart-8)"},
    {"code": "internet", "label_ar": "إنترنت", "label_en": "Internet", "icon": "BarChart3", "color": "var(--chart-5)"},
    {"code": "maintenance", "label_ar": "صيانة", "label_en": "Maintenance", "icon": "ShieldCheck", "color": "var(--chart-7)"},
    {"code": "marketing", "label_ar": "تسويق", "label_en": "Marketing", "icon": "TrendingDown", "color": "var(--chart-1)"},
    {"code": "hospitality", "label_ar": "ضيافة", "label_en": "Hospitality", "icon": "Receipt", "color": "var(--warning)"},
    {"code": "advance", "label_ar": "سلف", "label_en": "Advances", "icon": "DollarSign", "color": "var(--info)"},
    {"code": "utilities", "label_ar": "مرافق", "label_en": "Utilities", "icon": "Zap", "color": "var(--chart-4)"},
    {"code": "other", "label_ar": "أخرى", "label_en": "Other", "icon": "FileText", "color": "var(--text-content-secondary)"},
]

_CODE_BY_LABEL_AR = {row["label_ar"]: row["code"] for row in CANONICAL_CATEGORIES}
CANONICAL_CODES = [row["code"] for row in CANONICAL_CATEGORIES]


def code_for_category(raw: object) -> str:
    """Resolve any stored/spelled category to its canonical code.

    Canonical codes and unknown texts (custom categories) pass through;
    Arabic labels and English aliases map to the governed code. Empty
    becomes "other".
    """
    text = str(raw or "").strip()
    if not text:
        return "other"
    if text in CANONICAL_CODES:
        return text
    if text in _CODE_BY_LABEL_AR:
        return _CODE_BY_LABEL_AR[text]
    label = EXPENSE_CATEGORY_AR.get(text.lower())
    if label and label in _CODE_BY_LABEL_AR:
        return _CODE_BY_LABEL_AR[label]
    return text


def resolve_category_id(db: Session, raw: object) -> int | None:
    """Catalog id for a category value, seeding the catalog first if needed.

    Returns None only when the catalog row cannot be found even after
    seeding (defensive: the string column remains the stored truth).
    Caller owns the transaction — this flushes, never commits.
    """
    code = code_for_category(raw)
    seed_catalog(db)
    row = (
        db.query(ExpenseCategory.id)
        .filter(ExpenseCategory.code == code)
        .first()
    )
    if row:
        return int(row[0])
    # The expense carrying this text may not be flushed yet (create path),
    # so the legacy scan in seed_catalog could not see it. Insert directly.
    created = ExpenseCategory(
        code=code,
        label_ar=expense_label_ar(code),
        label_en=None,
        icon="FileText",
        color="var(--text-content-secondary)",
        is_active=True,
        sort_order=100,
    )
    db.add(created)
    db.flush()
    return int(created.id)


def seed_catalog(db: Session) -> None:
    """Idempotently populate the catalog. Caller commits."""
    existing = {
        row[0] for row in db.query(ExpenseCategory.code).all()
    }
    for index, row in enumerate(CANONICAL_CATEGORIES):
        if row["code"] in existing:
            continue
        db.add(
            ExpenseCategory(
                code=row["code"],
                label_ar=row["label_ar"],
                label_en=row["label_en"],
                icon=row["icon"],
                color=row["color"],
                is_active=True,
                sort_order=index,
            )
        )
        existing.add(row["code"])

    # Legacy/custom texts already carrying money become their own catalog
    # row (code == the raw text), ordered after the canonical thirteen.
    legacy: list[str] = []
    for model in (Expense, ExpenseBudget, ExpenseRecurringTemplate):
        for (value,) in db.query(model.category).distinct().all():
            text = str(value or "").strip()
            if text and code_for_category(text) == text and text not in existing and text not in legacy:
                legacy.append(text)
    for offset, text in enumerate(sorted(legacy)):
        db.add(
            ExpenseCategory(
                code=text,
                label_ar=expense_label_ar(text),
                label_en=None,
                icon="FileText",
                color="var(--text-content-secondary)",
                is_active=True,
                sort_order=100 + offset,
            )
        )
        existing.add(text)
    db.flush()
