from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.audit import audit_log_atomic
from app.core.clock import salon_day_bounds_utc, salon_now, utc_now_naive
from app.core.locking import supports_row_lock
from app.crud.core_business import (
    create_cash_transaction,
    find_existing_cash_transaction,
    reverse_cashbox_delta,
)
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.invoice import Invoice
from app.models.month_closure import MonthClosure
from app.models.user import User
from app.services.expense_categories import resolve_category_id
from app.services.financial_summary import expense_scope
from app.services.receipt_text import extract_receipt_text_for_url
from app.utils.expense_labels import expense_label_ar

ALLOWED_PAYMENT_METHODS = {"cash", "card", "bank_transfer", "wallet"}
OPEN_EDIT_STATUSES = ("pending_manager", "pending_owner", "pending")
REOPEN_WINDOW = timedelta(days=30)
# Phase 0 Maker-Checker: an expense at or above this amount may not be
# self-approved by its creator. Below it, an owner/admin creating the
# expense still auto-approves as before; at/above it the expense waits
# in pending_audit for a *different* approver. 10,000 EGP chosen for a
# single-branch salon (rent-scale money gets a second pair of eyes;
# everyday supplies do not stall). Move to financial rules later.
SELF_APPROVAL_LIMIT = Decimal("10000")


def requires_second_approver(amount: Any) -> bool:
    try:
        return Decimal(str(amount or 0)) >= SELF_APPROVAL_LIMIT
    except (InvalidOperation, TypeError, ValueError):
        return False
EDITABLE_FIELDS = (
    "title",
    "amount",
    "category",
    "description",
    "recipient_name",
    "payment_method",
    "expense_date",
    "invoice_image_url",
    "internal_notes",
)


def is_owner_or_admin(user: User) -> bool:
    return str(getattr(user, "role", "") or "").strip().lower() in {"owner", "admin"}


def snapshot_expense(expense: Expense) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for field in EDITABLE_FIELDS:
        value = getattr(expense, field, None)
        if isinstance(value, datetime):
            out[field] = value.isoformat()
        elif isinstance(value, Decimal):
            out[field] = float(value)
        else:
            out[field] = value
    return out


def parse_expense_date(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime.combine(value, time.min)
    try:
        return datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="تاريخ المصروف غير صالح")


def normalize_expense_values(
    values: dict[str, Any],
    expense: Expense,
    *,
    allow_private: bool,
) -> dict[str, Any]:
    if not allow_private and "internal_notes" in values:
        raise HTTPException(
            status_code=403,
            detail="الملاحظات الداخلية متاحة للمالك أو المدير العام فقط",
        )

    clean: dict[str, Any] = {}
    for field in EDITABLE_FIELDS:
        if field not in values:
            continue
        value = values[field]
        if field == "amount":
            try:
                value = Decimal(str(value))
                if not value.is_finite() or value <= 0:
                    raise ValueError
                value = value.quantize(Decimal("0.01"))
            except (InvalidOperation, TypeError, ValueError):
                raise HTTPException(status_code=400, detail="المبلغ غير صالح")
            value = float(value)
        elif field == "payment_method":
            value = str(value or "").strip().lower()
            if value not in ALLOWED_PAYMENT_METHODS:
                raise HTTPException(status_code=400, detail="طريقة الدفع غير مدعومة")
        elif field == "expense_date":
            value = parse_expense_date(value).isoformat()
        elif field in {"title", "category", "recipient_name", "description", "invoice_image_url", "internal_notes"}:
            value = str(value).strip() if value is not None else None
        clean[field] = value

    if not clean:
        raise HTTPException(status_code=400, detail="لا توجد قيم مطلوب تعديلها")
    if "title" in clean and not clean["title"]:
        raise HTTPException(status_code=400, detail="عنوان المصروف مطلوب")
    if "category" in clean and not clean["category"]:
        raise HTTPException(status_code=400, detail="التصنيف مطلوب")

    # Canonical-label comparison: catalog codes ("rent") and Arabic
    # spellings ("إيجار") must trigger the rule identically.
    requiring = {"إيجار", "مشتريات"}
    category = expense_label_ar(clean.get("category", expense.category or ""))
    recipient = str(clean.get("recipient_name", expense.recipient_name or ""))
    if category in requiring and not recipient.strip():
        raise HTTPException(status_code=400, detail="اسم المستفيد/المورد مطلوب لهذه الفئة")
    return clean


