"""Expense edit approvals and shared month closure rules."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import AliasChoices, BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_cashier_manager_owner, require_owner_or_admin, require_roles
from app.core.audit import audit_log_atomic
from app.core.clock import utc_now_naive
from app.core.locking import supports_row_lock
from app.db.session import get_db
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.invoice import Invoice
from app.models.month_closure import MonthClosure
from app.models.notification import Notification
from app.models.user import User
from app.services.expense_governance import (
    OPEN_EDIT_STATUSES,
    apply_expense_values,
    closure_state,
    ensure_month_open,
    ensure_month_ready_to_close,
    is_owner_or_admin,
    month_bounds,
    normalize_expense_values,
    parse_expense_date,
    reopen_month,
    snapshot_expense,
)
from app.services.approval_events import record_approval_event

router = APIRouter()
reviewer_guard = require_roles("owner", "admin", "manager")


class EditRequestCreate(BaseModel):
    reason: str = Field(min_length=3, max_length=1000)
    notes: str | None = Field(default=None, max_length=2000)
    requested_values: dict[str, Any] = Field(default_factory=dict)


class EditDecision(BaseModel):
    manager_note: str | None = Field(
        default=None,
        max_length=2000,
        validation_alias=AliasChoices("manager_note", "managerNote", "note"),
    )


class MonthReopenRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=1000)


def _serialize(row: ExpenseEditRequest, *, reveal_private: bool) -> dict[str, Any]:
    requester = row.requested_by
    manager_reviewer = row.manager_reviewed_by
    approver = row.approved_by
    old_values = dict(row.old_values or {})
    requested_values = dict(row.requested_values or {})
    if not reveal_private:
        old_values.pop("internal_notes", None)
        requested_values.pop("internal_notes", None)
    return {
        "id": row.id,
        "expense_id": row.expense_id,
        "expense_title": row.expense.title if row.expense else None,
        "reason": row.reason,
        "notes": row.notes,
        "old_values": old_values,
        "requested_values": requested_values,
        "status": row.status,
        "requested_by_user_id": row.requested_by_user_id,
        "requested_by_name": (requester.full_name or requester.username) if requester else None,
        "requested_by_role": row.requested_by_role_snapshot or (requester.role if requester else None),
        "manager_reviewed_by_user_id": row.manager_reviewed_by_user_id,
        "manager_reviewed_by_name": (
            (manager_reviewer.full_name or manager_reviewer.username)
            if manager_reviewer
            else None
        ),
        "manager_reviewed_at": row.manager_reviewed_at,
        "manager_decision_note": row.manager_decision_note,
        "approved_by_user_id": row.approved_by_user_id,
        "approved_by_name": (approver.full_name or approver.username) if approver else None,
        "decision_note": row.decision_note,
        "created_at": row.created_at,
        "reviewed_at": row.reviewed_at,
    }


def _request_query(db: Session):
    return db.query(ExpenseEditRequest).options(
        joinedload(ExpenseEditRequest.expense),
        joinedload(ExpenseEditRequest.requested_by),
        joinedload(ExpenseEditRequest.manager_reviewed_by),
        joinedload(ExpenseEditRequest.approved_by),
    )


def _notify(db: Session, user_id: int, role: str | None, title: str, message: str) -> None:
    db.add(Notification(user_id=user_id, user_role=role, title=title, message=message))


@router.get("/expense-edit-requests")
def list_expense_edit_requests(
    response: Response,
    request_status: str | None = Query(default=None, alias="status"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    query = _request_query(db)
    role = str(current_user.role or "").lower()
    if role in {"cashier", "accountant"}:
        query = query.filter(ExpenseEditRequest.requested_by_user_id == current_user.id)
    if request_status and request_status != "all":
        if request_status == "open":
            query = query.filter(ExpenseEditRequest.status.in_(OPEN_EDIT_STATUSES))
        elif request_status == "pending":
            query = query.filter(ExpenseEditRequest.status.in_(OPEN_EDIT_STATUSES))
        else:
            query = query.filter(ExpenseEditRequest.status == request_status)
    total = query.count()
    rows = query.order_by(ExpenseEditRequest.id.desc()).offset(offset).limit(limit).all()
    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Page-Size"] = str(limit)
    response.headers["X-Offset"] = str(offset)
    return [_serialize(row, reveal_private=is_owner_or_admin(current_user)) for row in rows]


@router.post("/expenses/{expense_id}/edit-requests", status_code=status.HTTP_201_CREATED)
def create_expense_edit_request(
    expense_id: int,
    payload: EditRequestCreate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    if is_owner_or_admin(current_user):
        raise HTTPException(
            status_code=400,
            detail="تعديل المالك مباشر مع تسجيل سبب التعديل والقيم قبل وبعد",
        )
    expense_query = db.query(Expense).filter(Expense.id == expense_id)
    if supports_row_lock(db):
        expense_query = expense_query.with_for_update()
    expense = expense_query.first()
    if expense is None:
        raise HTTPException(status_code=404, detail="المصروف غير موجود")
    ensure_month_open(
        db,
        expense.business_date or expense.expense_date or expense.created_at,
        "تعديل مصروفاته",
    )
    pending = (
        db.query(ExpenseEditRequest)
        .filter(
            ExpenseEditRequest.expense_id == expense.id,
            ExpenseEditRequest.status.in_(OPEN_EDIT_STATUSES),
        )
        .first()
    )
    if pending is not None:
        raise HTTPException(status_code=409, detail="يوجد طلب تعديل قيد المراجعة لهذا المصروف")

    old = snapshot_expense(expense)
    requested = normalize_expense_values(
        payload.requested_values,
        expense,
        allow_private=False,
    )
    row = ExpenseEditRequest(
        expense_id=expense.id,
        requested_by_user_id=current_user.id,
        requested_by_role_snapshot=str(current_user.role or "").strip().lower(),
        reason=payload.reason.strip(),
        notes=payload.notes.strip() if payload.notes else None,
        old_values={key: old[key] for key in requested.keys()},
        requested_values=requested,
        status="pending_manager",
    )
    db.add(row)
    db.flush()

    recipients = (
        db.query(User)
        .filter(User.role.in_(["owner", "admin", "manager"]), User.id != current_user.id)
        .all()
    )
    for recipient in recipients:
        _notify(
            db,
            recipient.id,
            recipient.role,
            "طلب تعديل مصروف",
            f"المصروف {expense.title or expense.id} بانتظار مراجعة المدير",
        )

    audit_log_atomic(
        db,
        request,
        current_user,
        action="expense_edit_requested",
        entity_type="expense",
        entity_id=expense.id,
        description={"reason": row.reason, "before": row.old_values, "after": requested},
    )
    db.commit()
    db.refresh(row)
    return _serialize(row, reveal_private=is_owner_or_admin(current_user))


def _decide(
    request_id: int,
    decision: EditDecision,
    reviewer: User,
    db: Session,
    *,
    approved: bool,
    request: Request = None,
) -> dict[str, Any]:
    query = _request_query(db).filter(ExpenseEditRequest.id == request_id)
    if supports_row_lock(db):
        query = query.with_for_update(of=ExpenseEditRequest)
    row = query.first()
    if row is None:
        raise HTTPException(status_code=404, detail="طلب التعديل غير موجود")
    if row.status not in OPEN_EDIT_STATUSES:
        raise HTTPException(status_code=409, detail="تمت مراجعة الطلب مسبقًا")
    if row.requested_by_user_id == reviewer.id:
        raise HTTPException(status_code=403, detail="لا يمكن مراجعة طلب أنشأته بنفسك")

    role = str(reviewer.role or "").strip().lower()
    manager_stage = row.status in {"pending", "pending_manager"}
    if manager_stage and role not in {"manager", "admin"}:
        raise HTTPException(status_code=403, detail="مراجعة المدير مطلوبة قبل اعتماد المالك")
    if not manager_stage and not is_owner_or_admin(reviewer):
        raise HTTPException(status_code=403, detail="الاعتماد النهائي متاح للمالك أو المدير العام فقط")
    if not manager_stage and row.manager_reviewed_by_user_id == reviewer.id:
        raise HTTPException(status_code=403, detail="يجب أن يكون الاعتماد النهائي من مدير عام مختلف")

    requested_role = row.requested_by_role_snapshot or (
        row.requested_by.role if row.requested_by else ""
    )
    values = normalize_expense_values(
        row.requested_values or {},
        row.expense,
        allow_private=str(requested_role or "").lower() in {"owner", "admin"},
    )
    source_day = row.expense.business_date or row.expense.expense_date or row.expense.created_at
    destination_day = (
        parse_expense_date(values["expense_date"])
        if "expense_date" in values
        else source_day
    )
    ensure_month_open(db, source_day, "تعديل مصروفاته")
    ensure_month_open(db, destination_day, "نقل مصروف إليه")

    expected_status = row.status
    claimed = (
        db.query(ExpenseEditRequest)
        .filter(ExpenseEditRequest.id == request_id, ExpenseEditRequest.status == expected_status)
        .update({ExpenseEditRequest.status: "processing"}, synchronize_session=False)
    )
    if claimed != 1:
        db.rollback()
        raise HTTPException(status_code=409, detail="تمت مراجعة الطلب مسبقًا")
    row.status = "processing"
    note = decision.manager_note.strip() if decision.manager_note else None
    now = datetime.now(timezone.utc)
    apply_description = None

    if manager_stage:
        row.manager_reviewed_by_user_id = reviewer.id
        row.manager_reviewed_at = now
        row.manager_decision_note = note
        if approved:
            row.status = "pending_owner"
            action = "expense_edit_manager_approved"
            message = "تمت مراجعة المدير وبانتظار اعتماد المالك"
            for recipient in db.query(User).filter(User.role.in_(["owner", "admin"])).all():
                _notify(
                    db,
                    recipient.id,
                    recipient.role,
                    "اعتماد نهائي لتعديل مصروف",
                    f"تعديل المصروف {row.expense.title or row.expense_id} جاهز لاعتماد المالك",
                )
        else:
            row.status = "rejected"
            row.reviewed_at = now
            row.decision_note = note
            action = "expense_edit_manager_rejected"
            message = "تم رفض طلب التعديل من المدير"
    else:
        if approved:
            apply_description = apply_expense_values(
                db,
                row.expense,
                values,
                actor=reviewer,
                notes_prefix="مصروف (تعديل معتمد)",
            )
            row.status = "approved"
            action = "expense_edit_approved"
        else:
            row.status = "rejected"
            action = "expense_edit_rejected"
        row.approved_by_user_id = reviewer.id
        row.reviewed_at = now
        row.decision_note = note
        message = "تم اعتماد تعديل المصروف" if approved else "تم رفض تعديل المصروف"

    db.add(row)
    _notify(
        db,
        row.requested_by_user_id,
        row.requested_by.role if row.requested_by else None,
        "تمت مراجعة طلب تعديل المصروف",
        f"{message}: {row.expense.title if row.expense else row.expense_id}",
    )
    description = {
        "status": row.status,
        "stage": "manager" if manager_stage else "owner",
        "decision_note": note,
    }
    if apply_description is not None:
        description.update(apply_description)
    audit_log_atomic(
        db,
        request,
        reviewer,
        action=action,
        entity_type="expense_edit_request",
        entity_id=row.id,
        description=description,
    )
    record_approval_event(
        db,
        kind="expenseEdits",
        source_id=row.id,
        action=f"{'manager' if manager_stage else 'owner'}_{'approve' if approved else 'reject'}",
        from_status=expected_status,
        to_status=row.status,
        actor_id=reviewer.id,
        note=note,
    )
    db.commit()
    db.refresh(row)
    return _serialize(row, reveal_private=is_owner_or_admin(reviewer))


@router.post("/expense-edit-requests/{request_id}/approve")
def approve_expense_edit_request(
    request_id: int,
    payload: EditDecision,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(reviewer_guard),
):
    return _decide(request_id, payload, current_user, db, approved=True, request=request)


@router.post("/expense-edit-requests/{request_id}/reject")
def reject_expense_edit_request(
    request_id: int,
    payload: EditDecision,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(reviewer_guard),
):
    return _decide(request_id, payload, current_user, db, approved=False, request=request)


@router.get("/expenses/months/locked")
def list_locked_expense_months(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    rows = db.query(MonthClosure).order_by(MonthClosure.year.desc(), MonthClosure.month.desc()).all()
    return [closure_state(row) for row in rows]


@router.post("/expenses/months/{year}/{month}/approve")
def approve_expense_month(
    year: int,
    month: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    ensure_month_ready_to_close(db, year, month)
    query = db.query(MonthClosure).filter(MonthClosure.year == year, MonthClosure.month == month)
    if supports_row_lock(db):
        query = query.with_for_update()
    existing = query.first()
    if existing:
        return {**closure_state(existing), "already": True}

    start, end = month_bounds(year, month)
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
    closure = MonthClosure(
        year=year,
        month=month,
        closed_at=utc_now_naive(),
        closed_by_user_id=current_user.id,
        invoice_count=len(invoices),
        total_amount=total_amount,
    )
    db.add(closure)
    db.flush()
    audit_log_atomic(
        db,
        request,
        current_user,
        action="expense_month_approved",
        entity_type="month_closure",
        entity_id=closure.id,
        description={"year": year, "month": month, "invoice_count": len(invoices)},
    )
    db.commit()
    return {**closure_state(closure), "already": False}


@router.delete("/expenses/months/{year}/{month}")
def reopen_expense_month(
    year: int,
    month: int,
    payload: MonthReopenRequest,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    return reopen_month(
        db,
        year=year,
        month=month,
        reason=payload.reason,
        user=current_user,
        request=request,
    )
