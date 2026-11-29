"""Expense edit requests + month approval (expense-side lifecycle).

Editors (cashier / accountant / manager / owner) submit a proposed change with
a mandatory reason; an owner/admin/manager reviews it. Nothing on the expense
or its cash-box movement changes until approval. A month that has been
approved (MonthClosure) is immutable — no edit requests, no direct edits.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import AliasChoices, BaseModel, Field
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_cashier_manager_owner, require_roles
from app.core.audit import audit_log
from app.core.clock import salon_now, utc_now_naive
from app.crud.core_business import create_cash_transaction, find_existing_cash_transaction
from app.db.session import get_db
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.invoice import Invoice
from app.models.month_closure import MonthClosure
from app.models.notification import Notification
from app.models.user import User

router = APIRouter()

ALLOWED_PAYMENT_METHODS = {"cash", "card", "bank_transfer", "wallet"}
_EDITABLE_FIELDS = (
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
reviewer_guard = require_roles("owner", "admin", "manager", "accountant")


class EditRequestCreate(BaseModel):
    reason: str = Field(min_length=3, max_length=1000)
    notes: str | None = Field(default=None, max_length=2000)
    requested_values: dict[str, Any] = Field(default_factory=dict)


class EditDecision(BaseModel):
    manager_note: str | None = Field(
        default=None,
        max_length=2000,
        validation_alias=AliasChoices("manager_note", "managerNote"),
    )


def _serialize(row: ExpenseEditRequest) -> dict[str, Any]:
    requester = row.requested_by
    approver = row.approved_by
    return {
        "id": row.id,
        "expense_id": row.expense_id,
        "expense_title": row.expense.title if row.expense else None,
        "reason": row.reason,
        "notes": row.notes,
        "old_values": row.old_values or {},
        "requested_values": row.requested_values or {},
        "status": row.status,
        "requested_by_user_id": row.requested_by_user_id,
        "requested_by_name": (requester.full_name or requester.username) if requester else None,
        "approved_by_user_id": row.approved_by_user_id,
        "approved_by_name": (approver.full_name or approver.username) if approver else None,
        "decision_note": row.decision_note,
        "created_at": row.created_at,
        "reviewed_at": row.reviewed_at,
    }


def _month_is_approved(db: Session, expense: Expense) -> bool:
    day = expense.expense_date or expense.created_at
    if day is None:
        return False
    return (
        db.query(MonthClosure)
        .filter(MonthClosure.year == day.year, MonthClosure.month == day.month)
        .first()
        is not None
    )


def _snapshot(expense: Expense) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for field in _EDITABLE_FIELDS:
        value = getattr(expense, field, None)
        if isinstance(value, datetime):
            out[field] = str(value)
        elif isinstance(value, Decimal):
            # JSON can't serialize Decimal; store as float like the old Float
            # column did, so edit-request snapshots round-trip cleanly.
            out[field] = float(value)
        else:
            out[field] = value
    return out


def _month_bounds(year: int, month: int) -> tuple[datetime, datetime]:
    """The month's first instant and the first instant of the next one.

    The invoice archive closes a month with the same bounds, so both features
    count the same rows when they lock the same month.
    """
    start = datetime(year, month, 1)
    end = datetime(year + 1, 1, 1) if month == 12 else datetime(year, month + 1, 1)
    return start, end


def _parse_expense_date(value: Any) -> datetime:
    """Turns the client's date string into the datetime the column wants.

    `requested_values` arrives as raw JSON, so `expense_date` is a string
    ("2026-10-15"). Applying that string straight onto the column failed at
    flush time — "DateTime type only accepts Python datetime and date objects"
    — which turned every approved edit that touched the date into a 500 with
    the expense left half-written.
    """
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime.combine(value, datetime.min.time())
    try:
        return datetime.fromisoformat(str(value).strip())
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="تاريخ المصروف غير صالح")


def _normalize(values: dict[str, Any], expense: Expense) -> dict[str, Any]:
    """Keep only editable fields; never let a client set status/cash fields."""
    clean: dict[str, Any] = {}
    for field in _EDITABLE_FIELDS:
        if field not in values:
            continue
        value = values[field]
        if field == "amount":
            try:
                value = float(value)
            except (TypeError, ValueError):
                raise HTTPException(status_code=400, detail="المبلغ غير صالح")
            if value <= 0:
                raise HTTPException(status_code=400, detail="المبلغ يجب أن يكون أكبر من صفر")
        if field == "payment_method":
            value = str(value or "").strip().lower()
            if value and value not in ALLOWED_PAYMENT_METHODS:
                raise HTTPException(status_code=400, detail="طريقة الدفع غير مدعومة")
        if field == "expense_date":
            # The proposal is stored in a JSON column, so the date travels as
            # text and is turned into a datetime when it is applied.
            value = _parse_expense_date(value).isoformat()
        if field in {"title", "category", "recipient_name"} and value is not None:
            value = str(value).strip()
        clean[field] = value
    if not clean:
        raise HTTPException(status_code=400, detail="لا توجد قيم مطلوب تعديلها")
    requiring = {"إيجار", "مشتريات"}
    category = str(clean.get("category", expense.category or ""))
    recipient = str(clean.get("recipient_name", expense.recipient_name or ""))
    if category in requiring and not recipient.strip():
        raise HTTPException(status_code=400, detail="اسم المستفيد/المورد مطلوب لهذه الفئة")
    return clean


@router.get("/expense-edit-requests")
def list_expense_edit_requests(
    response: Response,
    request_status: str | None = Query(default=None, alias="status"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    query = db.query(ExpenseEditRequest).options(
        joinedload(ExpenseEditRequest.expense),
        joinedload(ExpenseEditRequest.requested_by),
        joinedload(ExpenseEditRequest.approved_by),
    )
    if str(current_user.role or "").lower() == "cashier":
        query = query.filter(ExpenseEditRequest.requested_by_user_id == current_user.id)
    if request_status and request_status != "all":
        query = query.filter(ExpenseEditRequest.status == request_status)
    total = query.count()
    rows = query.order_by(ExpenseEditRequest.id.desc()).offset(offset).limit(limit).all()
    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Page-Size"] = str(limit)
    response.headers["X-Offset"] = str(offset)
    return [_serialize(r) for r in rows]


@router.post("/expenses/{expense_id}/edit-requests", status_code=status.HTTP_201_CREATED)
def create_expense_edit_request(
    expense_id: int,
    payload: EditRequestCreate,
    request: Any = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    expense = db.query(Expense).filter(Expense.id == expense_id).first()
    if expense is None:
        raise HTTPException(status_code=404, detail="المصروف غير موجود")
    if _month_is_approved(db, expense):
        raise HTTPException(status_code=400, detail="الشهر معتمد ولا يمكن تعديل مصروفاته")
    pending = (
        db.query(ExpenseEditRequest)
        .filter(
            ExpenseEditRequest.expense_id == expense.id,
            ExpenseEditRequest.status == "pending",
        )
        .first()
    )
    if pending is not None:
        raise HTTPException(status_code=409, detail="يوجد طلب تعديل قيد المراجعة لهذا المصروف")

    old = _snapshot(expense)
    requested = _normalize(payload.requested_values, expense)
    row = ExpenseEditRequest(
        expense_id=expense.id,
        requested_by_user_id=current_user.id,
        reason=payload.reason.strip(),
        notes=payload.notes.strip() if payload.notes else None,
        old_values={k: old[k] for k in requested.keys()},
        requested_values=requested,
        status="pending",
    )
    db.add(row)
    db.flush()

    recipients = db.query(User).filter(User.role.in_(["owner", "admin", "manager", "accountant"])).all()
    for recipient in recipients:
        db.add(
            Notification(
                user_id=recipient.id,
                user_role=recipient.role,
                title="طلب تعديل مصروف",
                message=f"المصروف {expense.title or expense.id} بانتظار مراجعة التعديل",
            )
        )

    audit_log(
        db, request, current_user,
        action="expense_edit_requested",
        entity_type="expense",
        entity_id=expense.id,
        description={"reason": row.reason, "before": row.old_values, "after": requested},
    )
    db.commit()
    db.refresh(row)
    return _serialize(row)


def _apply(db: Session, row: ExpenseEditRequest, reviewer: User) -> None:
    expense = row.expense
    values = row.requested_values or {}
    before = _snapshot(expense)

    amount = float(values.get("amount", expense.amount or 0))
    payment = str(values.get("payment_method", expense.payment_method or "cash")).strip().lower() or "cash"
    cash_swap = (
        expense.status == "approved"
        and (amount != float(expense.amount or 0) or payment != str(expense.payment_method or "").lower())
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
            existing.voided_by = reviewer.id
            db.add(existing)
            db.flush()

    for field, value in values.items():
        if field == "expense_date":
            value = _parse_expense_date(value)
        setattr(expense, field, value)
    db.add(expense)

    if cash_swap:
        try:
            create_cash_transaction(
                db,
                direction="out",
                amount=amount,
                transaction_type="expense_payment",
                payment_method=payment,
                notes=f"مصروف (تعديل معتمد): {expense.title} - {expense.category}",
                user_id=reviewer.id,
                reference_type="expense",
                reference_id=expense.id,
                reference_no=f"EXP-{expense.id}",
                commit=False,
            )
        except ValueError as exc:
            db.rollback()
            raise HTTPException(status_code=400, detail=str(exc))

    audit_log(
        db, None, reviewer,
        action="expense_edit_approved",
        entity_type="expense",
        entity_id=expense.id,
        description={"reason": row.reason, "before": before, "after": _snapshot(expense), "requested_by": row.requested_by_user_id},
    )


def _decide(
    request_id: int,
    decision: EditDecision,
    reviewer: User,
    db: Session,
    approved: bool,
) -> dict[str, Any]:
    row = (
        db.query(ExpenseEditRequest)
        .options(
            joinedload(ExpenseEditRequest.expense),
            joinedload(ExpenseEditRequest.requested_by),
            joinedload(ExpenseEditRequest.approved_by),
        )
        .filter(ExpenseEditRequest.id == request_id)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="طلب التعديل غير موجود")
    if row.status != "pending":
        raise HTTPException(status_code=409, detail="تمت مراجعة الطلب مسبقًا")
    if row.requested_by_user_id == reviewer.id:
        raise HTTPException(status_code=403, detail="لا يمكن مراجعة طلب أنشأته بنفسك")
    if _month_is_approved(db, row.expense):
        raise HTTPException(status_code=400, detail="الشهر معتمد ولا يمكن تعديل مصروفاته")

    claimed = (
        db.query(ExpenseEditRequest)
        .filter(ExpenseEditRequest.id == request_id, ExpenseEditRequest.status == "pending")
        .update({ExpenseEditRequest.status: "processing"}, synchronize_session=False)
    )
    if claimed != 1:
        db.rollback()
        raise HTTPException(status_code=409, detail="تمت مراجعة الطلب مسبقًا")
    row.status = "processing"

    if approved:
        _apply(db, row, reviewer)

    row.status = "approved" if approved else "rejected"
    row.approved_by_user_id = reviewer.id
    row.reviewed_at = datetime.now(timezone.utc)
    row.decision_note = decision.manager_note.strip() if decision.manager_note else None
    db.add(row)

    db.add(
        Notification(
            user_id=row.requested_by_user_id,
            user_role=row.requested_by.role if row.requested_by else None,
            title="تمت مراجعة طلب تعديل المصروف",
            message=f"طلب تعديل المصروف {row.expense.title if row.expense else row.expense_id}: {row.status}",
        )
    )
    audit_log(
        db, None, reviewer,
        action="expense_edit_approved" if approved else "expense_edit_rejected",
        entity_type="expense_edit_request",
        entity_id=row.id,
        description={"status": row.status, "decision_note": row.decision_note},
    )
    db.commit()
    db.refresh(row)
    return _serialize(row)


@router.post("/expense-edit-requests/{request_id}/approve")
def approve_expense_edit_request(
    request_id: int,
    payload: EditDecision,
    db: Session = Depends(get_db),
    current_user: User = Depends(reviewer_guard),
):
    return _decide(request_id, payload, current_user, db, approved=True)


@router.post("/expense-edit-requests/{request_id}/reject")
def reject_expense_edit_request(
    request_id: int,
    payload: EditDecision,
    db: Session = Depends(get_db),
    current_user: User = Depends(reviewer_guard),
):
    return _decide(request_id, payload, current_user, db, approved=False)


# ── Month approval (immutable month) ────────────────────────────────────
@router.get("/expenses/months/locked")
def list_locked_expense_months(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    rows = db.query(MonthClosure).order_by(MonthClosure.year.desc(), MonthClosure.month.desc()).all()
    return [{"year": r.year, "month": r.month, "key": f"{r.year:04d}-{r.month:02d}"} for r in rows]


@router.post("/expenses/months/{year}/{month}/approve")
def approve_expense_month(
    year: int,
    month: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(reviewer_guard),
):
    if month < 1 or month > 12:
        raise HTTPException(status_code=400, detail="شهر غير صالح")
    # Month approval is only possible after the month has actually ended.
    today = salon_now().date()
    if (year, month) >= (today.year, today.month):
        raise HTTPException(
            status_code=400,
            detail="لا يمكن اعتماد الشهر إلا بعد انتهائه",
        )
    existing = (
        db.query(MonthClosure)
        .filter(MonthClosure.year == year, MonthClosure.month == month)
        .first()
    )
    if existing:
        return {"year": year, "month": month, "key": f"{year:04d}-{month:02d}", "already": True}
    # `month_closures` is the archive's lock row — it is shared with the
    # invoice archive, so it carries the month's invoice figures and it is
    # committed BEFORE the audit helper runs. The helper commits its own row
    # and rolls the session back when that insert fails, which silently
    # discarded the lock: the endpoint answered 200 and locked nothing.
    start, end = _month_bounds(year, month)
    invoices = (
        db.query(Invoice)
        .filter(
            Invoice.created_at >= start,
            Invoice.created_at < end,
            Invoice.is_draft.is_(False),
        )
        .all()
    )
    total_amount = sum(
        (Decimal(str(invoice.total_amount or 0)) for invoice in invoices),
        Decimal("0.00"),
    )
    db.add(
        MonthClosure(
            year=year,
            month=month,
            closed_at=utc_now_naive(),
            closed_by_user_id=getattr(current_user, "id", None),
            invoice_count=len(invoices),
            total_amount=total_amount,
        )
    )
    db.commit()
    audit_log(
        db, None, current_user,
        action="expense_month_approved",
        entity_type="expense_month",
        entity_id=f"{year}-{month:02d}",
        description={"year": year, "month": month, "invoice_count": len(invoices)},
    )
    return {"year": year, "month": month, "key": f"{year:04d}-{month:02d}", "already": False}


@router.delete("/expenses/months/{year}/{month}")
def reopen_expense_month(
    year: int,
    month: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("owner", "admin")),
):
    row = (
        db.query(MonthClosure)
        .filter(MonthClosure.year == year, MonthClosure.month == month)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="الشهر غير معتمد")
    db.delete(row)
    audit_log(
        db, None, current_user,
        action="expense_month_reopened",
        entity_type="expense_month",
        entity_id=f"{year}-{month:02d}",
        description={"year": year, "month": month},
    )
    db.commit()
    return {"ok": True, "year": year, "month": month}
