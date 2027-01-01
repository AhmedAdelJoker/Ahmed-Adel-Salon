"""Recurring expense templates and on-demand generation.

Routed under /expenses by the package __init__.
"""

from .shared import *  # noqa: F401,F403

router = APIRouter()


def _serialize_recurring(template: ExpenseRecurringTemplate) -> dict:
    return {
        "id": template.id,
        "title": template.title,
        "amount": float(template.amount or 0),
        "category": template.category,
        "description": template.description,
        "recipient_name": template.recipient_name,
        "payment_method": template.payment_method,
        "frequency": template.frequency,
        "day_of_month": template.day_of_month,
        "weekday": template.weekday,
        "start_date": template.start_date.isoformat() if template.start_date else None,
        "end_date": template.end_date.isoformat() if template.end_date else None,
        "is_active": bool(template.is_active),
        "last_generated_date": template.last_generated_date.isoformat() if template.last_generated_date else None,
        "next_due_date": (next_due_date(template).isoformat() if template.is_active else None),
        "created_by_user_id": template.created_by_user_id,
    }


@router.get("/recurring")
def list_expense_recurring(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    rows = (
        db.query(ExpenseRecurringTemplate)
        .order_by(ExpenseRecurringTemplate.id.desc())
        .all()
    )
    return [_serialize_recurring(row) for row in rows]


@router.post("/recurring", status_code=status.HTTP_201_CREATED)
def create_expense_recurring(
    payload: ExpenseRecurringCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    values = validate_template_values(payload.model_dump())
    # Recipient is required for the same categories as a manual expense.
    if expense_label_ar(values.get("category")) in {"إيجار", "مشتريات"} and not (values.get("recipient_name") or "").strip():
        raise HTTPException(status_code=400, detail="اسم المستفيد/المورد مطلوب لفئة الإيجار والمشتريات")
    template = ExpenseRecurringTemplate(created_by_user_id=current_user.id, **values)
    db.add(template)
    db.commit()
    db.refresh(template)
    return _serialize_recurring(template)


@router.patch("/recurring/{template_id}")
def update_expense_recurring(
    template_id: int,
    payload: ExpenseRecurringUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    template = db.query(ExpenseRecurringTemplate).filter(ExpenseRecurringTemplate.id == template_id).first()
    if template is None:
        raise HTTPException(status_code=404, detail="القالب غير موجود")
    updates = {k: v for k, v in payload.model_dump(exclude_unset=True).items()}
    merged = {
        "frequency": updates.get("frequency", template.frequency),
        "day_of_month": updates.get("day_of_month", template.day_of_month),
        "weekday": updates.get("weekday", template.weekday),
        "payment_method": updates.get("payment_method", template.payment_method),
        "start_date": updates.get("start_date", template.start_date),
        "end_date": updates.get("end_date", template.end_date),
    }
    validated = validate_template_values(merged)
    for key, value in {**updates, **validated}.items():
        setattr(template, key, value)
    db.commit()
    db.refresh(template)
    return _serialize_recurring(template)


@router.delete("/recurring/{template_id}")
def deactivate_expense_recurring(
    template_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    template = db.query(ExpenseRecurringTemplate).filter(ExpenseRecurringTemplate.id == template_id).first()
    if template is None:
        raise HTTPException(status_code=404, detail="القالب غير موجود")
    template.is_active = False
    db.commit()
    db.refresh(template)
    return _serialize_recurring(template)


@router.post("/recurring/{template_id}/generate")
def generate_expense_recurring(
    template_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    template = db.query(ExpenseRecurringTemplate).filter(ExpenseRecurringTemplate.id == template_id).first()
    if template is None:
        raise HTTPException(status_code=404, detail="القالب غير موجود")
    created = generate_due_expenses(db, templates=[template], on_locked="raise")
    db.commit()
    return {
        "created": len(created),
        "expenses": [
            {"id": e.id, "amount": float(e.amount or 0), "status": e.status, "business_date": e.business_date.isoformat() if e.business_date else None}
            for e in created
        ],
        "template": _serialize_recurring(template),
    }