def apply_expense_values(
    db: Session,
    expense: Expense,
    values: dict[str, Any],
    *,
    actor: User,
    notes_prefix: str,
) -> dict[str, Any]:
    # A settled shift's expenses are frozen with its counted drawer:
    # swapping their cash movement would rewrite the reconciliation.
    from app.services.cash_settlement_service import shift_is_settled

    if shift_is_settled(db, expense.shift_id):
        raise HTTPException(
            status_code=409,
            detail="المصروف مرتبط بوردية تمت تسوية درجها — لا يمكن تعديله",
        )

    before = snapshot_expense(expense)
    amount = Decimal(str(values.get("amount", expense.amount or 0)))
    payment = str(values.get("payment_method", expense.payment_method or "cash")).strip().lower() or "cash"
    cash_swap = (
        expense.status == "approved"
        and (
            amount != Decimal(str(expense.amount or 0))
            or payment != str(expense.payment_method or "").strip().lower()
        )
    )

    if cash_swap:
        existing = find_existing_cash_transaction(
            db,
            reference_type="expense",
            reference_id=expense.id,
            transaction_type="expense_payment",
        )
        if existing:
            existing.is_voided = True
            existing.void_reason = "expense_edit_approved"
            existing.voided_at = utc_now_naive()
            existing.voided_by = actor.id
            db.add(existing)
            db.flush()
            from app.services.cashbox_reconciliation_service import record_movement_aggregate

            record_movement_aggregate(db, existing, sign=-1)
            # Phase 0: the voided movement drops out of the ledger sums,
            # so its vault's cached balance must drop it too — before the
            # replacement movement below reads the balance.
            reverse_cashbox_delta(db, existing)

    for field, value in values.items():
        if field == "expense_date":
            value = parse_expense_date(value)
            expense.business_date = value.date()
        setattr(expense, field, value)
    # Keep the catalog pointer and the extracted receipt text in step with
    # the fields the edit actually changed (Phase 3 columns).
    if "category" in values:
        expense.category_id = resolve_category_id(db, expense.category)
    if "invoice_image_url" in values:
        expense.receipt_text = extract_receipt_text_for_url(expense.invoice_image_url)
    db.add(expense)

    if cash_swap:
        try:
            cash_txn = create_cash_transaction(
                db,
                direction="out",
                amount=float(amount),
                transaction_type="expense_payment",
                payment_method=payment,
                notes=f"{notes_prefix}: {expense.title} - {expense.category}",
                user_id=actor.id,
                reference_type="expense",
                reference_id=expense.id,
                reference_no=f"EXP-{expense.id}",
                commit=False,
            )
            expense.cash_transaction_id = cash_txn.id
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    return {
        "before": before,
        "after": snapshot_expense(expense),
        "cash_transaction_id": expense.cash_transaction_id,
    }


def month_is_approved(db: Session, day: datetime | date | None) -> bool:
    if day is None:
        return False
    return (
        db.query(MonthClosure)
        .filter(MonthClosure.year == day.year, MonthClosure.month == day.month)
        .first()
        is not None
    )


def ensure_month_open(db: Session, day: datetime | date | None, operation: str) -> None:
    if month_is_approved(db, day):
        raise HTTPException(status_code=400, detail=f"الشهر معتمد ولا يمكن {operation}")


def _utc_naive(value: datetime) -> datetime:
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def closure_state(closure: MonthClosure, *, now: datetime | None = None) -> dict[str, Any]:
    closed_at = _utc_naive(closure.closed_at)
    deadline = closed_at + REOPEN_WINDOW
    current = _utc_naive(now or utc_now_naive())
    closer = getattr(closure, "closed_by_user", None)
    return {
        "year": closure.year,
        "month": closure.month,
        "key": f"{closure.year:04d}-{closure.month:02d}",
        "closed_at": closed_at,
        "closed_by_user_id": closure.closed_by_user_id,
        "closed_by_name": (
            (closer.full_name or closer.username) if closer is not None else None
        ),
        "reopen_deadline": deadline,
        "reopen_allowed": current < deadline,
        "invoice_count": closure.invoice_count or 0,
        "total_amount": float(closure.total_amount or 0),
    }


