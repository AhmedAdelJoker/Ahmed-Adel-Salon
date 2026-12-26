"""Expense-category catalog endpoint.

Routed under /expenses by the package __init__. The catalog is reference
data: reading it seeds any missing canonical rows (and rows for legacy
category texts already carrying money) so a fresh install works without
waiting for the migration, and the seed is idempotent thereafter.
"""

from .shared import *  # noqa: F401,F403

from app.models.expense_category import ExpenseCategory
from app.schemas.expense import ExpenseCategoryRead
from app.services.expense_categories import seed_catalog

router = APIRouter()


@router.get("/categories", response_model=list[ExpenseCategoryRead])
def list_expense_categories(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    seed_catalog(db)
    db.commit()
    return (
        db.query(ExpenseCategory)
        .filter(ExpenseCategory.is_active.is_(True))
        .order_by(ExpenseCategory.sort_order.asc(), ExpenseCategory.id.asc())
        .all()
    )
