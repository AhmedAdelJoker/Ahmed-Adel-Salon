"""Recurring expense templates (Phase 3).

Rent, subscriptions and the like repeat on a calendar. A template
declares the rhythm; generation materialises each due occurrence as a
normal Expense through the same approval rules as a hand-entered one
(owner/admin auto-approval below the Maker-Checker limit, pending
above it or from non-approvers — see expenses.create_expense), linked
back with reference_type='recurring'. That link plus
`last_generated_date` makes generation idempotent: re-running for an
already-generated due date creates nothing, so the daily scheduler
job, a manual "generate now", and a retry all converge on one expense
per due date.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.clock import salon_now
from app.crud.core_business import create_cash_transaction
from app.models.expense import Expense
from app.models.expense_recurring_template import ExpenseRecurringTemplate
from app.models.user import User
from app.services.expense_categories import resolve_category_id
from app.services.expense_governance import month_is_approved, requires_second_approver
from app.services.financial_policy import get_financial_policy

logger = logging.getLogger(__name__)

ALLOWED_PAYMENT_METHODS = {"cash", "card", "bank_transfer", "wallet"}
MAX_CATCHUP_PER_TEMPLATE = 12


def validate_template_values(values: dict) -> dict:
    """Normalise + cross-check template fields; 400 on any violation."""
    clean = dict(values)
    if clean.get("payment_method") is not None:
        method = str(clean["payment_method"]).strip().lower()
        if method not in ALLOWED_PAYMENT_METHODS:
            raise HTTPException(status_code=400, detail="طريقة الدفع غير مدعومة")
        clean["payment_method"] = method
    frequency = clean.get("frequency")
    if frequency == "monthly":
        if clean.get("day_of_month") is None:
            raise HTTPException(status_code=400, detail="يوم الاستحقاق الشهري مطلوب (1-28)")
        clean["weekday"] = None
    elif frequency == "weekly":
        if clean.get("weekday") is None:
            raise HTTPException(status_code=400, detail="يوم الأسبوع مطلوب للاستحقاق الأسبوعي")
        clean["day_of_month"] = None
    start = clean.get("start_date")
    end = clean.get("end_date")
    if start is not None and end is not None and end < start:
        raise HTTPException(status_code=400, detail="تاريخ الانتهاء قبل تاريخ البداية")
    return clean


def _due_dates(template: ExpenseRecurringTemplate, upto: date) -> list[date]:
    """All due dates in [start, min(upto, end)] not yet generated."""
    start = template.start_date
    if template.last_generated_date is not None:
        start = max(start, template.last_generated_date + timedelta(days=1))
    limit = upto
    if template.end_date is not None:
        limit = min(limit, template.end_date)
    if start > limit:
        return []

    dues: list[date] = []
    if template.frequency == "monthly":
        day = template.day_of_month or start.day
        cursor = date(start.year, start.month, 1)
        while cursor <= limit:
            due = date(cursor.year, cursor.month, day)
            if start <= due <= limit:
                dues.append(due)
            cursor = date(cursor.year + (1 if cursor.month == 12 else 0), 1 if cursor.month == 12 else cursor.month + 1, 1)
    else:  # weekly
        offset = (template.weekday - start.weekday()) % 7
        due = start + timedelta(days=offset)
        while due <= limit:
            dues.append(due)
            due += timedelta(days=7)
    return dues[:MAX_CATCHUP_PER_TEMPLATE]


def next_due_date(template: ExpenseRecurringTemplate, today: date | None = None) -> date | None:
    """Earliest ungenerated due date (overdue counts as next), or the
    first future due date when nothing is overdue."""
    today = today or salon_now().date()
    overdue = _due_dates(template, today)
    if overdue:
        return overdue[0]
    # First due strictly after today (respecting end_date).
    probe = ExpenseRecurringTemplate()
    probe.frequency = template.frequency
    probe.day_of_month = template.day_of_month
    probe.weekday = template.weekday
    probe.start_date = max(template.start_date, today + timedelta(days=1))
    probe.end_date = template.end_date
    probe.last_generated_date = None
    future = _due_dates(probe, today + timedelta(days=366))
    return future[0] if future else None


def _already_generated(db: Session, template_id: int, due: date) -> bool:
    return (
        db.query(Expense.id)
        .filter(
            Expense.reference_type == "recurring",
            Expense.reference_id == template_id,
            Expense.business_date == due,
        )
        .first()
        is not None
    )


def _create_expense_for_due(
    db: Session,
    template: ExpenseRecurringTemplate,
    due: date,
    creator: User | None,
) -> Expense:
    amount = Decimal(str(template.amount or 0)).quantize(Decimal("0.01"))
    role = str(getattr(creator, "role", "") or "").strip().lower()
    approval_enabled = bool(get_financial_policy(db).get("enableExpenseApproval", True))
    needs_second = approval_enabled and requires_second_approver(amount)
    status = (
        "approved"
        if (role in {"owner", "admin"} or not approval_enabled) and not needs_second
        else "pending_audit"
    )
    expense = Expense(
        title=template.title,
        amount=amount,
        category=template.category,
        category_id=resolve_category_id(db, template.category),
        description=template.description or "",
        recipient_name=template.recipient_name,
        payment_method=template.payment_method or "cash",
        expense_date=datetime(due.year, due.month, due.day),
        business_date=due,
        status=status,
        reference_type="recurring",
        reference_id=template.id,
        created_by_user_id=template.created_by_user_id,
    )
    db.add(expense)
    db.flush()

    if status == "approved" and amount > 0:
        try:
            with db.begin_nested():
                cash_txn = create_cash_transaction(
                    db,
                    direction="out",
                    amount=amount,
                    transaction_type="expense_payment",
                    payment_method=template.payment_method or "cash",
                    notes=f"مصروف دوري: {template.title} - {template.category}",
                    user_id=template.created_by_user_id,
                    reference_type="expense",
                    reference_id=expense.id,
                    reference_no=f"EXP-{expense.id}",
                    commit=False,
                )
                expense.cash_transaction_id = cash_txn.id
        except ValueError:
            # The box refused the movement (overdraft policy): the
            # savepoint rolled the movement back; keep the obligation
            # as pending so it is visible instead of lost.
            db.refresh(expense)
            expense.status = "pending_audit"
            db.flush()
    return expense


def generate_due_expenses(
    db: Session,
    today: date | None = None,
    templates: list[ExpenseRecurringTemplate] | None = None,
    *,
    on_locked: str = "skip",
) -> list[Expense]:
    """Generate every due occurrence up to `today` (caller commits).

    `on_locked` decides what happens when a due date falls in an approved
    (closed) month: the scheduler passes "skip" so one locked month cannot
    roll back every other template, while the manual generate button passes
    "raise" so the user gets an explicit 400 instead of a silent no-op.
    """
    today = today or salon_now().date()
    if templates is None:
        templates = (
            db.query(ExpenseRecurringTemplate)
            .filter(ExpenseRecurringTemplate.is_active.is_(True))
            .all()
        )
    created: list[Expense] = []
    for template in templates:
        if not template.is_active:
            continue
        creator = template.created_by_user
        for due in _due_dates(template, today):
            if _already_generated(db, template.id, due):
                if template.last_generated_date is None or due > template.last_generated_date:
                    template.last_generated_date = due
                continue
            # A closed (approved) month is immutable: generation must not
            # write an expense - or its cash movement - into it behind the
            # owner's back. Skipped rather than raised so one locked month
            # cannot roll back every other template in the scheduler run;
            # `last_generated_date` is deliberately NOT advanced, so the
            # occurrence generates as soon as the month is reopened.
            if month_is_approved(db, due):
                if on_locked == "raise":
                    raise HTTPException(
                        status_code=400,
                        detail=f"الشهر {due.year}-{due.month:02d} معتمد ولا يمكن إضافة مصروفات إليه",
                    )
                logger.warning(
                    "Recurring expense template %s: due date %s falls in an approved month - skipped",
                    template.id,
                    due,
                )
                continue
            expense = _create_expense_for_due(db, template, due, creator)
            created.append(expense)
            template.last_generated_date = due
        db.add(template)
    db.flush()
    return created