def month_bounds(year: int, month: int) -> tuple[datetime, datetime]:
    start = datetime(year, month, 1)
    end = datetime(year + 1, 1, 1) if month == 12 else datetime(year, month + 1, 1)
    return start, end


def ensure_month_ready_to_close(db: Session, year: int, month: int) -> None:
    if month < 1 or month > 12:
        raise HTTPException(status_code=400, detail="شهر غير صالح")
    today = salon_now().date()
    if (year, month) >= (today.year, today.month):
        raise HTTPException(status_code=400, detail="لا يمكن اعتماد الشهر إلا بعد انتهائه")

    start, end = month_bounds(year, month)
    first_day = start.date()
    last_day = (end - timedelta(days=1)).date()
    expense_ids = expense_scope(
        db.query(Expense.id), first_day, last_day, status=None
    )
    pending_expenses = (
        db.query(func.count(Expense.id))
        .filter(Expense.id.in_(expense_ids), Expense.status == "pending_audit")
        .scalar()
        or 0
    )
    pending_requests = (
        db.query(func.count(ExpenseEditRequest.id))
        .filter(
            ExpenseEditRequest.expense_id.in_(expense_ids),
            ExpenseEditRequest.status.in_(OPEN_EDIT_STATUSES),
        )
        .scalar()
        or 0
    )
    # Phase 0: invoice timestamps are stored UTC instants; the naive
    # month_bounds above can miss up to the salon's UTC offset around
    # midnight and disagree with every other report's salon-day window.
    # Use the salon-local day bounds (as UTC instants) like the rest.
    draft_start_utc = salon_day_bounds_utc(first_day)[0]
    draft_end_exclusive = salon_day_bounds_utc(last_day + timedelta(days=1))[0]
    draft_count = (
        db.query(func.count(Invoice.id))
        .filter(
            Invoice.created_at >= draft_start_utc,
            Invoice.created_at < draft_end_exclusive,
            Invoice.is_draft.is_(True),
        )
        .scalar()
        or 0
    )
    if pending_expenses:
        raise HTTPException(status_code=400, detail="لا يمكن اعتماد الشهر لوجود مصروفات معلقة")
    if pending_requests:
        raise HTTPException(status_code=400, detail="لا يمكن اعتماد الشهر لوجود طلبات تعديل معلقة")
    if draft_count:
        raise HTTPException(status_code=400, detail="لا يمكن اعتماد الشهر لوجود مسودات فواتير غير مكتملة")


def reopen_month(
    db: Session,
    *,
    year: int,
    month: int,
    reason: str,
    user: User,
    request: Any = None,
) -> dict[str, Any]:
    if not is_owner_or_admin(user):
        raise HTTPException(status_code=403, detail="إعادة فتح الشهر متاحة للمالك أو المدير العام فقط")
    clean_reason = reason.strip()
    if len(clean_reason) < 3:
        raise HTTPException(status_code=400, detail="سبب إعادة الفتح مطلوب")

    query = db.query(MonthClosure).filter(
        MonthClosure.year == year, MonthClosure.month == month
    )
    if supports_row_lock(db):
        query = query.with_for_update()
    closure = query.first()
    if closure is None:
        raise HTTPException(status_code=404, detail="الشهر غير معتمد")
    state = closure_state(closure)
    if not state["reopen_allowed"]:
        raise HTTPException(
            status_code=400,
            detail="انتهت مهلة إعادة فتح الشهر؛ التصحيح يكون بقيد لاحق موثق",
        )

    invoice_count = closure.invoice_count or 0
    audit_log_atomic(
        db,
        request,
        user,
        action="month_reopened",
        entity_type="month_closure",
        entity_id=closure.id,
        description={
            "year": year,
            "month": month,
            "reason": clean_reason,
            "closed_at": state["closed_at"],
            "reopen_deadline": state["reopen_deadline"],
            "invoice_count": invoice_count,
        },
    )
    db.delete(closure)
    db.commit()
    return {"ok": True, "year": year, "month": month, "invoice_count": invoice_count}
