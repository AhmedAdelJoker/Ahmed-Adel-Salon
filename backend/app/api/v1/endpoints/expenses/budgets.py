"""Per-category monthly budgets (budget vs actual).

Routed under /expenses by the package __init__.
"""

from .shared import *  # noqa: F401,F403

router = APIRouter()


@router.get("/budgets/summary")
def get_expense_budgets_summary(
    month: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Budget vs actual per category for one salon month (default: current).

    Actuals are approved money only (the same scope as every other
    expense figure); categories appear when they have a budget, spend,
    or both. Status: over >= 100% of budget, warn >= 80%, else ok.
    """
    month_start = _requested_month(month)
    # One computation shared with the needs-attention board and the owner
    # budget alerts (services.financial_summary.expense_budget_status).
    categories = expense_budget_status(db, month_start)
    return {
        "month": month_start.strftime("%Y-%m"),
        "categories": categories,
        "total_budget": float(
            sum(Decimal(str(row["budget"] or 0)) for row in categories)
        ),
        "total_actual": float(sum(Decimal(str(row["actual"])) for row in categories)),
    }


@router.put("/budgets")
def upsert_expense_budget(
    payload: ExpenseBudgetIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    category = payload.category.strip()
    if not category:
        raise HTTPException(status_code=400, detail="التصنيف مطلوب")
    row = db.query(ExpenseBudget).filter(ExpenseBudget.category == category).first()
    if row is None:
        row = ExpenseBudget(
            category=category,
            monthly_amount=payload.monthly_amount,
            created_by_user_id=current_user.id,
            updated_by_user_id=current_user.id,
        )
        db.add(row)
    else:
        row.monthly_amount = payload.monthly_amount
        row.updated_by_user_id = current_user.id
    db.commit()
    db.refresh(row)
    return {"id": row.id, "category": row.category, "monthly_amount": float(row.monthly_amount)}


@router.delete("/budgets")
def delete_expense_budget(
    category: str = Query(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    row = db.query(ExpenseBudget).filter(ExpenseBudget.category == category.strip()).first()
    deleted = row is not None
    if deleted:
        db.delete(row)
        db.commit()
    return {"ok": True, "deleted": deleted}


