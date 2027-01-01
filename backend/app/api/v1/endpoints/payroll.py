import base64
import json
import logging
from datetime import datetime, timezone
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import func, and_, or_, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import require_any_staff, require_manage_employees, require_owner_manager_or_accountant, require_owner_or_admin, require_payroll_decider, require_roles
from fastapi.encoders import jsonable_encoder
from app.core import payroll_idempotency as pidemp
from app.core.audit import audit_log, audit_log_atomic
from app.core.clock import salon_now, utc_now_naive
from app.core.locking import lock_many, lock_one, supports_row_lock
from app.db.session import get_db
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.payroll_record import PayrollRecord
from app.models.salary_advance import SalaryAdvance
from app.models.user import User
from app.schemas.payroll import (
    PayrollAdvanceAgingBucket,
    PayrollArchiveResponse,
    PayrollBulkPayRequest,
    PayrollBulkPayResult,
    PayrollCalculateRequest,
    PayrollComposition,
    PayrollCreate,
    PayrollInsights,
    PayrollMonthlySummaryRow,
    PayrollPaymentMethodSlice,
    PayrollAnomalyItem,
    PayrollBulkDeleteRequest,
    PayrollBulkDeleteResult,
    PayrollPeriodLockRequest,
    PayrollSignatureVerifyRequest,
    PayrollPeriodLockStatus,
    PayrollRead,
    PayrollStatusSlice,
    PayrollSummary,
    PayrollTopEarner,
    PayrollUpdate,
)
from app.services import payroll_service
from app.services.payroll_realtime import publish_payroll_event
from app.services.expense_governance import ensure_month_open
from app.services.approval_events import record_approval_event

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/payroll", tags=["Payroll"])


class PayrollDecisionNote(BaseModel):
    """Optional note attached to an audit/cancel decision.

    The approvals center sends `manager_note` for every queue. Without a body
    parameter the note was silently dropped, so a cancelled payslip carried no
    recorded reason at all. Bounded like the other queues' notes.
    """

    manager_note: str | None = Field(default=None, max_length=2000)

# Only real columns are sortable. `getattr` used to accept any attribute name,
# so a typo silently fell back to an unordered query instead of failing.
SORTABLE_FIELDS = {
    "created_at",
    "updated_at",
    "employee_name_snapshot",
    "period_month",
    "period_year",
    "base_salary",
    "commission_amount",
    "bonus_amount",
    "deduction_amount",
    "advance_amount",
    "net_salary",
    "payment_date",
    "status",
}
PAYMENT_METHODS = {"cash", "card", "bank_transfer", "wallet", "instapay", "mada"}
PAYROLL_STATUSES = {"draft", "calculated", "audited", "paid", "cancelled"}
# Statuses an owner may set through the generic update endpoint. "paid" and
# "cancelled" are deliberately excluded: both have side effects on the cashbox
# and the advances ledger, so they must go through their dedicated endpoints.
EDITABLE_STATUSES = {"draft", "calculated", "audited"}


def _money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def _period_end(year: int, month: int) -> datetime:
    if month == 12:
        return datetime(year + 1, 1, 1)
    return datetime(year, month + 1, 1)


def _period_start(year: int, month: int) -> datetime:
    """First instant of the payroll period.

    The mirror of `_period_end`: a payslip covers [start, end), and the
    advances it settles must be the ones inside that window — the same window
    `payroll_service.calculate_expected_net_salary` snapshots them from.
    """
    return datetime(year, month, 1)


def _apply_sort(query, sort: Optional[str]):
    if sort:
        sort_field = sort.lstrip("-")
        if sort_field not in SORTABLE_FIELDS:
            raise HTTPException(status_code=400, detail=f"Unsupported payroll sort field: {sort_field}")
        column = getattr(PayrollRecord, sort_field)
        return query.order_by(column.desc() if sort.startswith("-") else column.asc())
    return query.order_by(PayrollRecord.created_at.desc())


def _apply_pagination(
    query,
    response: Response | None,
    *,
    skip: int,
    limit: int,
    page: Optional[int],
    page_size: Optional[int],
    size: Optional[int],
):
    """Normalize the three pagination dialects the frontend/API have used.

    `size` is accepted as an alias for `page_size` because the payroll page was
    sending it while the endpoint only read `page_size`; the result was a silent
    fallback to page 1 on every request.
    """
    effective_size = page_size or size
    eff_skip = skip
    eff_limit = limit
    if page is not None:
        eff_limit = effective_size or limit
        eff_skip = (page - 1) * eff_limit
    elif effective_size is not None:
        eff_limit = effective_size

    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)
    return query.offset(eff_skip).limit(eff_limit).all()


# ---------------------------------------------------------------------------
# Archive keyset (cursor) pagination with server-side sorting.
#
# Offset paging over a non-unique ordering is unstable and expensive on deep
# pages. The cursor pins the last row of the previous window — its sort keys
# plus id as the tiebreaker — and the next window is everything strictly
# after it in the same ordering, so pages neither skip nor repeat rows
# however many records share a sort value. Sorting is whitelisted
# (`period` composite, money columns, name, status, created_at); the token
# carries the sort it was minted for and a mismatch is a 400, as is any
# malformed token — never a silent fallback to page 1. v1 tokens (period
# DESC only) remain readable.
# ---------------------------------------------------------------------------

_ARCHIVE_CURSOR_VERSION = 2

ARCHIVE_SORT_FIELDS = {
    "period": None,
    "net_salary": PayrollRecord.net_salary,
    "base_salary": PayrollRecord.base_salary,
    "employee_name_snapshot": PayrollRecord.employee_name_snapshot,
    "status": PayrollRecord.status,
    "created_at": PayrollRecord.created_at,
}
ARCHIVE_DECIMAL_SORTS = {"net_salary", "base_salary"}


def _parse_archive_sort(raw: str | None) -> tuple[str, bool]:
    """(field, descending). Default: period DESC. '-' prefix means DESC."""
    if raw is None or str(raw).strip() == "":
        return "period", True
    desc = str(raw).startswith("-")
    field = str(raw)[1:] if desc else str(raw)
    if field not in ARCHIVE_SORT_FIELDS:
        raise HTTPException(status_code=400, detail=f"Unsupported archive sort field: {field}")
    return field, desc


def _archive_sort_values(record: PayrollRecord, field: str) -> list:
    if field == "period":
        return [record.period_year, record.period_month]
    value = getattr(record, field)
    if isinstance(value, datetime):
        return [value.isoformat()]
    if isinstance(value, Decimal):
        return [str(value)]
    return [value]


def _encode_archive_cursor(record: PayrollRecord, field: str, desc: bool) -> str:
    payload = {
        "v": _ARCHIVE_CURSOR_VERSION,
        "s": field,
        "d": 1 if desc else 0,
        "k": _archive_sort_values(record, field),
        "i": record.id,
    }
    return base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode()


def _decode_archive_cursor(raw: str, field: str, desc: bool) -> tuple[list, int]:
    try:
        payload = json.loads(base64.urlsafe_b64decode(raw.encode()))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid archive cursor")

    try:
        if payload.get("v") == 1:
            # Legacy period-DESC tokens stay readable for the default sort.
            if not (field == "period" and desc):
                raise HTTPException(status_code=400, detail="Archive cursor does not match the requested sort")
            year, month, record_id = int(payload["y"]), int(payload["m"]), int(payload["i"])
            if not (2000 <= year <= 2100) or not (1 <= month <= 12) or record_id < 1:
                raise ValueError("out of range")
            return [year, month], record_id

        if payload.get("v") != _ARCHIVE_CURSOR_VERSION or payload.get("s") != field or int(payload.get("d", -1)) != (1 if desc else 0):
            raise HTTPException(status_code=400, detail="Archive cursor does not match the requested sort")
        keys = payload["k"]
        record_id = int(payload["i"])
        if not isinstance(keys, list) or record_id < 1:
            raise ValueError("shape")

        if field == "period":
            if len(keys) != 2:
                raise ValueError("shape")
            year, month = int(keys[0]), int(keys[1])
            if not (2000 <= year <= 2100) or not (1 <= month <= 12):
                raise ValueError("out of range")
            return [year, month], record_id
        if len(keys) != 1:
            raise ValueError("shape")
        value = keys[0]
        if field in ARCHIVE_DECIMAL_SORTS:
            return [Decimal(str(value))], record_id
        if field == "created_at":
            return [datetime.fromisoformat(str(value))], record_id
        return [str(value)], record_id
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid archive cursor")


