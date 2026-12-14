"""The approval center's contract, one shape over five queues.

The queues live in five domains with five payloads and five status
vocabularies. The queue *index* is the shared projection in
``app.services.approval_tasks`` (a UNION over the source tables), so
counting, searching, sorting and paging happen once, in SQL, over all of
them. The row *payload* is still serialized by its own domain:

    GET /approvals/summary              counts per queue (one request)
    GET /approvals?kind=&q=&sort=&...   searchable, sortable envelope
    GET /approvals/{kind}/{id}          payload + decision timeline

Normalization rules:

* envelope fields are snake_case (``kind, id, status, created_at, payload``);
* ``payload`` is the domain's own serialized row, unchanged, so the UI
  keeps every field it already reads (invoice number, before/after
  values, manager review, ...).

Decisions stay on their domain endpoints: each owns its money movement,
audit entry and maker-checker rules, and a facade must not re-implement
(or bypass) those guards. The timeline in the detail response comes from
``approval_events``, which every domain writes in its decision
transaction, so the record is complete whichever entry point decided.

The serializers are imported from the domain modules on purpose: the
alternative is a second copy of each payload that drifts from the first.
This module is the seed of the extraction, not a replacement for it.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Callable, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_owner_or_manager
from app.api.v1.endpoints.discount_approvals import _serialize_request as serialize_discount
from app.api.v1.endpoints.expense_edit_requests import _serialize as serialize_expense_edit
from app.api.v1.endpoints.expenses.shared import _serialize_expense
from app.api.v1.endpoints.invoice_adjustment_requests import (
    _serialize_request as serialize_adjustment,
)
from app.core.clock import utc_now_naive
from app.db.session import get_db
from app.models.approval_event import ApprovalEvent
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.payroll_record import PayrollRecord
from app.models.user import User
from app.services.approval_sla_service import STALE_HOURS
from app.services.approval_tasks import approval_tasks_subquery
from app.services.expense_governance import is_owner_or_admin

router = APIRouter(prefix="/approvals", tags=["Approvals"])

QueueKind = Literal["adjustments", "expenses", "payroll", "expenseEdits", "discounts"]
ApprovalSort = Literal["oldest", "newest", "amount"]


class ApprovalItem(BaseModel):
    kind: QueueKind
    id: int
    status: str | None = None
    created_at: datetime | None = None
    payload: dict[str, Any]


class ApprovalList(BaseModel):
    items: list[ApprovalItem]
    total: int
    page: int
    size: int


class ApprovalEventRead(BaseModel):
    id: int
    action: str
    from_status: str | None = None
    to_status: str
    actor_id: int | None = None
    actor_name: str | None = None
    note: str | None = None
    created_at: datetime


class ApprovalDetail(ApprovalItem):
    timeline: list[ApprovalEventRead]


def _item(
    kind: QueueKind,
    row_id: int,
    status: str | None,
    created_at: datetime | None,
    payload: dict[str, Any],
) -> dict[str, Any]:
    return {
        "kind": kind,
        "id": row_id,
        "status": status,
        "created_at": created_at,
        "payload": payload,
    }


# ------------------------------------------------------------------ getters
def _adjustment_query(db: Session):
    return db.query(InvoiceAdjustmentRequest).options(
        joinedload(InvoiceAdjustmentRequest.invoice),
        joinedload(InvoiceAdjustmentRequest.requested_by),
        joinedload(InvoiceAdjustmentRequest.approved_by),
    )


def _get_adjustment(db: Session, user: User, request_id: int):
    row = _adjustment_query(db).filter(InvoiceAdjustmentRequest.id == request_id).first()
    if row is None:
        return None
    return _item("adjustments", row.id, row.status, row.created_at, serialize_adjustment(row))


def _get_expense(db: Session, user: User, request_id: int):
    row = db.query(Expense).filter(Expense.id == request_id).first()
    if row is None:
        return None
    payload = _serialize_expense(row, reveal_private=is_owner_or_admin(user)).model_dump(
        mode="json"
    )
    return _item("expenses", row.id, row.status, row.created_at, payload)


def _payroll_payload(row: PayrollRecord) -> dict[str, Any]:
    # The payroll response schema emits camelCase aliases while every other
    # queue (and the UI) reads snake_case. The normalized contract is
    # snake_case, so the row is written explicitly here.
    return {
        "id": row.id,
        "employee_id": row.employee_id,
        "employee_name": row.employee_name_snapshot
        or (row.employee.full_name if row.employee else None),
        "role_snapshot": row.role_snapshot,
        "period_month": row.period_month,
        "period_year": row.period_year,
        "base_salary": row.base_salary,
        "commission_amount": row.commission_amount,
        "bonus_amount": row.bonus_amount,
        "deduction_amount": row.deduction_amount,
        "advance_amount": row.advance_amount,
        "net_salary": row.net_salary,
        "status": row.status,
        "notes": row.notes,
        "created_by_id": row.created_by_id,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def _get_payroll(db: Session, user: User, request_id: int):
    row = (
        db.query(PayrollRecord)
        .options(joinedload(PayrollRecord.employee))
        .filter(PayrollRecord.id == request_id)
        .first()
    )
    if row is None:
        return None
    return _item("payroll", row.id, row.status, row.created_at, _payroll_payload(row))


def _expense_edit_query(db: Session):
    return db.query(ExpenseEditRequest).options(
        joinedload(ExpenseEditRequest.expense),
        joinedload(ExpenseEditRequest.requested_by),
        joinedload(ExpenseEditRequest.manager_reviewed_by),
        joinedload(ExpenseEditRequest.approved_by),
    )


def _get_expense_edit(db: Session, user: User, request_id: int):
    row = _expense_edit_query(db).filter(ExpenseEditRequest.id == request_id).first()
    if row is None:
        return None
    payload = serialize_expense_edit(row, reveal_private=is_owner_or_admin(user))
    return _item("expenseEdits", row.id, row.status, row.created_at, payload)


def _discount_query(db: Session):
    return db.query(DiscountApprovalRequest).options(
        joinedload(DiscountApprovalRequest.invoice),
        joinedload(DiscountApprovalRequest.requested_by_user),
        joinedload(DiscountApprovalRequest.approved_by_user),
    )


def _get_discount(db: Session, user: User, request_id: int):
    row = _discount_query(db).filter(DiscountApprovalRequest.id == request_id).first()
    if row is None:
        return None
    return _item("discounts", row.id, row.status, row.created_at, serialize_discount(row))


_GETTERS: dict[str, Callable[[Session, User, int], dict[str, Any] | None]] = {
    "adjustments": _get_adjustment,
    "expenses": _get_expense,
    "payroll": _get_payroll,
    "expenseEdits": _get_expense_edit,
    "discounts": _get_discount,
}


# -------------------------------------------------------------------- routes
@router.get("/summary")
def approvals_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    tasks = approval_tasks_subquery()
    rows = db.execute(
        select(tasks.c.kind, func.count()).group_by(tasks.c.kind)
    ).all()
    counts: dict[str, int] = {kind: 0 for kind in _GETTERS}
    for kind, count in rows:
        if kind in counts:
            counts[str(kind)] = int(count)
    counts["total"] = sum(counts.values())
    return counts


@router.get("", response_model=ApprovalList)
def list_approvals(
    kind: QueueKind = Query(...),
    q: str | None = Query(None, max_length=120),
    sort: ApprovalSort = Query("oldest"),
    overdue: bool = Query(False),
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    tasks = approval_tasks_subquery()
    filters = [tasks.c.kind == kind]

    if q and q.strip():
        pattern = f"%{q.strip()}%"
        filters.append(
            or_(
                tasks.c.search_ref.ilike(pattern),
                tasks.c.search_entity.ilike(pattern),
                tasks.c.search_actor.ilike(pattern),
                tasks.c.search_note.ilike(pattern),
            )
        )
    if overdue:
        filters.append(tasks.c.created_at < utc_now_naive() - timedelta(hours=STALE_HOURS))

    if sort == "newest":
        order = (tasks.c.created_at.desc(), tasks.c.source_id.desc())
    elif sort == "amount":
        order = (func.coalesce(tasks.c.amount, -1).desc(), tasks.c.created_at.asc())
    else:
        order = (tasks.c.created_at.asc(), tasks.c.source_id.asc())

    total = db.execute(
        select(func.count()).select_from(tasks).where(*filters)
    ).scalar_one()
    rows = db.execute(
        select(tasks)
        .where(*filters)
        .order_by(*order)
        .offset((page - 1) * size)
        .limit(size)
    ).all()

    getter = _GETTERS[kind]
    found: dict[int, dict[str, Any]] = {}
    for row in rows:
        item = getter(db, current_user, row.source_id)
        if item is not None:
            found[row.source_id] = item
    items = [found[row.source_id] for row in rows if row.source_id in found]

    return {"items": items, "total": int(total), "page": page, "size": size}


@router.get("/{kind}/{request_id}", response_model=ApprovalDetail)
def get_approval(
    kind: QueueKind,
    request_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    getter = _GETTERS[kind]
    item = getter(db, current_user, request_id)
    if item is None:
        raise HTTPException(status_code=404, detail="طلب الموافقة غير موجود")

    events = (
        db.query(ApprovalEvent)
        .options(joinedload(ApprovalEvent.actor))
        .filter(ApprovalEvent.kind == kind, ApprovalEvent.source_id == request_id)
        .order_by(ApprovalEvent.created_at.asc(), ApprovalEvent.id.asc())
        .all()
    )
    timeline = [
        {
            "id": event.id,
            "action": event.action,
            "from_status": event.from_status,
            "to_status": event.to_status,
            "actor_id": event.actor_id,
            "actor_name": (event.actor.full_name or event.actor.username)
            if event.actor
            else None,
            "note": event.note,
            "created_at": event.created_at,
        }
        for event in events
    ]
    return {**item, "timeline": timeline}
