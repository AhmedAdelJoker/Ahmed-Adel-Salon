import calendar
import json
import re
from pathlib import Path
from uuid import uuid4
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status, Query, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.api.deps import require_cashier_manager_owner, require_owner_or_admin, require_owner_or_manager
from app.models.activity_log import ActivityLog
from app.models.user import User
from app.models.expense import Expense
from app.models.expense_budget import ExpenseBudget
from app.models.expense_recurring_template import ExpenseRecurringTemplate
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.pos_shift import PosShift
from app.models.cash_transaction import CashTransaction
from app.schemas.expense import (
    ExpenseBudgetIn,
    ExpenseBulkDecisionIn,
    ExpenseCreate,
    ExpenseOwnerUpdate,
    ExpenseRead,
    ExpenseRecurringCreate,
    ExpenseRecurringRead,
    ExpenseRecurringUpdate,
    ExpenseSummary,
    ExpenseArchiveResponse,
)
from app.services.expense_recurring import (
    generate_due_expenses,
    next_due_date,
    validate_template_values,
)
from app.utils.expense_labels import expense_label_ar
from app.utils.media import process_image_content, get_upload_path
from app.core.upload_security import assert_safe_destination, validate_image_or_pdf
from app.core.audit import audit_log, audit_log_atomic
from app.services.expense_governance import (
    OPEN_EDIT_STATUSES,
    SELF_APPROVAL_LIMIT,
    apply_expense_values,
    ensure_month_open,
    month_is_approved,
    normalize_expense_values,
    parse_expense_date,
    requires_second_approver,
    snapshot_expense,
)
from app.services.financial_summary import (
    EXPENSE_MOVED,
    as_day,
    expense_scope,
    money_bounds,
)
from app.crud.core_business import create_cash_transaction, find_existing_cash_transaction
from app.services.financial_policy import get_financial_policy
from app.core.clock import (
    salon_month_start_utc as _salon_month_start_utc,
    salon_now,
    salon_year_start_utc as _salon_year_start_utc,
    utc_now,
    utc_to_salon_naive,
)

router = APIRouter(prefix="/expenses", tags=["Expenses"])
# UPLOAD_DIR now resolved lazily via get_upload_path("expenses") (SOT §5.2)

# Sort fields the ledger may order by. Anything else is a 400 instead of a
# 500 from getattr()ing something that isn't a column (e.g. "metadata").
_SORTABLE_FIELDS = {
    "id": Expense.id,
    "title": Expense.title,
    "amount": Expense.amount,
    "category": Expense.category,
    "status": Expense.status,
    "payment_method": Expense.payment_method,
    "expense_date": Expense.expense_date,
    "created_at": Expense.created_at,
}


def _is_owner_or_admin(user) -> bool:
    return str(getattr(user, "role", "") or "").strip().lower() in {"owner", "admin"}


def _month_is_approved(db: Session, day: datetime | date | None) -> bool:
    """Approved months are immutable: no create / edit / delete of expenses."""
    return month_is_approved(db, day)


def _serialize_expense(exp, *, reveal_private: bool) -> ExpenseRead:
    """Serialize an Expense ORM object, stripping the owner-only fields.

    `internal_notes` is the owner's private memo attached to a financial
    record; cashiers/accountants/managers must never receive it. Done at the
    serialization boundary so the ORM object itself is never mutated (setting
    `exp.internal_notes = None` would mark the instance dirty and persist the
    NULL on the next flush — silently destroying the note).
    """
    model = ExpenseRead.model_validate(exp)
    if not reveal_private:
        model = model.model_copy(update={"internal_notes": None})
    return model