def _archive_cursor_condition(field: str, desc: bool, keys: list, record_id: int):
    """Rows strictly after the cursor row in the requested ordering."""
    if field == "period":
        year, month = keys
        col_y, col_m = PayrollRecord.period_year, PayrollRecord.period_month
        if desc:
            return or_(
                col_y < year,
                and_(col_y == year, col_m < month),
                and_(col_y == year, col_m == month, PayrollRecord.id < record_id),
            )
        return or_(
            col_y > year,
            and_(col_y == year, col_m > month),
            and_(col_y == year, col_m == month, PayrollRecord.id > record_id),
        )

    column = ARCHIVE_SORT_FIELDS[field]
    value = keys[0]
    if desc:
        return or_(column < value, and_(column == value, PayrollRecord.id < record_id))
    return or_(column > value, and_(column == value, PayrollRecord.id > record_id))


def _archive_order_by(field: str, desc: bool):
    id_order = PayrollRecord.id.desc() if desc else PayrollRecord.id.asc()
    if field == "period":
        year_order = PayrollRecord.period_year.desc() if desc else PayrollRecord.period_year.asc()
        month_order = PayrollRecord.period_month.desc() if desc else PayrollRecord.period_month.asc()
        return [year_order, month_order, id_order]
    column = ARCHIVE_SORT_FIELDS[field]
    return [column.desc() if desc else column.asc(), id_order]


