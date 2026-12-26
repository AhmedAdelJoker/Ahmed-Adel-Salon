from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Integer,
    String,
)
from sqlalchemy.sql import func

from app.db.base_class import Base


class ExpenseCategory(Base):
    """Reference catalog for expense categories (Phase 2).

    `code` is the stable machine key stored on expenses.category
    ("salaries", "rent", ...); `label_ar`/`label_en` are display names.
    Legacy rows whose category text matches no canonical code keep their
    raw text as their own code (seeded as inactive-agnostic catalog rows
    by `app.services.expense_categories.seed_catalog`), so a filter by
    code can never silently hide pre-catalog money.
    """

    __tablename__ = "expense_categories"
    __table_args__ = (
        CheckConstraint("length(trim(code)) > 0", name="ck_expense_categories_code_nonempty"),
        CheckConstraint(
            "length(trim(label_ar)) > 0", name="ck_expense_categories_label_nonempty"
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(50), nullable=False, unique=True, index=True)
    label_ar = Column(String(100), nullable=False)
    label_en = Column(String(100), nullable=True)
    # Lucide icon name + CSS colour token, mirrored from the frontend
    # display maps in features/expenses/constants.ts.
    icon = Column(String(50), nullable=True)
    color = Column(String(50), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True, index=True)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