@router.get("", response_model=list[ExpenseRead])
def list_expenses(
    response: Response = None,
    q: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    created_by: Optional[int] = Query(None, ge=1),
    limit: int = Query(100, ge=1, le=200),
    skip: int = Query(0, ge=0),
    page: Optional[int] = Query(None, ge=1),
    sort: Optional[str] = Query(None, description="Sort field. '-' prefix for DESC"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    query = db.query(Expense).options(joinedload(Expense.created_by_user))

    # Unified search (q or search)
    term = q or search
    if term:
        like = f"%{term}%"
        query = query.filter(
            (Expense.title.ilike(like)) | (Expense.description.ilike(like)) | (Expense.category.ilike(like))
        )

    if category and category != "all":
        query = query.filter(Expense.category == category)

    if payment_method and payment_method != "all":
        query = query.filter(Expense.payment_method == payment_method)

    if status and status != "all":
        query = query.filter(Expense.status == status)

    if created_by is not None:
        query = query.filter(Expense.created_by_user_id == created_by)

    # Date filters: YYYY-MM-DD means a salon-local day. The filter lives in
    # `financial_summary.expense_scope` so the ledger, the summary, the trend
    # and the reports page all select the same rows: the calendar day first,
    # with a UTC-moment fallback for rows written before `business_date` was
    # backfilled (a NULL must never silently drop a row from the totals).
    query = expense_scope(
        query,
        as_day(date_from or start_date),
        as_day(date_to or end_date),
        status=None if status in (None, "all") else status,
    )

    # Phase 2: optional explicit sort (defaults to expense_date DESC).
    # Allowlist only — an arbitrary attribute name used to 500 the request.
    if sort:
        sort_field = sort.lstrip("-").lower()
        desc = sort.startswith("-")
        column = _SORTABLE_FIELDS.get(sort_field)
        if column is None:
            raise HTTPException(
                status_code=400,
                detail=f"فرز غير مدعوم: {sort_field} — المسموح: {sorted(_SORTABLE_FIELDS)}",
            )
        query = query.order_by(column.desc() if desc else column.asc())
    else:
        query = query.order_by(Expense.business_date.desc(), Expense.id.desc())

    # Pagination: page overrides skip if provided
    eff_skip = skip
    eff_limit = limit
    if page is not None:
        eff_skip = (page - 1) * eff_limit

    # Phase 2: count + headers for client-side pagination UIs
    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)
    items = query.offset(eff_skip).limit(eff_limit).all()
    reveal_private = _is_owner_or_admin(current_user)
    return [_serialize_expense(e, reveal_private=reveal_private) for e in items]


@router.get("/creators")
def list_expense_creators(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    rows = (
        db.query(
            User.id,
            User.full_name,
            User.username,
            User.role,
            func.count(Expense.id).label("expense_count"),
        )
        .join(Expense, Expense.created_by_user_id == User.id)
        .group_by(User.id, User.full_name, User.username, User.role)
        .order_by(User.full_name.asc(), User.username.asc())
        .all()
    )
    return [
        {
            "id": row.id,
            "name": row.full_name or row.username,
            "username": row.username,
            "role": row.role,
            "expense_count": int(row.expense_count),
        }
        for row in rows
    ]


@router.get("/archive", response_model=ExpenseArchiveResponse)
def get_expenses_archive(
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    created_by: Optional[int] = Query(None, ge=1),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    sort_by: str = Query("date"),
    sort_dir: str = Query("desc"),
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    query = db.query(Expense).options(joinedload(Expense.created_by_user))

    # The archive is settled money, not the journal of decisions. Pending and
    # rejected rows have not moved the cash box and belong only in the ledger.
    query = query.filter(Expense.status == EXPENSE_MOVED)

    # Same window as the main ledger, so an expense can never be in the
    # archive's total and missing from the ledger's table.
    query = expense_scope(
        query,
        as_day(start_date),
        as_day(end_date),
        status=None,
    )

    if category and category != "all":
        query = query.filter(Expense.category == category)

    if payment_method and payment_method != "all":
        query = query.filter(Expense.payment_method == payment_method)

    if created_by is not None:
        query = query.filter(Expense.created_by_user_id == created_by)

    if search:
        search_term = f"%{search}%"
        query = query.filter(
            (Expense.title.ilike(search_term)) | (Expense.description.ilike(search_term))
        )

    total = query.count()
    total_amount = query.with_entities(func.sum(Expense.amount)).scalar() or 0

    sort_columns = {"date": Expense.expense_date, "amount": Expense.amount}
    sort_column = sort_columns.get(sort_by)
    if sort_column is None or sort_dir not in {"asc", "desc"}:
        raise HTTPException(status_code=400, detail="فرز غير مدعوم")
    direction = sort_column.desc() if sort_dir == "desc" else sort_column.asc()
    id_direction = Expense.id.desc() if sort_dir == "desc" else Expense.id.asc()
    items = (
        query.order_by(direction, id_direction)
        .offset((page - 1) * limit)
        .limit(limit)
        .all()
    )

    # Phase 2: also expose X-Total-Count header for consistency
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(limit)
        response.headers["X-Page"] = str(page)

    reveal_private = _is_owner_or_admin(current_user)
    return {
        "items": [_serialize_expense(e, reveal_private=reveal_private) for e in items],
        "total": total,
        "total_amount": float(total_amount),
    }


@router.get("/archive/months")
def get_expenses_archive_months(
    year: int = Query(..., ge=2000, le=2100),
    created_by: Optional[int] = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Phase 1: the archive month grid in ONE call.

    The grid used to fire twelve `/archive?limit=1` requests (one per
    month, plus a thirteenth for the previous-year comparison) to learn
    each month's count and total. Approved money for a single year is
    bounded salon data, so bucket it server-side — same scope as the
    archive itself (`expense_scope`, approved only, salon business
    day) — and return all twelve buckets plus the previous year total.
    """
    def _year_buckets(target_year: int) -> tuple[list[dict], Decimal]:
        start = date(target_year, 1, 1)
        end = date(target_year, 12, 31)
        query = db.query(Expense.amount, Expense.business_date, Expense.expense_date).filter(
            Expense.status == EXPENSE_MOVED
        )
        query = expense_scope(query, start, end, status=None)
        if created_by is not None:
            query = query.filter(Expense.created_by_user_id == created_by)
        buckets: dict[int, dict] = {
            month: {"month": month, "count": 0, "total": Decimal("0")}
            for month in range(1, 13)
        }
        for amount, business_date, expense_date in query.yield_per(1000):
            day = business_date or (utc_to_salon_naive(expense_date).date() if expense_date else None)
            if day is None or day.year != target_year:
                continue
            bucket = buckets[day.month]
            bucket["count"] += 1
            bucket["total"] += Decimal(str(amount or 0))
        months = [
            {
                "month": month,
                "key": f"{target_year}-{month:02d}",
                "count": buckets[month]["count"],
                "total": float(buckets[month]["total"]),
            }
            for month in range(1, 13)
        ]
        return months, sum((Decimal(str(m["total"])) for m in months), Decimal("0"))

    months, year_total = _year_buckets(year)
    _, prev_year_total = _year_buckets(year - 1)
    return {
        "year": year,
        "months": months,
        "total_count": sum(m["count"] for m in months),
        "total_amount": float(year_total),
        "prev_year_total": float(prev_year_total),
    }


# ---------------------------------------------------------------- Phase 3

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
    month_end = _period_end("month", month_start)
    budgets = {
        row.category: Decimal(str(row.monthly_amount or 0))
        for row in db.query(ExpenseBudget).all()
    }
    actual_rows = (
        expense_scope(
            db.query(Expense.category, func.coalesce(func.sum(Expense.amount), 0))
            .filter(Expense.status == EXPENSE_MOVED),
            month_start,
            month_end,
            status=None,
        )
        .group_by(Expense.category)
        .all()
    )
    actuals = {
        category: Decimal(str(total or 0)) for category, total in actual_rows if category
    }
    categories = []
    for category in sorted(set(budgets) | set(actuals)):
        budget = budgets.get(category)
        actual = actuals.get(category, Decimal("0"))
        if budget is None:
            pct, status = None, "unbudgeted"
        else:
            pct = float(((actual / budget) * 100).quantize(Decimal("0.1"))) if budget > 0 else None
            status = "over" if pct is not None and pct >= 100 else "warn" if pct is not None and pct >= 80 else "ok"
        categories.append(
            {
                "category": category,
                "label_ar": expense_label_ar(category),
                "budget": float(budget) if budget is not None else None,
                "actual": float(actual),
                "remaining": float(budget - actual) if budget is not None else None,
                "pct": pct,
                "status": status,
            }
        )
    return {
        "month": month_start.strftime("%Y-%m"),
        "categories": categories,
        "total_budget": float(sum(budgets.values(), Decimal("0"))),
        "total_actual": float(sum(actuals.values(), Decimal("0"))),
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
    current_user: User = Depends(require_owner_or_manager),
):
    values = validate_template_values(payload.model_dump())
    # Recipient is required for the same categories as a manual expense.
    if values.get("category") in {"إيجار", "مشتريات"} and not (values.get("recipient_name") or "").strip():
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
    current_user: User = Depends(require_owner_or_manager),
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
    current_user: User = Depends(require_owner_or_manager),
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
    current_user: User = Depends(require_owner_or_manager),
):
    template = db.query(ExpenseRecurringTemplate).filter(ExpenseRecurringTemplate.id == template_id).first()
    if template is None:
        raise HTTPException(status_code=404, detail="القالب غير موجود")
    created = generate_due_expenses(db, templates=[template])
    db.commit()
    return {
        "created": len(created),
        "expenses": [
            {"id": e.id, "amount": float(e.amount or 0), "status": e.status, "business_date": e.business_date.isoformat() if e.business_date else None}
            for e in created
        ],
        "template": _serialize_recurring(template),
    }


def _sum_amount(query) -> float:
    """Total amount of an already filtered expense query."""
    return query.with_entities(func.sum(Expense.amount)).scalar() or 0


def _salon_month_bounds(day: date) -> tuple[datetime, datetime]:
    """[start, end) of the shop's month that contains `day`."""
    nxt = date(day.year + 1, 1, 1) if day.month == 12 else date(day.year, day.month + 1, 1)
    return _salon_month_start_utc(day), _salon_month_start_utc(nxt)


def _salon_year_bounds(day: date) -> tuple[datetime, datetime]:
    """[start, end) of the shop's year that contains `day`."""
    return _salon_year_start_utc(day), _salon_year_start_utc(date(day.year + 1, 1, 1))


def _month_sequence(first: date, last: date):
    """First-of-month dates from `first`'s month up to `last`'s month."""
    year, month = first.year, first.month
    while (year, month) <= (last.year, last.month):
        yield date(year, month, 1)
        month += 1
        if month > 12:
            month = 1
            year += 1


def _window_span(range_start, range_end):
    """Salon-local (first, last) day covered by the requested window.

    The window bounds are the naive instants the column itself holds, so
    they are converted to the shop's wall clock before the span is worked
    out: a window ending at 23:59 UTC on the 31st already belongs to the
    shop's next month, and the buckets have to say so.
    """
    today = salon_now().date()
    if range_start is not None and range_end is not None:
        first = utc_to_salon_naive(range_start).date()
        last = utc_to_salon_naive(range_end).date()
    elif range_start is not None:
        first = utc_to_salon_naive(range_start).date()
        last = today
    elif range_end is not None:
        # Open at the bottom: the window's own month/year buckets are the
        # ones of the bounded side.
        first = last = utc_to_salon_naive(range_end).date()
    else:
        return None
    if last < first:
        first, last = last, first
    return first, last


def _window_month_buckets(range_start, range_end):
    """Salon month buckets (start, end) overlapping the requested window."""
    span = _window_span(range_start, range_end)
    if span is None:
        return []
    first, last = span
    return [_salon_month_bounds(day) for day in _month_sequence(first, last)]


def _window_year_buckets(range_start, range_end):
    """Salon year buckets (start, end) overlapping the requested window."""
    span = _window_span(range_start, range_end)
    if span is None:
        return []
    first, last = span
    return [_salon_year_bounds(date(year, 1, 1)) for year in range(first.year, last.year + 1)]


def _bucket_total(query, buckets, range_start, range_end) -> float:
    """Sum of `query` over the buckets, clipped to the requested window."""
    total = 0
    for start, end in buckets:
        lower = start if range_start is None else max(start, range_start)
        upper = end if range_end is None else min(end, range_end)
        if lower >= upper:
            continue
        # Clipped to the day, then filtered through the shared scope so the
        # bucket uses the same rows (and the same NULL-business_date fallback)
        # as the ledger table it sits above.
        bucket_start = lower.date() if isinstance(lower, datetime) else lower
        bucket_end = (upper - timedelta(seconds=1)).date() if isinstance(upper, datetime) else upper
        total += _sum_amount(
            expense_scope(query, bucket_start, bucket_end, status=None)
        )
    return total


@router.get("/summary", response_model=dict)
def get_expenses_summary(
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    created_by: Optional[int] = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    # ------------------------------------------------------------------
    # ONE filtered base query for the whole summary.
    #
    # The KPI cards, the donut charts and the payment split must describe
    # the same rows the ledger tab is showing — otherwise the screen states
    # numbers that contradict its own table. The vocabulary is the one of
    # GET /expenses: q|search, category, payment_method, status.
    # ------------------------------------------------------------------
    base_query = db.query(Expense)

    # The window is the very same scope the list endpoint filters with (the
    # shared `expense_scope`), so the summary can never state a number the
    # ledger's own table is not showing.
    range_start: Optional[date] = as_day(from_date)
    range_end: Optional[date] = as_day(to_date)
    base_query = expense_scope(base_query, range_start, range_end, status=None)
    # Datetime mirrors for the bucket helpers below (they compare instants).
    range_start_dt = money_bounds(range_start, range_start)[0] if range_start else None
    range_end_dt = money_bounds(range_end, range_end)[1] if range_end else None

    term = q or search
    if term:
        like = f"%{term}%"
        base_query = base_query.filter(
            (Expense.title.ilike(like)) | (Expense.description.ilike(like)) | (Expense.category.ilike(like))
        )

    if category and category != "all":
        base_query = base_query.filter(Expense.category == category)

    if payment_method and payment_method != "all":
        base_query = base_query.filter(Expense.payment_method == payment_method)

    if created_by is not None:
        base_query = base_query.filter(Expense.created_by_user_id == created_by)

    # `status` narrows the scope itself: every figure below then describes
    # the rows of that status. Without it the default stays "approved only"
    # for the money totals, with pending/rejected reported separately.
    status_filter = (status or "").strip().lower()
    if status_filter and status_filter != "all":
        base_query = base_query.filter(Expense.status == status_filter)

    # Money that actually moved is "approved" only. Pending is reported
    # separately (it may still become money out); rejected never was.
    scoped_query = (
        base_query
        if (status_filter and status_filter != "all")
        else base_query.filter(Expense.status == EXPENSE_MOVED)
    )
    pending_query = base_query.filter(Expense.status == "pending_audit")

    total = _sum_amount(scoped_query)
    count = scoped_query.count()
    pending_total = _sum_amount(pending_query)
    pending_count = pending_query.count()

    # One reading of the clock for the whole summary. Called per line instead,
    # the month could be computed from one "now" and the year from another if the
    # request happened to land on midnight.
    _today = salon_now().date()

    # `business_date` is a pure DATE column, so the shop's calendar day is the
    # same in every timezone — no UTC-bound sliding.
    _month_first = _today.replace(day=1)
    _year_first = _today.replace(month=1, day=1)

    if range_start_dt is not None or range_end_dt is not None:
        # A range was requested: it replaces "today", and the month/year
        # figures become the window's own month/year buckets — clipped to
        # the window, so they can only ever hold rows the table is showing.
        today_total = _sum_amount(scoped_query)
        month_total = _bucket_total(
            scoped_query,
            _window_month_buckets(range_start_dt, range_end_dt),
            range_start_dt,
            range_end_dt,
        )
        year_total = _bucket_total(
            scoped_query,
            _window_year_buckets(range_start_dt, range_end_dt),
            range_start_dt,
            range_end_dt,
        )
    else:
        # No range: keep the original meaning — today's day, this month,
        # this year — now measured on `business_date` (a pure DATE column) so
        # the shop's calendar day is the same in every timezone.
        today_total = _sum_amount(
            scoped_query.filter(Expense.business_date == _today)
        )
        month_total = _sum_amount(scoped_query.filter(Expense.business_date >= _month_first))
        year_total = _sum_amount(scoped_query.filter(Expense.business_date >= _year_first))

    # Category breakdown & top — same scope as the totals
    cat_rows = scoped_query.with_entities(
        Expense.category,
        func.sum(Expense.amount).label("total"),
        func.count(Expense.id).label("cnt")
    ).group_by(Expense.category).order_by(func.sum(Expense.amount).desc()).all()

    # Payment-method breakdown — the frontend used to compute this from the
    # current page of rows, which made the chart depend on which page you
    # were looking at. Server-side, filtered by the same scope.
    pay_rows = scoped_query.with_entities(
        Expense.payment_method,
        func.sum(Expense.amount).label("total"),
        func.count(Expense.id).label("cnt"),
    ).group_by(Expense.payment_method)
    payment_breakdown = [
        {
            "method": r.payment_method or "cash",
            "amount": float(r.total),
            "count": r.cnt,
        }
        for r in pay_rows
    ]

    categories = [
        {
            "name": r.category,
            "label_ar": expense_label_ar(r.category),
            "value": float(r.total),
        }
        for r in cat_rows
    ]
    top_category = cat_rows[0].category if cat_rows else None
    top_amount = float(cat_rows[0].total) if cat_rows else 0

    # Status breakdown — the only place rejected/pending amounts show up.
    # Same filtered scope as the table, so the card can never claim a
    # rejected amount the table is not showing.
    status_rows = base_query.with_entities(
        Expense.status, func.sum(Expense.amount), func.count(Expense.id)
    ).group_by(Expense.status).all()
    status_breakdown = {r[0]: {"amount": float(r[1] or 0), "count": r[2]} for r in status_rows}

    return {
        "total_amount": float(total),
        "count": count,
        "categories": categories,
        "payment_breakdown": payment_breakdown,
        "pending_total": float(pending_total),
        "pending_count": pending_count,
        # Legacy aliases for existing frontend
        "today_total": float(today_total),
        "month_total": float(month_total),
        "year_total": float(year_total),
        "top_category": top_category,
        "top_category_ar": expense_label_ar(top_category) if top_category else None,
        "top_amount": top_amount,
        "status_breakdown": status_breakdown,
    }


def _requested_month(value: Optional[str]) -> date:
    today = salon_now().date()
    if not value:
        return today.replace(day=1)
    try:
        parsed = datetime.strptime(value, "%Y-%m").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="صيغة الشهر يجب أن تكون YYYY-MM")
    if (parsed.year, parsed.month) > (today.year, today.month):
        raise HTTPException(status_code=400, detail="لا يمكن عرض شهر مستقبلي")
    return parsed


def _shift_month(day: date, offset: int) -> date:
    index = day.year * 12 + day.month - 1 + offset
    year, month_index = divmod(index, 12)
    return date(year, month_index + 1, 1)


@router.get("/trend", response_model=dict)
def get_expenses_trend(
    months: int = Query(12, ge=3, le=36),
    end_month: Optional[str] = Query(None),
    created_by: Optional[int] = Query(None, ge=1),
    category: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Monthly approved-spend series for the selected historical window."""
    last_month = _requested_month(end_month)
    buckets = [_shift_month(last_month, offset) for offset in range(months - 1, -1, -1)]
    base_query = db.query(Expense).filter(Expense.status == EXPENSE_MOVED)
    if created_by is not None:
        base_query = base_query.filter(Expense.created_by_user_id == created_by)
    if category and category != "all":
        base_query = base_query.filter(Expense.category == category)
    if payment_method and payment_method != "all":
        base_query = base_query.filter(Expense.payment_method == payment_method)
    term = q or search
    if term:
        like = f"%{term}%"
        base_query = base_query.filter(
            Expense.title.ilike(like)
            | Expense.description.ilike(like)
            | Expense.category.ilike(like)
        )

    series = []
    for month_start in buckets:
        last_day = date(
            month_start.year,
            month_start.month,
            calendar.monthrange(month_start.year, month_start.month)[1],
        )
        bucket = expense_scope(base_query, month_start, last_day, status=None)
        total = bucket.with_entities(func.sum(Expense.amount)).scalar() or 0
        count = bucket.count()
        series.append({
            "month": month_start.strftime("%Y-%m"),
            "total": float(total),
            "count": int(count),
        })
    return {"months": series}


@router.get("/analytics", response_model=dict)
def get_monthly_expense_analytics(
    month: Optional[str] = Query(None),
    created_by: Optional[int] = Query(None, ge=1),
    category: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Approved monthly spend with equal-duration MoM, QoQ and YoY baselines."""
    month_start = _requested_month(month)
    today = salon_now().date()
    month_end = date(
        month_start.year,
        month_start.month,
        calendar.monthrange(month_start.year, month_start.month)[1],
    )
    as_of = min(month_end, today)
    elapsed_days = (as_of - month_start).days + 1
    base_query = db.query(Expense).filter(Expense.status == EXPENSE_MOVED)
    if created_by is not None:
        base_query = base_query.filter(Expense.created_by_user_id == created_by)
    if category and category != "all":
        base_query = base_query.filter(Expense.category == category)
    if payment_method and payment_method != "all":
        base_query = base_query.filter(Expense.payment_method == payment_method)
    term = q or search
    if term:
        like = f"%{term}%"
        base_query = base_query.filter(
            Expense.title.ilike(like)
            | Expense.description.ilike(like)
            | Expense.category.ilike(like)
        )

    def stats(start: date, end: date) -> dict[str, Any]:
        scoped = expense_scope(base_query, start, end, status=None)
        amount = scoped.with_entities(func.sum(Expense.amount)).scalar() or 0
        return {
            "start": start.isoformat(),
            "end": end.isoformat(),
            "amount": float(amount),
            "count": int(scoped.count()),
        }

    current = stats(month_start, as_of)
    current.update({
        "key": month_start.strftime("%Y-%m"),
        "complete": as_of == month_end,
        "days": elapsed_days,
    })
    quarter_start = date(month_start.year, ((month_start.month - 1) // 3) * 3 + 1, 1)
    year_start = date(month_start.year, 1, 1)
    periods = {
        "mom": (month_start, _shift_month(month_start, -1), elapsed_days),
        "qoq": (quarter_start, _shift_month(quarter_start, -3), (as_of - quarter_start).days + 1),
        "yoy": (year_start, _shift_month(year_start, -12), (as_of - year_start).days + 1),
    }
    comparisons = {}
    for name, (current_start, previous_start, comparable_days) in periods.items():
        current_period = stats(current_start, current_start + timedelta(days=comparable_days - 1))
        current_period["key"] = current_start.strftime("%Y-%m")
        previous = stats(previous_start, previous_start + timedelta(days=comparable_days - 1))
        change_amount = current_period["amount"] - previous["amount"]
        change_percent = (
            round(change_amount / previous["amount"] * 100, 1)
            if previous["amount"]
            else None
        )
        comparisons[name] = {
            **previous,
            "key": previous_start.strftime("%Y-%m"),
            "current_period": current_period,
            "change_amount": change_amount,
            "change_percent": change_percent,
            "comparable_days": comparable_days,
        }
    return {
        "month": current["key"],
        "as_of": as_of.isoformat(),
        "days_elapsed": elapsed_days,
        "complete": current["complete"],
        "current": current,
        "comparisons": comparisons,
    }


# ---------------------------------------------------------------------------
# Period analytics: one month at a time, with quarter and year views.
#
# Each view is self-contained: the current period (clipped to today), the
# previous period compared over the same number of elapsed days, and the same
# period one year earlier. The year view also carries every month with its own
# figure and the matching month of the previous year, so "month by month" never
# leaks into the monthly view.
# ---------------------------------------------------------------------------

def _period_end(kind: str, start: date) -> date:
    if kind == "month":
        return date(start.year, start.month, calendar.monthrange(start.year, start.month)[1])
    if kind == "quarter":
        end_month = start.month + 2
        return date(start.year, end_month, calendar.monthrange(start.year, end_month)[1])
    return date(start.year, 12, 31)


def _period_key(kind: str, start: date) -> str:
    if kind == "month":
        return start.strftime("%Y-%m")
    if kind == "quarter":
        return f"{start.year}-Q{(start.month - 1) // 3 + 1}"
    return str(start.year)


def _period_start(kind: str, anchor: date) -> date:
    if kind == "month":
        return anchor.replace(day=1)
    if kind == "quarter":
        return date(anchor.year, ((anchor.month - 1) // 3) * 3 + 1, 1)
    return date(anchor.year, 1, 1)


def _shift_period(kind: str, start: date, offset: int) -> date:
    if kind == "month":
        return _shift_month(start, offset)
    if kind == "quarter":
        return _shift_month(start, offset * 3)
    return date(start.year + offset, 1, 1)


def _analytics_base_query(
    db: Session,
    *,
    created_by: int | None,
    category: str | None,
    payment_method: str | None,
    q: str | None,
    search: str | None,
):
    query = db.query(Expense).filter(Expense.status == EXPENSE_MOVED)
    if created_by is not None:
        query = query.filter(Expense.created_by_user_id == created_by)
    if category and category != "all":
        query = query.filter(Expense.category == category)
    if payment_method and payment_method != "all":
        query = query.filter(Expense.payment_method == payment_method)
    term = q or search
    if term:
        like = f"%{term}%"
        query = query.filter(
            Expense.title.ilike(like)
            | Expense.description.ilike(like)
            | Expense.category.ilike(like)
        )
    return query


@router.get("/analytics/period", response_model=dict)
def get_period_expense_analytics(
    month: Optional[str] = Query(None),
    created_by: Optional[int] = Query(None, ge=1),
    category: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    month_start = _requested_month(month)
    today = salon_now().date()
    base_query = _analytics_base_query(
        db,
        created_by=created_by,
        category=category,
        payment_method=payment_method,
        q=q,
        search=search,
    )

    def stats(start: date, end: date, *, cap: date | None = None) -> dict[str, Any]:
        limit = min(end, cap) if cap is not None else end
        if limit < start:
            return {
                "start": start.isoformat(),
                "end": start.isoformat(),
                "amount": 0.0,
                "count": 0,
            }
        scoped = expense_scope(base_query, start, limit, status=None)
        amount, count = scoped.with_entities(
            func.sum(Expense.amount), func.count(Expense.id)
        ).one()
        return {
            "start": start.isoformat(),
            "end": limit.isoformat(),
            "amount": float(amount or 0),
            "count": int(count or 0),
        }

    def comparison(kind: str, current_start: date, current_end: date, offset: int) -> dict[str, Any]:
        current_as_of = min(current_end, today)
        days = (current_as_of - current_start).days + 1 if current_as_of >= current_start else 0
        current = stats(current_start, current_as_of)
        previous_start = _shift_period(kind, current_start, offset)
        previous_end = _period_end(kind, previous_start)
        if days:
            previous_as_of = min(previous_end, previous_start + timedelta(days=days - 1))
            previous = stats(previous_start, previous_as_of)
        else:
            previous = {
                "start": previous_start.isoformat(),
                "end": previous_start.isoformat(),
                "amount": 0.0,
                "count": 0,
            }
        change_amount = current["amount"] - previous["amount"]
        change_percent = (
            round(change_amount / previous["amount"] * 100, 1)
            if previous["amount"]
            else None
        )
        return {
            **previous,
            "key": _period_key(kind, previous_start),
            "current_period": {**current, "key": _period_key(kind, current_start)},
            "change_amount": change_amount,
            "change_percent": change_percent,
            "comparable_days": days,
        }

    def build_view(kind: str, anchor: date) -> dict[str, Any]:
        start = _period_start(kind, anchor)
        end = _period_end(kind, start)
        as_of = min(end, today)
        days = (as_of - start).days + 1 if as_of >= start else 0
        offset_year_ago = -12 if kind == "month" else -4 if kind == "quarter" else -1
        return {
            "kind": kind,
            "key": _period_key(kind, start),
            "start": start.isoformat(),
            "end": end.isoformat(),
            "as_of": as_of.isoformat(),
            "complete": as_of >= end,
            "days": days,
            "current": {**stats(start, as_of), "key": _period_key(kind, start)},
            "previous": comparison(kind, start, end, -1),
            "year_ago": comparison(kind, start, end, offset_year_ago),
        }

    def month_rows(year: int) -> list[dict[str, Any]]:
        rows = []
        for index in range(12):
            start = date(year, index + 1, 1)
            end = _period_end("month", start)
            future = start > today
            if future:
                rows.append(
                    {
                        "key": start.strftime("%Y-%m"),
                        "start": start.isoformat(),
                        "end": end.isoformat(),
                        "amount": 0.0,
                        "count": 0,
                        "previous_year_amount": None,
                        "previous_year_count": None,
                        "change_percent": None,
                        "future": True,
                        "complete": False,
                    }
                )
                continue
            as_of = min(end, today)
            days = (as_of - start).days + 1
            current = stats(start, as_of)
            previous_start = date(year - 1, index + 1, 1)
            previous_end = _period_end("month", previous_start)
            previous_as_of = min(previous_end, previous_start + timedelta(days=days - 1))
            previous = stats(previous_start, previous_as_of)
            change_percent = (
                round((current["amount"] - previous["amount"]) / previous["amount"] * 100, 1)
                if previous["amount"]
                else None
            )
            rows.append(
                {
                    "key": start.strftime("%Y-%m"),
                    "start": start.isoformat(),
                    "end": as_of.isoformat(),
                    "amount": current["amount"],
                    "count": current["count"],
                    "previous_year_amount": previous["amount"],
                    "previous_year_count": previous["count"],
                    "change_percent": change_percent,
                    "future": False,
                    "complete": as_of >= end,
                }
            )
        return rows

    year_view = build_view("year", month_start)
    year_view["months"] = month_rows(month_start.year)
    return {
        "month": month_start.strftime("%Y-%m"),
        "as_of": today.isoformat(),
        "month_view": build_view("month", month_start),
        "quarter_view": build_view("quarter", month_start),
        "year_view": year_view,
    }


@router.post("", response_model=ExpenseRead, status_code=status.HTTP_201_CREATED)
def create_expense(
    payload: ExpenseCreate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    # Phase 0 idempotency: a retried submit returns the original expense
    # (201 replay) — its creator, amount and single cash movement are
    # already booked; booking again would double the money out.
    idempotency_key = getattr(payload, "idempotency_key", None)
    if idempotency_key:
        existing = (
            db.query(Expense)
            .options(joinedload(Expense.created_by_user))
            .filter(
                Expense.created_by_user_id == current_user.id,
                Expense.idempotency_key == idempotency_key,
            )
            .order_by(Expense.id.desc())
            .first()
        )
        if existing is not None:
            return _serialize_expense(existing, reveal_private=_is_owner_or_admin(current_user))

    # recipient_name إجباري للإيجار/المشتريات
    requiring = {"إيجار", "مشتريات"}
    if payload.category in requiring and not (payload.recipient_name and str(payload.recipient_name).strip()):
        raise HTTPException(status_code=400, detail="اسم المستفيد/المورد مطلوب لفئة الإيجار والمشتريات")
    role = str(current_user.role or "").strip().lower()
    expense_date = payload.expense_date or utc_now()
    # `business_date` is the calendar day the expense belongs to (reports filter
    # on it). When the caller doesn't send one, it's the salon's today — never
    # the write instant, so a negative-offset timezone can't slip a row into
    # the previous day.
    business_date = (payload.expense_date or salon_now()).date()
    ensure_month_open(db, business_date, "إضافة مصروفات إليه")
    approval_enabled = bool(get_financial_policy(db).get("enableExpenseApproval", True))
    # Phase 0 Maker-Checker: at/above SELF_APPROVAL_LIMIT an expense
    # never auto-approves — even when an owner/admin created it. It
    # waits in pending_audit for a different approver (see approve).
    needs_second_approver = approval_enabled and requires_second_approver(payload.amount)
    status_val = (
        "approved"
        if (role in {"owner", "admin"} or not approval_enabled) and not needs_second_approver
        else "pending_audit"
    )
    expense = Expense(
        title=payload.title or f"مصروف {payload.category}",
        amount=payload.amount,
        category=payload.category,
        description=payload.description or "",
        recipient_name=payload.recipient_name,
        payment_method=payload.payment_method or "cash",
        expense_date=expense_date,
        business_date=business_date,
        invoice_image_url=getattr(payload, "invoice_image_url", None),
        reference_type=getattr(payload, "reference_type", None),
        reference_id=getattr(payload, "reference_id", None),
        internal_notes=getattr(payload, "internal_notes", None) if role in {"owner", "admin"} else None,
        status=status_val,
        created_by_user_id=current_user.id,
        idempotency_key=idempotency_key,
    )
    db.add(expense)
    db.flush()

    # P1-4: attach the expense to the active (salon-wide single-open) shift
    # drawer, if one is open. `shift_id` says which drawer it comes out of.
    open_shift = db.query(PosShift).filter(PosShift.status == "open").order_by(PosShift.id.desc()).first()
    expense.shift_id = open_shift.id if open_shift else None

    if status_val == "approved" and expense.amount and float(expense.amount) > 0:
        pm = str(expense.payment_method or "cash").strip().lower()
        try:
            cash_txn = create_cash_transaction(
                db,
                direction="out",
                amount=float(expense.amount),
                transaction_type="expense_payment",
                payment_method=pm or "cash",
                notes=f"مصروف: {expense.title} - {expense.category}",
                user_id=current_user.id,
                reference_type="expense",
                reference_id=expense.id,
                reference_no=f"EXP-{expense.id}",
                commit=False,
            )
            expense.cash_transaction_id = cash_txn.id  # P1-4
        except ValueError as e:
            # The cash box refused (e.g. overdraft when negative cash is
            # disallowed). The expense must not persist without its cash
            # movement — fail the whole request atomically.
            db.rollback()
            raise HTTPException(status_code=400, detail=str(e))

    # Phase 0: the creation audit rides the same transaction as the
    # expense + its cash movement (previously creation wrote no audit
    # row at all). audit_log_atomic flushes, never commits.
    audit_log_atomic(
        db, request, current_user,
        action="expense_created",
        entity_type="expense",
        entity_id=expense.id,
        description={
            "title": expense.title,
            "category": expense.category,
            "amount": float(expense.amount or 0),
            "payment_method": expense.payment_method,
            "status": status_val,
            "cash_transaction_id": expense.cash_transaction_id,
            "idempotency_key": idempotency_key,
        },
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if idempotency_key:
            # Lost a same-key race at commit: the winner's expense (and
            # its single cash movement) is the answer for this intent.
            winner = (
                db.query(Expense)
                .options(joinedload(Expense.created_by_user))
                .filter(
                    Expense.created_by_user_id == current_user.id,
                    Expense.idempotency_key == idempotency_key,
                )
                .order_by(Expense.id.desc())
                .first()
            )
            if winner is not None:
                return _serialize_expense(winner, reveal_private=_is_owner_or_admin(current_user))
        raise
    expense = db.query(Expense).options(joinedload(Expense.created_by_user)).filter(Expense.id == expense.id).first()
    return _serialize_expense(expense, reveal_private=_is_owner_or_admin(current_user))


@router.post("/bulk-decision")
def bulk_decide_expenses(
    payload: ExpenseBulkDecisionIn,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    """Approve or reject pending expenses as one reviewed batch.

    Each record still passes through the single-expense decision path, so the
    cash movement, locked-month rule, self-approval limit, claim-before-cash
    guard and atomic audit remain identical. Records that are missing, no
    longer pending, locked, or refused by the cash policy are reported as
    skipped instead of rolling back decisions that already committed.
    """
    requested_ids = list(dict.fromkeys(payload.ids))
    decided_ids: list[int] = []
    skipped: list[dict[str, Any]] = []

    for expense_id in requested_ids:
        expense = db.query(Expense).filter(Expense.id == expense_id).first()
        if expense is None:
            skipped.append({"id": expense_id, "detail": "المصروف غير موجود"})
            continue
        if expense.status != "pending_audit":
            skipped.append({"id": expense_id, "detail": "المصروف ليس معلقًا"})
            continue

        try:
            if payload.action == "approve":
                approve_expense(expense_id, request=request, db=db, current_user=current_user)
            else:
                reject_expense(expense_id, request=request, db=db, current_user=current_user)
        except HTTPException as exc:
            db.rollback()
            skipped.append(
                {
                    "id": expense_id,
                    "detail": exc.detail if isinstance(exc.detail, str) else str(exc.detail),
                }
            )
            continue
        decided_ids.append(expense_id)

    return {
        "action": payload.action,
        "decided_ids": decided_ids,
        "decided_count": len(decided_ids),
        "skipped": skipped,
        "total_requested": len(requested_ids),
    }


@router.post("/{expense_id}/approve", response_model=ExpenseRead)
def approve_expense(
    expense_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    dialect_name = getattr(dialect, "name", "")

    query = db.query(Expense).filter(Expense.id == expense_id)
    if dialect_name and dialect_name != "sqlite":
        query = query.with_for_update()
    expense = query.first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    
    was_pending = expense.status == "pending_audit"
    if expense.status not in {"pending_audit", "approved"}:
        raise HTTPException(status_code=400, detail="لا يمكن اعتماد هذه الحالة")
    # A month the owner signed off is frozen: approving an expense inside it
    # would move money *after* the statement was closed, and the month's
    # figures would no longer describe it. The edit-request path already
    # refuses this; the direct approval must refuse it too.
    if _month_is_approved(db, expense.business_date or expense.expense_date or expense.created_at):
        raise HTTPException(status_code=400, detail="الشهر معتمد ولا يمكن اعتماد مصروفات فيه")
    # Phase 0 Maker-Checker: at/above SELF_APPROVAL_LIMIT the creator
    # cannot also be the approver — a different owner/admin must check
    # it. Below the limit the existing single-approver flow is unchanged.
    if (
        was_pending
        and expense.created_by_user_id == current_user.id
        and requires_second_approver(expense.amount)
    ):
        raise HTTPException(
            status_code=403,
            detail=(
                f"المصروف بقيمة {Decimal(str(expense.amount or 0)):.2f} ج.م "
                f"(حد الاعتماد الذاتي {SELF_APPROVAL_LIMIT:.2f} ج.م) يتطلب اعتماد مستخدم آخر"
            ),
        )
    previous_status = expense.status
    if was_pending:
        # Claim the decision before touching cash. A concurrent approve/reject
        # wins the single pending -> approved transition; the loser cannot
        # create a movement or overwrite the winner's status.
        claimed = (
            db.query(Expense)
            .filter(Expense.id == expense_id, Expense.status == "pending_audit")
            .update({Expense.status: "approved"}, synchronize_session=False)
        )
        if claimed != 1:
            db.rollback()
            raise HTTPException(status_code=409, detail="تمت مراجعة المصروف مسبقًا")

    # Snapshot before the commit: approving an expense is the operation that
    # actually moves money (it writes a `direction="out"` CashTransaction), so
    # it is the financial event most worth tracing back to a user + IP.
    snapshot = {
        "title": expense.title,
        "category": expense.category,
        "amount": float(expense.amount or 0),
        "payment_method": expense.payment_method,
        "previous_status": previous_status,
        "cash_movement_created": False,
    }

    if was_pending and expense.amount and float(expense.amount) > 0:
        existing = find_existing_cash_transaction(
            db,
            reference_type="expense",
            reference_id=expense.id,
            transaction_type="expense_payment",
        )
        if existing:
            expense.cash_transaction_id = existing.id  # P1-4
        if not existing:
            pm = str(expense.payment_method or "cash").strip().lower()
            try:
                cash_txn = create_cash_transaction(
                    db,
                    direction="out",
                    amount=float(expense.amount),
                    transaction_type="expense_payment",
                    payment_method=pm or "cash",
                    notes=f"مصروف معتمد: {expense.title} - {expense.category}",
                    user_id=current_user.id,
                    reference_type="expense",
                    reference_id=expense.id,
                    reference_no=f"EXP-{expense.id}",
                    commit=False,
                )
                expense.cash_transaction_id = cash_txn.id  # P1-4
            except ValueError as e:
                # Overdraft policy refused the movement — the approval must
                # not be recorded without its cash-box entry.
                db.rollback()
                raise HTTPException(status_code=400, detail=str(e))
            snapshot["cash_movement_created"] = True

    # Phase 0: the audit rides the approval transaction itself — it
    # previously committed first and audited after with a helper that
    # swallows its own failures, so money could move with no trail.
    audit_log_atomic(
        db, request, current_user,
        action="approve_expense",
        entity_type="expense",
        entity_id=expense_id,
        description=snapshot,
    )
    db.commit()
    db.refresh(expense)
    return _serialize_expense(expense, reveal_private=_is_owner_or_admin(current_user))


@router.post("/{expense_id}/reject", response_model=ExpenseRead)
def reject_expense(
    expense_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    expense = db.query(Expense).filter(Expense.id == expense_id).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")

    # Rejecting is the mirror of approving a *pending* expense. Only a
    # pending_audit expense can move to rejected — anything else means the
    # money already moved (or the decision is final elsewhere) and flipping
    # the label here would desync the cash box.
    if expense.status != "pending_audit":
        raise HTTPException(
            status_code=409,
            detail="يمكن رفض المصروف المعلّق فقط — المعتمد لا يمكن رفضه دون معالجة الخزينة",
        )
    ensure_month_open(
        db,
        expense.business_date or expense.expense_date or expense.created_at,
        "رفض مصروفاته",
    )

    # Rejecting blocks a payout, so it is the mirror of approve: both move the
    # expense across the audit boundary and both need a trail.
    snapshot = {
        "title": expense.title,
        "category": expense.category,
        "amount": float(expense.amount or 0),
        "previous_status": expense.status,
    }
    claimed = (
        db.query(Expense)
        .filter(Expense.id == expense_id, Expense.status == "pending_audit")
        .update({Expense.status: "rejected"}, synchronize_session=False)
    )
    if claimed != 1:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="يمكن رفض المصروف المعلّق فقط — المعتمد لا يمكن رفضه دون معالجة الخزينة",
        )
    # Phase 0: same atomic audit as approve — the trail commits with
    # the decision, never after it on a best-effort basis.
    audit_log_atomic(
        db, request, current_user,
        action="reject_expense",
        entity_type="expense",
        entity_id=expense_id,
        description=snapshot,
    )
    db.commit()
    db.refresh(expense)
    return _serialize_expense(expense, reveal_private=_is_owner_or_admin(current_user))


@router.post("/upload-invoice")
async def upload_invoice_image(
    file: UploadFile = File(...),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """رفع فاتورة مصروف (صورة أو PDF)."""
    # Phase 3: validate MIME/size/filename before processing
    content = await validate_image_or_pdf(file, max_size=10 * 1024 * 1024)
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in file.filename else "bin"
    safe_name = f"{uuid4().hex}.{ext}"
    upload_dir = get_upload_path("expenses")
    upload_dir.mkdir(parents=True, exist_ok=True)
    save_path = upload_dir / safe_name
    save_path.write_bytes(content)
    return {"url": f"/uploads/expenses/{safe_name}"}


@router.get("/receipts/{filename}")
def download_expense_receipt(
    filename: str,
    current_user: User = Depends(require_cashier_manager_owner),
):
    if not re.fullmatch(r"[A-Za-z0-9_-]+\.(?:pdf|png|jpe?g|webp|gif)", filename, re.IGNORECASE):
        raise HTTPException(status_code=404, detail="ملف الفاتورة غير موجود")

    upload_root = get_upload_path("expenses").resolve()
    target = (upload_root / filename).resolve(strict=False)
    assert_safe_destination(upload_root, target)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="ملف الفاتورة غير موجود")

    media_types = {
        ".pdf": "application/pdf",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
    }
    return FileResponse(
        target,
        media_type=media_types[target.suffix.lower()],
        filename=filename,
        content_disposition_type="inline",
    )


@router.get("/{expense_id}/history")
def get_expense_history(
    expense_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Everything that happened to one expense, in one read.

    The ledger row only carries the final state. This endpoint returns the
    approval requests (with their reviewer chain) plus the audit events
    (direct owner edits, approvals, rejections) so the details panel can show
    a complete, reviewable timeline. Owner-only fields are stripped for every
    other role at the serialization boundary.
    """
    expense = db.query(Expense).filter(Expense.id == expense_id).first()
    if expense is None:
        raise HTTPException(status_code=404, detail="المصروف غير موجود")
    reveal_private = _is_owner_or_admin(current_user)

    requests = (
        db.query(ExpenseEditRequest)
        .options(
            joinedload(ExpenseEditRequest.requested_by),
            joinedload(ExpenseEditRequest.manager_reviewed_by),
            joinedload(ExpenseEditRequest.approved_by),
        )
        .filter(ExpenseEditRequest.expense_id == expense_id)
        .order_by(ExpenseEditRequest.id.desc())
        .all()
    )
    request_ids = [row.id for row in requests]

    conditions = [
        and_(ActivityLog.entity_type == "expense", ActivityLog.entity_id == expense_id)
    ]
    if request_ids:
        conditions.append(
            and_(
                ActivityLog.entity_type == "expense_edit_request",
                ActivityLog.entity_id.in_(request_ids),
            )
        )
    logs = (
        db.query(ActivityLog)
        .options(joinedload(ActivityLog.user))
        .filter(or_(*conditions))
        .order_by(ActivityLog.id.desc())
        .limit(200)
        .all()
    )

    def person_name(person) -> str | None:
        if person is None:
            return None
        return person.full_name or person.username

    request_rows = []
    for row in requests:
        old_values = dict(row.old_values or {})
        requested_values = dict(row.requested_values or {})
        if not reveal_private:
            old_values.pop("internal_notes", None)
            requested_values.pop("internal_notes", None)
        request_rows.append(
            {
                "id": row.id,
                "status": row.status,
                "reason": row.reason,
                "notes": row.notes,
                "old_values": old_values,
                "requested_values": requested_values,
                "requested_by_name": person_name(row.requested_by),
                "requested_by_role": row.requested_by_role_snapshot
                or (row.requested_by.role if row.requested_by else None),
                "created_at": row.created_at,
                "manager_reviewed_by_name": person_name(row.manager_reviewed_by),
                "manager_reviewed_at": row.manager_reviewed_at,
                "manager_decision_note": row.manager_decision_note,
                "approved_by_name": person_name(row.approved_by),
                "reviewed_at": row.reviewed_at,
                "decision_note": row.decision_note,
            }
        )

    events = []
    for row in logs:
        details = _parse_audit_description(row.description)
        if not reveal_private:
            details = _strip_private_fields(details)
        actor = row.user
        events.append(
            {
                "id": f"log-{row.id}",
                "action": row.action,
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "actor_name": person_name(actor),
                "actor_role": actor.role if actor is not None else None,
                "at": row.created_at,
                "details": details,
            }
        )

    return {
        "expense_id": expense_id,
        "month_locked": _month_is_approved(
            db, expense.business_date or expense.expense_date or expense.created_at
        ),
        "requests": request_rows,
        "events": events,
    }


def _parse_audit_description(description: str | None) -> Any:
    """Audit rows hold JSON plus an `[ip=… | ua=…]` suffix; recover the JSON."""
    if not description:
        return None
    raw = str(description)
    marker = raw.rfind(" [")
    if marker != -1 and raw.rstrip().endswith("]"):
        raw = raw[:marker]
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return raw


def _strip_private_fields(value: Any) -> Any:
    """Drop owner-only fields from nested before/after snapshots."""
    if isinstance(value, dict):
        return {
            key: _strip_private_fields(item)
            for key, item in value.items()
            if key != "internal_notes"
        }
    if isinstance(value, list):
        return [_strip_private_fields(item) for item in value]
    return value


@router.put("/{expense_id}", response_model=ExpenseRead)
def update_expense(
    expense_id: int,
    payload: ExpenseOwnerUpdate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    """Owner/admin edits apply directly with a mandatory before/after audit."""
    query = db.query(Expense).filter(Expense.id == expense_id)
    if getattr(getattr(db, "bind", None), "dialect", None) and db.bind.dialect.name != "sqlite":
        query = query.with_for_update()
    expense = query.first()
    if expense is None:
        raise HTTPException(status_code=404, detail="المصروف غير موجود")

    source_day = expense.business_date or expense.expense_date or expense.created_at
    ensure_month_open(db, source_day, "تعديل مصروفاته")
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

    values = normalize_expense_values(
        payload.model_dump(exclude={"reason"}, exclude_unset=True),
        expense,
        allow_private=True,
    )
    destination_day = (
        parse_expense_date(values["expense_date"])
        if "expense_date" in values
        else source_day
    )
    ensure_month_open(db, destination_day, "نقل مصروف إليه")
    description = apply_expense_values(
        db,
        expense,
        values,
        actor=current_user,
        notes_prefix="مصروف (تعديل مباشر من المالك)",
    )
    audit_log_atomic(
        db,
        request,
        current_user,
        action="expense_owner_updated",
        entity_type="expense",
        entity_id=expense.id,
        description={"reason": payload.reason.strip(), **description},
    )
    db.commit()
    db.refresh(expense)
    return _serialize_expense(expense, reveal_private=True)


@router.delete("/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(
    expense_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    """Hard delete of a financial record — permanently disabled.

    Raising 403 is the whole point of keeping this route: it returns a clear
    "not allowed" instead of a 404 from a removed path, so the UI can explain
    the policy instead of looking broken.

    No audit_log call here — the operation cannot happen. The financial events
    on this router that DO move money (`approve_expense`, which writes a
    `direction="out"` CashTransaction) are the audited ones.
    """
    raise HTTPException(
        status_code=403, 
        detail="حذف السجلات المالية غير مسموح به لضمان نزاهة البيانات"
    )