def _ensure_period_open_or_400(db: Session, year: int, month: int) -> None:
    """Compliance lock gate for HTTP handlers (ValueError → 400)."""
    try:
        payroll_service.ensure_payroll_period_open(db, year, month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("", response_model=List[PayrollRead])
def list_payrolls(
    response: Response = None,
    db: Session = Depends(get_db),
    month: Optional[int] = None,
    year: Optional[int] = None,
    employee_id: Optional[int] = None,
    q: Optional[str] = Query(None, description="Search employee name snapshot"),
    status_filter: Optional[str] = Query(None, alias="status"),
    statuses: Optional[str] = Query(None, description="Comma-separated statuses, e.g. draft,calculated"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    page: Optional[int] = Query(None, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=500),
    size: Optional[int] = Query(None, ge=1, le=500, description="Alias for page_size"),
    sort: Optional[str] = Query(None, description="Sort field. '-' prefix for DESC"),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    query = db.query(PayrollRecord)
    if month:
        query = query.filter(PayrollRecord.period_month == month)
    if year:
        query = query.filter(PayrollRecord.period_year == year)
    if employee_id:
        query = query.filter(PayrollRecord.employee_id == employee_id)
    if q and q.strip():
        query = query.filter(PayrollRecord.employee_name_snapshot.ilike(f"%{q.strip()}%"))
    if statuses:
        # Multi-status filter for queues that span a transition (the
        # approvals inbox wants draft+calculated, not one terminal state).
        wanted = [s.strip() for s in statuses.split(",") if s.strip()]
        invalid = [s for s in wanted if s not in PAYROLL_STATUSES]
        if invalid:
            raise HTTPException(status_code=400, detail=f"Unknown payroll status: {invalid}")
        query = query.filter(PayrollRecord.status.in_(wanted))
    elif status_filter:
        if status_filter not in PAYROLL_STATUSES:
            raise HTTPException(status_code=400, detail=f"Unknown payroll status: {status_filter}")
        query = query.filter(PayrollRecord.status == status_filter)

    query = _apply_sort(query, sort)
    return _apply_pagination(
        query,
        response,
        skip=skip,
        limit=limit,
        page=page,
        page_size=page_size,
        size=size,
    )


@router.get("/all", response_model=List[PayrollRead])
def list_all_payrolls(
    response: Response = None,
    db: Session = Depends(get_db),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    page: Optional[int] = Query(None, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=500),
    size: Optional[int] = Query(None, ge=1, le=500),
    sort: Optional[str] = Query(None),
    statuses: Optional[str] = Query(None, description="Comma-separated statuses"),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    query = db.query(PayrollRecord)
    if statuses:
        wanted = [s.strip() for s in statuses.split(",") if s.strip()]
        invalid = [s for s in wanted if s not in PAYROLL_STATUSES]
        if invalid:
            raise HTTPException(status_code=400, detail=f"Unknown payroll status: {invalid}")
        query = query.filter(PayrollRecord.status.in_(wanted))
    query = _apply_sort(query, sort)
    return _apply_pagination(
        query,
        response,
        skip=skip,
        limit=limit,
        page=page,
        page_size=page_size,
        size=size,
    )


@router.get("/mine", response_model=List[PayrollRead])
def list_my_payrolls(
    response: Response = None,
    db: Session = Depends(get_db),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(require_any_staff),
):
    """The signed-in employee's own payslips, newest period first.

    Self-service read: resolves the caller to their Employee row via
    `user_id` and returns only that employee's records. Staff without a
    linked employee record simply have no payslips to show.
    """
    employee = (
        db.query(Employee).filter(Employee.user_id == current_user.id).first()
    )
    if employee is None:
        if response is not None:
            response.headers["X-Total-Count"] = "0"
        return []

    query = db.query(PayrollRecord).filter(PayrollRecord.employee_id == employee.id)
    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
    return (
        query.order_by(
            PayrollRecord.period_year.desc(),
            PayrollRecord.period_month.desc(),
            PayrollRecord.created_at.desc(),
        )
        .offset(skip)
        .limit(limit)
        .all()
    )


@router.get("/expected-net")
def get_expected_net(
    employee_id: Optional[int] = None,
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    # If not owner/manager, can only see their own.
    target_id = employee_id
    if current_user.role not in ["owner", "manager", "admin"]:
        emp = db.query(Employee).filter(Employee.user_id == current_user.id).first()
        if not emp:
            raise HTTPException(status_code=404, detail="Employee record not found for this user")
        # A non-management caller asking for SOMEONE ELSE's expected net used to
        # be silently redirected to their own row — the screen would then render
        # the caller's salary under another employee's name. Fail explicitly
        # instead. Self-service (own id, or no id) still works.
        if employee_id is not None and int(employee_id) != int(emp.id):
            raise HTTPException(
                status_code=403,
                detail="يمكنك عرض الراتب المتوقع لنفسك فقط",
            )
        target_id = emp.id

    if not target_id:
        raise HTTPException(status_code=400, detail="employee_id is required for managers/owners")

    now = salon_now()
    m = month or now.month
    y = year or now.year

    return payroll_service.calculate_expected_net_salary(db, target_id, m, y)


@router.post("/calculate", response_model=List[PayrollRead])
def calculate_payroll(
    req: PayrollCalculateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    # A locked period is a closed book: recalculating it would rewrite
    # figures that were sealed (and may already have left the cashbox).
    _ensure_period_open_or_400(db, req.year, req.month)

    results = []

    # Full-day absence penalties are generated as part of payroll calculation —
    # this is the "automatic" half of the absence system. Idempotent.
    from app.services.absence_service import ensure_absence_penalties

    ensure_absence_penalties(db, year=req.year, month=req.month, created_by_user_id=current_user.id)

    employees = db.query(Employee).filter(Employee.is_active == True).all()  # noqa: E712

    for emp in employees:
        # Lock the existing record so a concurrent pay cannot land between
        # this status check and the field writes below (pay claims the row
        # atomically; calculate must not then overwrite a paid record).
        existing = (
            db.query(PayrollRecord)
            .filter(
                PayrollRecord.employee_id == emp.id,
                PayrollRecord.period_month == req.month,
                PayrollRecord.period_year == req.year,
            )
        )
        if supports_row_lock(db):
            existing = existing.with_for_update()
        existing = existing.first()

        # Paid/audited records are a closed book: recalculating them would
        # rewrite a figure that has already left the cashbox.
        if existing and existing.status not in ("cancelled", "draft"):
            results.append(existing)
            continue

        calc = payroll_service.calculate_expected_net_salary(db, emp.id, req.month, req.year)

        commission_amount = calc["commission_amount"]
        advance_amount = calc["advance_amount"]
        bonus = calc["attendance_bonus"] + calc["discipline_bonus"]
        deductions = (
            calc["fixed_deductions"]
            + calc["auto_deduction"]
            + calc.get("social_insurance_amount", Decimal("0"))
            + calc.get("income_tax_amount", Decimal("0"))
        )
        net_salary = calc["net_salary"]

        if existing:  # draft or cancelled can be reused
            existing.commission_amount = commission_amount
            existing.bonus_amount = bonus
            existing.deduction_amount = deductions
            existing.advance_amount = advance_amount
            existing.net_salary = net_salary
            existing.status = "calculated"
            existing.employee_name_snapshot = (
                emp.full_name or emp.display_name or existing.employee_name_snapshot
            )
            existing.role_snapshot = emp.job_title.upper() if emp.job_title else existing.role_snapshot
            new_record = existing
        else:
            new_record = PayrollRecord(
                employee_id=emp.id,
                employee_name_snapshot=emp.full_name or emp.display_name or f"Employee #{emp.id}",
                role_snapshot=emp.job_title.upper() if emp.job_title else "STAFF",
                period_month=req.month,
                period_year=req.year,
                base_salary=emp.base_salary,
                commission_amount=commission_amount,
                bonus_amount=bonus,
                deduction_amount=deductions,
                advance_amount=advance_amount,
                net_salary=net_salary,
                status="calculated",
                created_by_id=current_user.id,
            )
            db.add(new_record)

        results.append(new_record)

    db.commit()
    for record in results:
        db.refresh(record)

    publish_payroll_event(
        "payroll_calculated", year=req.year, month=req.month, actor_id=current_user.id, count=len(results)
    )
    return results


@router.get("/summary", response_model=PayrollSummary)
def get_payroll_summary(
    month: int = Query(..., ge=1, le=12),
    year: int = Query(..., ge=2000, le=2100),
    employee_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    query = db.query(PayrollRecord).filter(
        PayrollRecord.period_month == month,
        PayrollRecord.period_year == year,
    )
    if employee_id:
        query = query.filter(PayrollRecord.employee_id == employee_id)

    all_records = query.all()
    records = [r for r in all_records if r.status != "cancelled"]
    cancelled_count = len(all_records) - len(records)
    paid = [r for r in records if r.status == "paid"]
    unpaid = [r for r in records if r.status != "paid"]

    total_net = sum((_money(r.net_salary) for r in records), Decimal("0.00"))
    paid_total = sum((_money(r.net_salary) for r in paid), Decimal("0.00"))
    unpaid_total = sum((_money(r.net_salary) for r in unpaid), Decimal("0.00"))
    average = (total_net / len(records)).quantize(Decimal("0.01")) if records else Decimal("0.00")

    return {
        "month": month,
        "year": year,
        "total_base_salary": sum((_money(r.base_salary) for r in records), Decimal("0.00")),
        "total_commissions": sum((_money(r.commission_amount) for r in records), Decimal("0.00")),
        "total_bonuses": sum((_money(r.bonus_amount) for r in records), Decimal("0.00")),
        "total_deductions": sum((_money(r.deduction_amount) for r in records), Decimal("0.00")),
        "total_advances": sum((_money(r.advance_amount) for r in records), Decimal("0.00")),
        "total_net_salary": total_net,
        "paid_total": paid_total,
        "unpaid_total": unpaid_total,
        "employees_count": len(records),
        "paid_count": len(paid),
        "unpaid_count": len(unpaid),
        "cancelled_count": cancelled_count,
        "average_net_salary": average,
    }


@router.get("/insights", response_model=PayrollInsights)
def get_payroll_insights(
    month: int = Query(..., ge=1, le=12),
    year: int = Query(..., ge=2000, le=2100),
    employee_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Everything the payroll page needs beyond the aggregate summary.

    Kept in one query set so the chart, the top-earner list and the advances
    aging panel cannot disagree with each other or with `/summary`.
    """
    query = db.query(PayrollRecord).filter(
        PayrollRecord.period_month == month,
        PayrollRecord.period_year == year,
    )
    if employee_id:
        query = query.filter(PayrollRecord.employee_id == employee_id)

    all_records = query.all()
    active = [r for r in all_records if r.status != "cancelled"]
    cancelled = [r for r in all_records if r.status == "cancelled"]
    paid = [r for r in active if r.status == "paid"]

    by_status = {}
    for record in all_records:
        key = record.status or "draft"
        entry = by_status.setdefault(key, {"count": 0, "amount": Decimal("0.00")})
        entry["count"] += 1
        entry["amount"] += _money(record.net_salary)

    status_mix = [
        PayrollStatusSlice(
            status=key,
            count=by_status.get(key, {}).get("count", 0),
            amount=by_status.get(key, {}).get("amount", Decimal("0.00")),
        )
        for key in ("draft", "calculated", "audited", "paid", "cancelled")
    ]

    top_earners = [
        PayrollTopEarner(
            employee_id=r.employee_id,
            name=r.employee_name_snapshot or f"Employee #{r.employee_id}",
            role=r.role_snapshot,
            net_salary=_money(r.net_salary),
            status=r.status or "draft",
        )
        for r in sorted(active, key=lambda row: _money(row.net_salary), reverse=True)[:5]
    ]

    method_totals = {}
    for record in paid:
        key = (record.payment_method or "cash").strip() or "cash"
        entry = method_totals.setdefault(key, {"count": 0, "amount": Decimal("0.00")})
        entry["count"] += 1
        entry["amount"] += _money(record.net_salary)
    payment_methods = [
        PayrollPaymentMethodSlice(method=key, count=value["count"], amount=value["amount"])
        for key, value in sorted(method_totals.items(), key=lambda item: item[1]["amount"], reverse=True)
    ]

    advances_query = db.query(SalaryAdvance).filter(SalaryAdvance.is_deducted == False)  # noqa: E712
    if employee_id:
        advances_query = advances_query.filter(SalaryAdvance.employee_id == employee_id)
    pending_advances = advances_query.all()

    today = utc_now_naive().date()
    buckets = {
        "0-30": {"count": 0, "amount": Decimal("0.00")},
        "31-60": {"count": 0, "amount": Decimal("0.00")},
        "61-90": {"count": 0, "amount": Decimal("0.00")},
        "90+": {"count": 0, "amount": Decimal("0.00")},
    }
    # Aging measures what is still recoverable, not the original advance:
    # a partially settled advance contributes only its remaining balance.
    pending_advances = [
        advance
        for advance in pending_advances
        if _money(getattr(advance, "remaining_amount", advance.amount)) > 0
    ]
    for advance in pending_advances:
        advance_day = advance.advance_date
        if advance_day is not None:
            if advance_day.tzinfo is not None:
                advance_day = advance_day.astimezone(timezone.utc).replace(tzinfo=None)
            age = max(0, (today - advance_day.date()).days)
        else:
            age = 0
        bucket = "0-30" if age <= 30 else "31-60" if age <= 60 else "61-90" if age <= 90 else "90+"
        buckets[bucket]["count"] += 1
        buckets[bucket]["amount"] += _money(getattr(advance, "remaining_amount", advance.amount))

    advance_aging = [
        PayrollAdvanceAgingBucket(bucket=key, count=value["count"], amount=value["amount"])
        for key, value in buckets.items()
    ]

    base = sum((_money(r.base_salary) for r in active), Decimal("0.00"))
    commissions = sum((_money(r.commission_amount) for r in active), Decimal("0.00"))
    bonuses = sum((_money(r.bonus_amount) for r in active), Decimal("0.00"))
    deductions = sum((_money(r.deduction_amount) for r in active), Decimal("0.00"))
    advance_deductions = sum((_money(r.advance_amount) for r in active), Decimal("0.00"))
    net = sum((_money(r.net_salary) for r in active), Decimal("0.00"))
    nets = sorted(_money(r.net_salary) for r in active)
    median = nets[len(nets) // 2] if len(nets) % 2 == 1 else (
        (nets[len(nets) // 2 - 1] + nets[len(nets) // 2]) / 2 if nets else Decimal("0.00")
    )

    return {
        "month": month,
        "year": year,
        "status_mix": status_mix,
        "top_earners": top_earners,
        "payment_methods": payment_methods,
        "advance_aging": advance_aging,
        "composition": PayrollComposition(
            base=base,
            commissions=commissions,
            bonuses=bonuses,
            deductions=deductions,
            advances=advance_deductions,
            gross=base + commissions + bonuses,
            net=net,
        ),
        "pending_advances": sum(
            (_money(getattr(a, "remaining_amount", a.amount)) for a in pending_advances),
            Decimal("0.00"),
        ),
        "pending_advances_count": len(pending_advances),
        "average_net": (net / len(active)).quantize(Decimal("0.01")) if active else Decimal("0.00"),
        "median_net": median.quantize(Decimal("0.01")),
        "headcount": len(active),
        "paid_count": len(paid),
        "unpaid_count": len(active) - len(paid),
        "cancelled_count": len(cancelled),
    }


@router.get("/archive", response_model=PayrollArchiveResponse)
def get_payroll_archive(
    db: Session = Depends(get_db),
    start_month: Optional[int] = Query(None, ge=1, le=12),
    start_year: Optional[int] = None,
    end_month: Optional[int] = Query(None, ge=1, le=12),
    end_year: Optional[int] = None,
    month: Optional[int] = Query(None, ge=1, le=12),
    employee_id: Optional[int] = None,
    status: Optional[str] = None,
    q: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    cursor: Optional[str] = Query(
        None, description="Opaque keyset cursor from a previous response's nextCursor; when set, skip is ignored"
    ),
    sort: Optional[str] = Query(
        None,
        description="Sort field (period, net_salary, base_salary, employee_name_snapshot, status, created_at); '-' prefix for DESC. Default -period",
    ),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    if status is not None and status not in PAYROLL_STATUSES:
        raise HTTPException(status_code=400, detail=f"Unknown payroll status: {status}")
    sort_field, sort_desc = _parse_archive_sort(sort)

    conditions = []
    if start_year:
        conditions.append(PayrollRecord.period_year >= start_year)
    if end_year:
        conditions.append(PayrollRecord.period_year <= end_year)
    # Month dimension (the archive UI picks ONE month across the selected
    # year range). `month` is the explicit form; the legacy
    # start_month=end_month pair is honoured as the same single-month filter
    # instead of being silently dropped (the old handler accepted the params
    # and never applied them). A start<end pair filters the month range.
    effective_month = month
    if effective_month is None and start_month is not None and end_month is not None:
        if start_month == end_month:
            effective_month = start_month
        else:
            conditions.append(PayrollRecord.period_month >= start_month)
            conditions.append(PayrollRecord.period_month <= end_month)
    elif effective_month is None:
        if start_month is not None:
            conditions.append(PayrollRecord.period_month >= start_month)
        if end_month is not None:
            conditions.append(PayrollRecord.period_month <= end_month)
    if effective_month is not None:
        conditions.append(PayrollRecord.period_month == effective_month)

    if employee_id:
        conditions.append(PayrollRecord.employee_id == employee_id)
    if status:
        conditions.append(PayrollRecord.status == status)
    if q and q.strip():
        conditions.append(PayrollRecord.employee_name_snapshot.ilike(f"%{q.strip()}%"))

    query = db.query(PayrollRecord)
    if conditions:
        query = query.filter(*conditions)

    total = query.count()
    # `id` is always the final tiebreaker, making the ordering total —
    # without it rows sharing a sort value have no defined order and
    # neither paging scheme can promise a stable window.
    ordered = query.order_by(*_archive_order_by(sort_field, sort_desc))

    next_cursor: str | None = None
    if cursor is not None:
        # Keyset window: total/aggregates below still describe the whole
        # filtered set, only the returned slice moves.
        cursor_keys, cursor_id = _decode_archive_cursor(cursor, sort_field, sort_desc)
        window = ordered.filter(_archive_cursor_condition(sort_field, sort_desc, cursor_keys, cursor_id))
        fetched = window.limit(limit + 1).all()
        has_more = len(fetched) > limit
        items = fetched[:limit]
        next_cursor = _encode_archive_cursor(items[-1], sort_field, sort_desc) if has_more and items else None
        effective_skip = 0
    else:
        # Offset window — but still mint the cursor for the last row served,
        # so a client can start on offset page 1 and continue keyset-wise
        # (the only way to enter cursor mode, since page 1 has no cursor).
        fetched = ordered.offset(skip).limit(limit + 1).all()
        has_more = len(fetched) > limit
        items = fetched[:limit]
        next_cursor = _encode_archive_cursor(items[-1], sort_field, sort_desc) if has_more and items else None
        effective_skip = skip

    # Whole-filter aggregates for the KPI strip (cancelled excluded from the
    # money figures). Computed in SQL over the same conditions so the strip
    # can never again show just the current page dressed as a total.
    def _sum(*extra):
        value = (
            db.query(func.sum(PayrollRecord.net_salary))
            .filter(*conditions, *extra)
            .scalar()
        )
        return Decimal(str(value or 0))

    active_conditions = [PayrollRecord.status != "cancelled"]
    filtered_net_total = _sum(*active_conditions)
    filtered_paid_total = _sum(PayrollRecord.status == "paid")
    active_count = db.query(func.count(PayrollRecord.id)).filter(*conditions, *active_conditions).scalar() or 0
    filtered_paid_count = (
        db.query(func.count(PayrollRecord.id))
        .filter(*conditions, PayrollRecord.status == "paid")
        .scalar()
        or 0
    )
    filtered_average_net = (
        (filtered_net_total / active_count).quantize(Decimal("0.01")) if active_count else Decimal("0.00")
    )

    return {
        "items": items,
        "total": total,
        "skip": effective_skip,
        "limit": limit,
        "filtered_net_total": filtered_net_total,
        "filtered_paid_total": filtered_paid_total,
        "filtered_paid_count": int(filtered_paid_count),
        "filtered_active_count": int(active_count),
        "filtered_average_net": filtered_average_net,
        "next_cursor": next_cursor,
        "has_more": has_more,
    }


@router.get("/analytics/monthly", response_model=List[PayrollMonthlySummaryRow])
def get_payroll_monthly_analytics(
    year: Optional[int] = Query(None, ge=2000, le=2100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Per-period payroll roll-up from `mv_monthly_payroll_summary`.

    The roll-up is materialized on PostgreSQL (plain view on SQLite) and
    refreshed explicitly; `monthly_payroll_summary` falls back to the same
    aggregates computed live when the view does not exist yet.
    """
    return payroll_service.monthly_payroll_summary(db, year=year)


@router.post("/analytics/refresh")
def refresh_payroll_analytics(
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    """Refresh the payroll analytics roll-ups (owner/admin only).

    Plain REFRESH (not CONCURRENTLY): the concurrent form cannot run inside
    the request transaction, and these roll-ups are small enough that the
    brief lock is acceptable for a manual/nightly refresh. On dialects
    without materialized views the roll-ups are live views, so there is
    nothing to refresh.
    """
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    dialect_name = getattr(dialect, "name", "")
    refreshed: List[str] = []
    if dialect_name == "postgresql":
        for view in ("mv_monthly_payroll_summary", "mv_employee_yearly_earnings"):
            db.execute(text(f"REFRESH MATERIALIZED VIEW {view}"))
            refreshed.append(view)
    audit_log_atomic(
        db,
        request,
        current_user,
        action="refresh_payroll_analytics",
        entity_type="payroll_record",
        entity_id=None,
        description={"dialect": dialect_name, "refreshed": refreshed},
    )
    db.commit()
    return {"refreshed": refreshed, "dialect": dialect_name}


def _period_lock_status(db: Session, year: int, month: int) -> dict:
    lock = payroll_service.get_payroll_period_lock(db, year, month)
    if lock is None:
        return {"period_year": year, "period_month": month, "locked": False}
    return {
        "period_year": lock.period_year,
        "period_month": lock.period_month,
        "locked": True,
        "locked_by_id": lock.locked_by_id,
        "locked_at": lock.locked_at,
        "reason": lock.reason,
    }


@router.get("/periods/{year}/{month}/lock", response_model=PayrollPeriodLockStatus)
def get_payroll_period_lock(
    year: int,
    month: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    if not 1 <= month <= 12:
        raise HTTPException(status_code=400, detail="month must be between 1 and 12")
    return _period_lock_status(db, year, month)


@router.post("/periods/{year}/{month}/lock", response_model=PayrollPeriodLockStatus)
def lock_payroll_period_endpoint(
    year: int,
    month: int,
    payload: PayrollPeriodLockRequest | None = None,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    if not 1 <= month <= 12:
        raise HTTPException(status_code=400, detail="month must be between 1 and 12")
    try:
        lock = payroll_service.lock_payroll_period(
            db, year, month, locked_by_id=current_user.id, reason=(payload.reason if payload else None)
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    audit_log_atomic(
        db,
        request,
        current_user,
        action="lock_payroll_period",
        entity_type="payroll_period_lock",
        entity_id=lock.id,
        description={"period": f"{year}-{month:02d}", "reason": lock.reason},
    )
    db.commit()
    db.refresh(lock)
    publish_payroll_event("payroll_period_locked", year=year, month=month, actor_id=current_user.id)
    return _period_lock_status(db, year, month)


@router.post("/periods/{year}/{month}/unlock", response_model=PayrollPeriodLockStatus)
def unlock_payroll_period_endpoint(
    year: int,
    month: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    if not 1 <= month <= 12:
        raise HTTPException(status_code=400, detail="month must be between 1 and 12")
    if not payroll_service.unlock_payroll_period(db, year, month):
        raise HTTPException(status_code=404, detail="Payroll period is not locked")
    audit_log_atomic(
        db,
        request,
        current_user,
        action="unlock_payroll_period",
        entity_type="payroll_period_lock",
        entity_id=None,
        description={"period": f"{year}-{month:02d}"},
    )
    db.commit()
    publish_payroll_event("payroll_period_unlocked", year=year, month=month, actor_id=current_user.id)
    return _period_lock_status(db, year, month)


@router.get("/period-locks")
def list_payroll_period_locks(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Every sealed payroll period (the archive badges rows by period)."""
    from app.models.payroll_period_lock import PayrollPeriodLock

    locks = db.query(PayrollPeriodLock).order_by(PayrollPeriodLock.period_year.desc(), PayrollPeriodLock.period_month.desc()).all()
    return {
        "locks": [
            {
                "periodYear": lock.period_year,
                "periodMonth": lock.period_month,
                "lockedById": lock.locked_by_id,
                "lockedAt": lock.locked_at.isoformat() if lock.locked_at else None,
                "reason": lock.reason,
            }
            for lock in locks
        ]
    }


@router.post("/archive/bulk-delete", response_model=PayrollBulkDeleteResult)
def bulk_delete_payroll_archive(
    payload: PayrollBulkDeleteRequest,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    """Cancels many archive records atomically (same semantics as DELETE /{id}).

    Every record is validated first — all must exist, none may be paid (a
    paid payslip's expense/cash movement already exists) and none may sit in
    a locked period — then all are soft-cancelled in one commit with one
    audit entry. A failure anywhere cancels nothing.
    """
    ids = list(dict.fromkeys(payload.ids))
    records = db.query(PayrollRecord).filter(PayrollRecord.id.in_(ids)).all()
    by_id = {record.id: record for record in records}

    missing = [record_id for record_id in ids if record_id not in by_id]
    if missing:
        raise HTTPException(status_code=404, detail=f"Payroll records not found: {missing}")

    paid = [record.id for record in records if record.status == "paid"]
    if paid:
        raise HTTPException(status_code=400, detail=f"Cannot delete paid payroll records: {paid}")

    try:
        for record in records:
            payroll_service.ensure_payroll_period_open(db, record.period_year, record.period_month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    already_cancelled = [record.id for record in records if record.status == "cancelled"]
    for record in records:
        if record.status != "cancelled":
            previous_status = record.status
            record.status = "cancelled"
            db.add(record)
            record_approval_event(
                db,
                kind="payroll",
                source_id=record.id,
                action="cancel",
                from_status=previous_status,
                to_status="cancelled",
                actor_id=current_user.id,
            )
    audit_log_atomic(
        db,
        request,
        current_user,
        action="bulk_cancel_payroll_archive",
        entity_type="payroll_record",
        entity_id=None,
        description={"ids": ids, "already_cancelled": already_cancelled},
    )
    db.commit()

    publish_payroll_event("payroll_bulk_cancelled", actor_id=current_user.id, ids=ids)
    return {"cancelled_count": len(ids) - len(already_cancelled), "ids": ids}


@router.get("/exchange-rates")
def get_payroll_exchange_rates(
    current_user: User = Depends(require_any_staff),
):
    """Live display rates (EGP per unit) for payroll currency presentation.

    Reference data only — never used for accounting. Owner-maintained rates
    in the financial rules take precedence on the frontend; this endpoint
    keeps every other role (and any rate the owner never touched) current.
    """
    from app.services.exchange_rates import get_display_exchange_rates

    return get_display_exchange_rates()


@router.get("/tax-plugins")
def list_payroll_tax_plugins(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Registered statutory-deduction plugins + the owner's active selection."""
    from app.services.financial_policy import get_financial_policy
    from app.services.payroll_plugins import list_tax_plugins

    active = get_financial_policy(db).get("payrollTaxPlugin") or "generic"
    return {"active": active, "plugins": list_tax_plugins()}


@router.get("/anomalies", response_model=List[PayrollAnomalyItem])
def get_payroll_anomalies(
    month: int = Query(..., ge=1, le=12),
    year: int = Query(..., ge=2000, le=2100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Smart-alert bulletin for one period (advisory, never blocks payroll)."""
    return payroll_service.payroll_anomalies(db, year=year, month=month)


@router.get("/{payroll_id}/signature")
def get_payslip_signature(
    payroll_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    record = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")
    info = payroll_service.payslip_signature_info(record)
    return {
        "payrollId": record.id,
        "signature": info["signature"],
        "algorithm": info["algorithm"],
    }


@router.post("/verify-signature")
def verify_payslip_signature_endpoint(
    payload: PayrollSignatureVerifyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    record = db.query(PayrollRecord).filter(PayrollRecord.id == payload.payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")
    return {
        "payrollId": record.id,
        "valid": payroll_service.verify_payslip_signature(record, payload.signature),
    }


@router.post("", response_model=PayrollRead, status_code=status.HTTP_201_CREATED)
def create_payroll(
    payload: PayrollCreate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    payload_data = payload.model_dump()
    # Manual creation must never bypass the pay/cancel side-effect flows.
    # A record can start as draft/calculated/audited, but not paid/cancelled.
    requested_status = str(payload_data.get("status") or "draft").strip().lower()
    if requested_status not in EDITABLE_STATUSES:
        requested_status = "draft"
    payload_data["status"] = requested_status
    payload_data["payment_date"] = None
    payload_data["expense_id"] = None
    _ensure_period_open_or_400(db, payload_data["period_year"], payload_data["period_month"])

    # Manual adjustments are allowed on the five components, but net_salary is
    # never trusted from a client: derive it with the same formula update_payroll
    # uses so a crafted POST cannot invent money or skip an audit trail.
    derived_net = (
        _money(payload_data.get("base_salary"))
        + _money(payload_data.get("commission_amount"))
        + _money(payload_data.get("bonus_amount"))
        - _money(payload_data.get("deduction_amount"))
        - _money(payload_data.get("advance_amount"))
    )
    if derived_net < 0:
        raise HTTPException(
            status_code=400,
            detail="Deductions and advances cannot exceed base, commissions and bonuses",
        )
    payload_data["net_salary"] = derived_net

    # Snapshot identity from the Employee master when the employee exists — a
    # valid employee_id must not accept a spoofed name/role snapshot.
    emp = db.query(Employee).filter(Employee.id == payload_data["employee_id"]).first()
    if emp is not None:
        if emp.full_name:
            payload_data["employee_name_snapshot"] = emp.full_name
        if emp.job_title:
            payload_data["role_snapshot"] = emp.job_title.upper()

    new_record = PayrollRecord(**payload_data, created_by_id=current_user.id)
    try:
        db.add(new_record)
        db.flush()
        audit_log_atomic(
            db,
            request,
            current_user,
            action="create_payroll",
            entity_type="payroll_record",
            entity_id=new_record.id,
            description={
                "after": {
                    "status": new_record.status,
                    "base_salary": str(new_record.base_salary),
                    "commission_amount": str(new_record.commission_amount),
                    "bonus_amount": str(new_record.bonus_amount),
                    "deduction_amount": str(new_record.deduction_amount),
                    "advance_amount": str(new_record.advance_amount),
                    "net_salary": str(new_record.net_salary),
                    "notes": new_record.notes,
                },
            },
        )
        db.commit()
    except IntegrityError:
        # One payslip per employee per period: a duplicate is a client
        # conflict to explain, not a 500 with a database message. The flush +
        # audit are inside one transaction, so rollback discards both.
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="يوجد بالفعل سجل راتب لهذا الموظف في هذه الفترة",
        )
    db.refresh(new_record)
    return new_record


@router.get("/{payroll_id}", response_model=PayrollRead)
def get_payroll(
    payroll_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    record = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")
    return record


@router.put("/{payroll_id}", response_model=PayrollRead)
def update_payroll(
    payroll_id: int,
    payload: PayrollUpdate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    record = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")

    update_data = payload.model_dump(exclude_unset=True)

    # A locked period changes nothing that moves money; the free-text note
    # stays editable (it is evidence, not a figure).
    if payroll_service.is_payroll_period_locked(db, record.period_year, record.period_month):
        extra = set(update_data) - {"notes"}
        if extra:
            raise HTTPException(
                status_code=400,
                detail=f"Payroll period {record.period_year}-{record.period_month:02d} is locked — only notes can be edited",
            )

    # A paid record has already produced an expense and a cash transaction;
    # a cancelled one must stay exactly as it was when it was voided. Changing
    # their components would leave the ledger describing a different amount,
    # so only the free-text note remains editable.
    if record.status in ("paid", "cancelled"):
        extra = set(update_data) - {"notes"}
        if extra:
            raise HTTPException(
                status_code=400,
                detail="A paid payroll record is locked — only notes can be edited",
            )

    if "status" in update_data and update_data["status"] is not None:
        new_status = update_data["status"]
        if new_status not in EDITABLE_STATUSES:
            raise HTTPException(
                status_code=400,
                detail="Use the pay or cancel endpoint to change a payroll's paid/cancelled status",
            )

    financial_keys = {
        "base_salary",
        "commission_amount",
        "bonus_amount",
        "deduction_amount",
        "advance_amount",
        "net_salary",
    }
    for key in financial_keys & set(update_data):
        value = update_data[key]
        if value is not None and Decimal(value) < 0:
            raise HTTPException(status_code=400, detail=f"{key} cannot be negative")

    # When components change, the net is derived from them rather than trusted
    # from the client. This is the same formula the calculate service uses, and
    # it stops a stale net from disagreeing with its own breakdown.
    if financial_keys & set(update_data):
        base = _money(update_data.get("base_salary", record.base_salary))
        commission = _money(update_data.get("commission_amount", record.commission_amount))
        bonus = _money(update_data.get("bonus_amount", record.bonus_amount))
        deduction = _money(update_data.get("deduction_amount", record.deduction_amount))
        advance = _money(update_data.get("advance_amount", record.advance_amount))
        derived_net = base + commission + bonus - deduction - advance
        if derived_net < 0:
            raise HTTPException(
                status_code=400,
                detail="Deductions and advances cannot exceed base, commissions and bonuses",
            )
        # A component change always recomputes the net. A net-only change is
        # accepted only when it still equals the components it claims to price.
        component_changed = bool((set(update_data) - {"net_salary"}) & financial_keys)
        if component_changed:
            update_data["net_salary"] = derived_net
        elif "net_salary" in update_data and _money(update_data["net_salary"]) != derived_net:
            raise HTTPException(
                status_code=400,
                detail="net_salary does not match the payroll components",
            )

    before = {
        "status": record.status,
        "base_salary": str(record.base_salary),
        "commission_amount": str(record.commission_amount),
        "bonus_amount": str(record.bonus_amount),
        "deduction_amount": str(record.deduction_amount),
        "advance_amount": str(record.advance_amount),
        "net_salary": str(record.net_salary),
        "notes": record.notes,
    }

    for key, value in update_data.items():
        setattr(record, key, value)

    # Atomic audit: the trail commits with the change, never after it.
    audit_log_atomic(
        db,
        request,
        current_user,
        action="update_payroll",
        entity_type="payroll_record",
        entity_id=payroll_id,
        description={
            "before": before,
            "after": {
                "status": record.status,
                "base_salary": str(record.base_salary),
                "commission_amount": str(record.commission_amount),
                "bonus_amount": str(record.bonus_amount),
                "deduction_amount": str(record.deduction_amount),
                "advance_amount": str(record.advance_amount),
                "net_salary": str(record.net_salary),
                "notes": record.notes,
            },
        },
    )
    db.commit()
    db.refresh(record)
    publish_payroll_event(
        "payroll_updated",
        year=record.period_year,
        month=record.period_month,
        record_id=record.id,
        actor_id=current_user.id,
    )
    return record


@router.post("/{payroll_id}/audit", response_model=PayrollRead)
def audit_payroll(
    payroll_id: int,
    payload: PayrollDecisionNote | None = None,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_payroll_decider),
):
    record = lock_one(db, PayrollRecord, payroll_id)
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")

    note = payload.manager_note.strip() if payload and payload.manager_note else None

    _ensure_period_open_or_400(db, record.period_year, record.period_month)

    # Maker-checker, like the discount and adjustment queues: whoever
    # created the payslip cannot also be the one who audits it. Records
    # created by the system (created_by_id null) are unaffected.
    if record.created_by_id is not None and record.created_by_id == current_user.id:
        raise HTTPException(
            status_code=403,
            detail="لا يمكنك تدقيق كشف رواتب أنشأته بنفسك",
        )

    if record.status == "paid":
        raise HTTPException(status_code=400, detail="Cannot audit paid payroll")
    if record.status == "cancelled":
        raise HTTPException(status_code=400, detail="Cannot audit a cancelled payroll")
    # Only a computed payslip can be audited. Auditing a draft sealed figures
    # that were never calculated (and `calculate` refuses to touch anything
    # that is no longer draft/cancelled), so the mistake was irreversible.
    if record.status != "calculated":
        raise HTTPException(
            status_code=409,
            detail="يمكن تدقيق كشف راتب محسوب فقط — أعد حسابه أولًا (calculated)",
        )

    previous_status = record.status
    record.status = "audited"
    audit_log_atomic(
        db,
        request,
        current_user,
        action="audit_payroll",
        entity_type="payroll_record",
        entity_id=payroll_id,
        description={"from": previous_status, "to": "audited", **({"note": note} if note else {})},
    )
    record_approval_event(
        db,
        kind="payroll",
        source_id=record.id,
        action="audit",
        from_status=previous_status,
        to_status="audited",
        actor_id=current_user.id,
        note=note,
    )
    db.commit()
    db.refresh(record)
    publish_payroll_event(
        "payroll_audited",
        year=record.period_year,
        month=record.period_month,
        record_id=record.id,
        actor_id=current_user.id,
    )
    return record


def _settle_covered_advances(db: Session, record: PayrollRecord) -> None:
    """Mark only the advances this payslip actually deducted.

    The old implementation marked every pending advance before the period end,
    even if a manually edited payslip only covered a fraction of them. With a
    partial edit, the rest silently disappeared from the pending list without
    ever reducing anyone's pay.

    The candidate window must be the exact set the payslip's `advance_amount`
    was snapshotted from: every still-pending advance dated before the period
    end (`calculate_expected_net_salary` has no lower bound, because an advance
    taken in an earlier month that no payslip settled yet is deducted from
    THIS payslip). The old window clipped candidates to inside the period, so
    a pre-period advance was deducted here yet stayed pending and was deducted
    AGAIN next month. Settling is FIFO up to the deducted amount, with
    partial settlement: when the oldest remaining advance exceeds what the
    payslip covered, only the covered part is recorded in `settled_amount`
    and the remainder stays pending for the next payslip.
    """
    remaining = _money(record.advance_amount)
    if remaining <= 0:
        return

    end_date = _period_end(record.period_year, record.period_month)
    # Lock the candidate advances first: two different payslips for the same
    # employee paying concurrently must not allocate against the same
    # advance and double-settle it (the record's own atomic pay-claim only
    # serializes payslips for the SAME record).
    candidate_ids = [
        row.id
        for row in db.query(SalaryAdvance.id)
        .filter(
            SalaryAdvance.employee_id == record.employee_id,
            SalaryAdvance.is_deducted == False,  # noqa: E712
            SalaryAdvance.advance_date < end_date,
        )
        .order_by(SalaryAdvance.advance_date.asc(), SalaryAdvance.id.asc())
        .all()
    ]
    advances = [
        a
        for a in lock_many(db, SalaryAdvance, candidate_ids)
        if not a.is_deducted and a.advance_date < end_date
    ]
    # lock_many returns rows in id order; restore the FIFO allocation order.
    advances.sort(key=lambda a: (a.advance_date, a.id))

    # FIFO with partial settlement: allocate the covered amount across the
    # oldest outstanding balances. An advance larger than what is left is
    # settled PARTIALLY (settled_amount grows, is_deducted stays False) so
    # its remainder carries to the next payslip — it is neither forgiven
    # nor deducted again. Only a fully covered advance closes.
    for advance in advances:
        if remaining <= 0:
            break
        outstanding = _money(advance.remaining_amount) if hasattr(advance, "remaining_amount") else _money(advance.amount)
        if outstanding <= 0:
            advance.is_deducted = True
            continue
        allocated = min(outstanding, remaining)
        advance.settled_amount = _money(advance.settled_amount or 0) + allocated
        advance.payroll_record_id = record.id
        remaining -= allocated
        if _money(advance.settled_amount) >= _money(advance.amount):
            advance.is_deducted = True
            advance.settled_at = utc_now_naive()


def _pay_record(
    db: Session,
    record: PayrollRecord,
    *,
    payment_method: Optional[str],
    user_id: int,
    amount: Optional[Decimal] = None,
) -> Expense | None:
    """Pay a payroll record: one expense + one cash movement out of the box.

    `amount` overrides the record's own net. A discharge sheet pays the net
    printed on its approved line, so the caller passes that figure and the
    cashbox moves exactly what the sheet says — the record's net can be stale
    (never calculated, or carried over from an earlier period). Without an
    override the record's net is the amount, as before.
    """
    if record.status == "paid":
        raise ValueError("Payroll already paid")
    if record.status == "cancelled":
        raise ValueError("A cancelled payroll record cannot be paid")
    # Compliance lock: a sealed period pays nothing more. ValueError maps to
    # 400 in the pay endpoints (and rolls the claim back with the batch).
    payroll_service.ensure_payroll_period_open(db, record.period_year, record.period_month)

    method = (payment_method or record.payment_method or "cash").strip().lower()
    if method not in PAYMENT_METHODS:
        raise ValueError(f"Unsupported payment method: {method}")

    payment_day = salon_now().date()
    ensure_month_open(db, payment_day, "صرف الرواتب")

    # Atomic claim: flip the row to paid with a conditional UPDATE so two
    # concurrent pay requests (single-pay racing bulk-pay, or a double
    # click) cannot both pass the status check above. On SQLite there is
    # no SELECT ... FOR UPDATE, but a single UPDATE ... WHERE status is
    # still atomic — the loser matches 0 rows. The claim lives in the same
    # transaction as the expense/cash writes below, so a later rollback
    # (e.g. cashbox overdraft) undoes it with everything else.
    if record.id is not None:
        claimed = (
            db.query(PayrollRecord)
            .filter(
                PayrollRecord.id == record.id,
                PayrollRecord.status.notin_(("paid", "cancelled")),
            )
            .update({"status": "paid"}, synchronize_session=False)
        )
        if claimed != 1:
            raise ValueError("Payroll already paid")
        db.expire(record, ["status"])

    # The amount that actually leaves the cashbox.
    paid_amount = _money(record.net_salary if amount is None else amount)

    record.status = "paid"
    # UTC, like every other stored timestamp.
    record.payment_date = utc_now_naive()
    record.payment_method = method
    # The record must describe the payment that actually happened.
    record.net_salary = paid_amount

    # Phase 1: a zero-net record (advances already covered the gross)
    # pays nothing — previously it still booked a 0.00 expense, which
    # the ck_expenses_amount_positive CHECK now rightly refuses. No
    # money moved, so no expense row and no cash movement.
    new_expense = None
    if paid_amount > 0:
        new_expense = Expense(
            title=f"راتب {record.employee_name_snapshot} - {record.period_month}/{record.period_year}",
            description=f"تم إنشاء هذا المصروف تلقائياً من نظام الرواتب. {record.notes or ''}",
            amount=paid_amount,
            category="رواتب",
            payment_method=method,
            expense_date=utc_now_naive(),
            business_date=payment_day,
            status="approved",
            reference_type="payroll",
            reference_id=record.id,
            created_by_user_id=user_id,
        )
        db.add(new_expense)
        db.flush()

        from app.crud.core_business import create_cash_transaction

        create_cash_transaction(
            db,
            direction="out",
            amount=paid_amount,
            transaction_type="payroll_payment",
            payment_method=method,
            notes=f"صرف راتب: {record.employee_name_snapshot} {record.period_month}/{record.period_year}",
            user_id=user_id,
            reference_type="payroll",
            reference_id=record.id,
            reference_no=f"PAY-{record.id}",
            employee_id=record.employee_id,
            commit=False,
        )

    record.expense_id = new_expense.id if new_expense is not None else None
    _settle_covered_advances(db, record)
    db.add(record)
    return new_expense


@router.post("/{payroll_id}/pay", response_model=PayrollRead)
def pay_payroll(
    payroll_id: int,
    payment_data: Optional[dict] = None,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("owner", "admin")),
):
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    dialect_name = getattr(dialect, "name", "")
    data = payment_data or {}
    key = pidemp.normalize_key(
        data.get("idempotency_key")
        or data.get("idempotencyKey")
        or (request.headers.get("Idempotency-Key") if request else None)
    )

    def _intent(rec: PayrollRecord) -> dict:
        return {
            "payroll_id": payroll_id,
            "payment_method": str(data.get("payment_method") or rec.payment_method or "cash").strip().lower(),
            "amount": str(_money(rec.net_salary)),
        }

    fp = None
    if key:
        # Replay check precedes every state guard so a retry still returns the
        # original result if the period was sealed after the first payment.
        probe = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
        if probe is not None:
            fp = pidemp.fingerprint("pay_payroll", _intent(probe))
            replay = pidemp.find_replay(db, user_id=current_user.id, key=key, action="pay_payroll", fp=fp)
            if replay is not None:
                return replay

    try:
        query = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id)
        if dialect_name and dialect_name != "sqlite":
            query = query.with_for_update()
        record = query.first()
        if not record:
            raise HTTPException(status_code=404, detail="Payroll record not found")
        now = salon_now()
        if (record.period_year, record.period_month) > (now.year, now.month):
            raise HTTPException(status_code=400, detail="لا يمكن صرف راتب لشهر مستقبلي")

        if key and fp is None:
            fp = pidemp.fingerprint("pay_payroll", _intent(record))
            replay = pidemp.find_replay(db, user_id=current_user.id, key=key, action="pay_payroll", fp=fp)
            if replay is not None:
                return replay

        _pay_record(
            db,
            record,
            payment_method=data.get("payment_method"),
            user_id=current_user.id,
        )
        response = jsonable_encoder(PayrollRead.model_validate(record), by_alias=True)
        audit_log_atomic(
            db,
            request,
            current_user,
            action="pay_payroll",
            entity_type="payroll_record",
            entity_id=payroll_id,
            description={
                "amount": str(record.net_salary),
                "payment_method": record.payment_method,
                "expense_id": record.expense_id,
                **pidemp.audit_fields(key=key, fp=fp, response=response),
            },
        )
        db.commit()
        db.refresh(record)
    except ValueError as exc:
        # Overdraft / "already paid" — a lost same-key race replays the winner.
        replay = pidemp.try_replay_after_failure(
            db, user_id=current_user.id, key=key, action="pay_payroll", fp=fp
        )
        if replay is not None:
            return replay
        raise HTTPException(status_code=400, detail=str(exc))
    except HTTPException:
        db.rollback()
        raise
    except Exception:  # noqa: BLE001 - converted to a controlled 500
        db.rollback()
        logger.exception("Payroll payment failed for record %s", payroll_id)
        raise HTTPException(status_code=500, detail="حدث خطأ أثناء صرف الراتب، حاول مجددًا")

    publish_payroll_event(
        "payroll_paid",
        year=record.period_year,
        month=record.period_month,
        record_id=record.id,
        actor_id=current_user.id,
    )
    return response


@router.post("/{payroll_id}/send-whatsapp")
def send_payslip_whatsapp(
    payroll_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    """Send the payslip PDF to the employee's WhatsApp (Meta Cloud API)."""
    import tempfile
    from pathlib import Path

    record = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")
    if record.status != "paid":
        raise HTTPException(status_code=400, detail="لا يمكن إرسال كشف راتب غير مصروف")

    employee = (
        db.query(Employee).filter(Employee.id == record.employee_id).first()
    )
    phone = (employee.phone_primary if employee else None) or ""
    if not str(phone).strip():
        raise HTTPException(status_code=400, detail="لا يوجد رقم جوال مسجل لهذا الموظف")

    from app.api.v1.endpoints.exports import _build_payslip_pdf
    from app.services.meta_whatsapp_service import upload_and_send_pdf

    buffer = _build_payslip_pdf(record)
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            delete=False, suffix=".pdf", prefix=f"payslip_{record.id}_"
        ) as tmp:
            tmp.write(buffer.getvalue())
            tmp_path = tmp.name
        filename = Path(tmp_path).name
        caption = (
            f"كشف راتب {record.employee_name_snapshot} "
            f"— {record.period_month}/{record.period_year}"
        )
        upload_and_send_pdf(
            db,
            to_phone=phone,
            pdf_path=tmp_path,
            filename=filename,
            caption=caption,
            created_by_user_id=current_user.id,
        )
    except RuntimeError:
        db.rollback()
        logger.exception("WhatsApp payslip send failed for record %s", payroll_id)
        raise HTTPException(status_code=502, detail="تعذّر إرسال كشف الراتب عبر واتساب")
    finally:
        if tmp_path:
            Path(tmp_path).unlink(missing_ok=True)

    db.commit()
    audit_log(
        db,
        request,
        current_user,
        action="send_payslip_whatsapp",
        entity_type="payroll_record",
        entity_id=payroll_id,
        description={"phone_last4": str(phone)[-4:]},
    )
    return {"message": "تم إرسال كشف الراتب عبر واتساب", "payroll_id": payroll_id}


@router.post("/pay-bulk", response_model=PayrollBulkPayResult)
def pay_payroll_bulk(
    payload: PayrollBulkPayRequest,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("owner", "admin")),
):
    """Pay many records atomically.

    The old UI looped single-pay requests: a failure on the fourth row left the
    first three paid and the rest pending, with no way to tell from the toast.
    Here every record is validated first, then the whole batch is committed
    together. Overdraft rolls the batch back.
    """
    ids = list(dict.fromkeys(payload.ids))
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    dialect_name = getattr(dialect, "name", "")
    key = pidemp.normalize_key(
        payload.idempotency_key or (request.headers.get("Idempotency-Key") if request else None)
    )
    fp = None
    if key:
        probe_rows = db.query(PayrollRecord).filter(PayrollRecord.id.in_(ids)).all()
        probe_total = sum((_money(r.net_salary) for r in probe_rows), Decimal("0.00"))
        fp = pidemp.fingerprint("pay_payroll_bulk", {
            "ids": ids,
            "payment_method": str(payload.payment_method or "cash").strip().lower(),
            "total": str(probe_total),
        })
        replay = pidemp.find_replay(db, user_id=current_user.id, key=key, action="pay_payroll_bulk", fp=fp)
        if replay is not None:
            return replay

    try:
        query = db.query(PayrollRecord).filter(PayrollRecord.id.in_(ids))
        if dialect_name and dialect_name != "sqlite":
            # Stable order reduces deadlock risk when multiple batches overlap.
            query = query.with_for_update().order_by(PayrollRecord.id.asc())
        records = query.all()
        by_id = {record.id: record for record in records}

        missing = [record_id for record_id in ids if record_id not in by_id]
        if missing:
            raise HTTPException(status_code=404, detail=f"Payroll records not found: {missing}")

        now = salon_now()
        blocked_month = [
            record_id
            for record_id in ids
            if (by_id[record_id].period_year, by_id[record_id].period_month) > (now.year, now.month)
        ]
        if blocked_month:
            raise HTTPException(status_code=400, detail="لا يمكن صرف راتب لشهر مستقبلي")

        blocked = [
            record_id
            for record_id in ids
            if by_id[record_id].status in ("paid", "cancelled")
        ]
        if blocked:
            raise HTTPException(
                status_code=400,
                detail=f"These payroll records are already paid or cancelled: {blocked}",
            )

        total = sum((_money(by_id[record_id].net_salary) for record_id in ids), Decimal("0.00"))

        for record_id in ids:
            _pay_record(
                db,
                by_id[record_id],
                payment_method=payload.payment_method,
                user_id=current_user.id,
            )
        response = jsonable_encoder(
            PayrollBulkPayResult(paid_count=len(ids), total_amount=total, ids=ids),
            by_alias=True,
        )
        audit_log_atomic(
            db,
            request,
            current_user,
            action="pay_payroll_bulk",
            entity_type="payroll_record",
            entity_id=None,
            description={
                "ids": ids,
                "count": len(ids),
                "total": str(total),
                "payment_method": payload.payment_method or "cash",
                **pidemp.audit_fields(key=key, fp=fp, response=response),
            },
        )
        db.commit()
    except ValueError as exc:
        replay = pidemp.try_replay_after_failure(
            db, user_id=current_user.id, key=key, action="pay_payroll_bulk", fp=fp
        )
        if replay is not None:
            return replay
        raise HTTPException(status_code=400, detail=str(exc))
    except HTTPException:
        db.rollback()
        raise
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.exception("Bulk payroll payment failed for ids %s", ids)
        raise HTTPException(status_code=500, detail="حدث خطأ أثناء صرف الرواتب، حاول مجددًا")

    publish_payroll_event(
        "payroll_bulk_paid", actor_id=current_user.id, count=len(ids), total_amount=str(total), ids=ids
    )
    return response


@router.post("/{payroll_id}/cancel", response_model=PayrollRead)
def cancel_payroll(
    payroll_id: int,
    payload: PayrollDecisionNote | None = None,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_payroll_decider),
):
    record = lock_one(db, PayrollRecord, payroll_id)
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")

    note = payload.manager_note.strip() if payload and payload.manager_note else None

    _ensure_period_open_or_400(db, record.period_year, record.period_month)

    if record.status == "paid":
        raise HTTPException(
            status_code=400,
            detail="Cannot cancel a paid payroll — its expense and cash movement already exist",
        )
    if record.status == "cancelled":
        raise HTTPException(status_code=400, detail="Payroll record is already cancelled")

    previous_status = record.status
    record.status = "cancelled"
    audit_log_atomic(
        db,
        request,
        current_user,
        action="cancel_payroll",
        entity_type="payroll_record",
        entity_id=payroll_id,
        description={"amount": str(record.net_salary), "employee_id": record.employee_id, **({"note": note} if note else {})},
    )
    record_approval_event(
        db,
        kind="payroll",
        source_id=record.id,
        action="cancel",
        from_status=previous_status,
        to_status="cancelled",
        actor_id=current_user.id,
        note=note,
    )
    db.commit()
    db.refresh(record)
    publish_payroll_event(
        "payroll_cancelled",
        year=record.period_year,
        month=record.period_month,
        record_id=record.id,
        actor_id=current_user.id,
    )
    return record


@router.delete("/{payroll_id}")
def delete_payroll(
    payroll_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    record = lock_one(db, PayrollRecord, payroll_id)
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")

    if record.status == "paid":
        raise HTTPException(status_code=400, detail="لا يمكن رفض راتب مدفوع")

    _ensure_period_open_or_400(db, record.period_year, record.period_month)

    snapshot = {
        "employee_id": getattr(record, "employee_id", None),
        "period": f"{record.period_year}-{record.period_month:02d}",
        "base_salary": float(getattr(record, "base_salary", 0) or 0),
        "status": record.status,
    }
    record.status = "cancelled"
    db.add(record)
    audit_log_atomic(
        db,
        request,
        current_user,
        action="cancel_payroll",
        entity_type="payroll_record",
        entity_id=payroll_id,
        description={"deleted": snapshot, "new_status": "cancelled"},
    )
    db.commit()
    publish_payroll_event(
        "payroll_cancelled",
        year=record.period_year,
        month=record.period_month,
        record_id=record.id,
        actor_id=current_user.id,
    )
    return {"message": "Payroll record deleted successfully"}
