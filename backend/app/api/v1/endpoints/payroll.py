from datetime import datetime, timezone
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import require_any_staff, require_owner_or_manager, require_owner_or_admin, require_roles
from app.core.audit import audit_log
from app.core.clock import salon_now, utc_now_naive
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
    PayrollPaymentMethodSlice,
    PayrollRead,
    PayrollStatusSlice,
    PayrollSummary,
    PayrollTopEarner,
    PayrollUpdate,
)
from app.services import payroll_service

router = APIRouter(prefix="/payroll", tags=["Payroll"])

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


@router.get("", response_model=List[PayrollRead])
def list_payrolls(
    response: Response = None,
    db: Session = Depends(get_db),
    month: Optional[int] = None,
    year: Optional[int] = None,
    employee_id: Optional[int] = None,
    q: Optional[str] = Query(None, description="Search employee name snapshot"),
    status_filter: Optional[str] = Query(None, alias="status"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    page: Optional[int] = Query(None, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=500),
    size: Optional[int] = Query(None, ge=1, le=500, description="Alias for page_size"),
    sort: Optional[str] = Query(None, description="Sort field. '-' prefix for DESC"),
    current_user: User = Depends(require_owner_or_manager),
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
    if status_filter:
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
    current_user: User = Depends(require_owner_or_manager),
):
    query = _apply_sort(db.query(PayrollRecord), sort)
    return _apply_pagination(
        query,
        response,
        skip=skip,
        limit=limit,
        page=page,
        page_size=page_size,
        size=size,
    )


@router.get("/expected-net")
def get_expected_net(
    employee_id: Optional[int] = None,
    month: Optional[int] = None,
    year: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    # If not owner/manager, can only see their own
    target_id = employee_id
    if current_user.role not in ["owner", "manager", "admin"]:
        emp = db.query(Employee).filter(Employee.user_id == current_user.id).first()
        if not emp:
            raise HTTPException(status_code=404, detail="Employee record not found for this user")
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
    current_user: User = Depends(require_owner_or_manager),
):
    results = []

    # Full-day absence penalties are generated as part of payroll calculation —
    # this is the "automatic" half of the absence system. Idempotent.
    from app.services.absence_service import ensure_absence_penalties

    ensure_absence_penalties(db, year=req.year, month=req.month, created_by_user_id=current_user.id)

    employees = db.query(Employee).filter(Employee.is_active == True).all()  # noqa: E712

    for emp in employees:
        existing = (
            db.query(PayrollRecord)
            .filter(
                PayrollRecord.employee_id == emp.id,
                PayrollRecord.period_month == req.month,
                PayrollRecord.period_year == req.year,
            )
            .first()
        )

        # Paid/audited records are a closed book: recalculating them would
        # rewrite a figure that has already left the cashbox.
        if existing and existing.status not in ("cancelled", "draft"):
            results.append(existing)
            continue

        calc = payroll_service.calculate_expected_net_salary(db, emp.id, req.month, req.year)

        commission_amount = calc["commission_amount"]
        advance_amount = calc["advance_amount"]
        bonus = calc["attendance_bonus"] + calc["discipline_bonus"]
        deductions = calc["fixed_deductions"] + calc["auto_deduction"]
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

    return results


@router.get("/summary", response_model=PayrollSummary)
def get_payroll_summary(
    month: int = Query(...),
    year: int = Query(...),
    employee_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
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
    month: int = Query(...),
    year: int = Query(...),
    employee_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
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
        buckets[bucket]["amount"] += _money(advance.amount)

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
        "pending_advances": sum((_money(a.amount) for a in pending_advances), Decimal("0.00")),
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
    start_month: Optional[int] = None,
    start_year: Optional[int] = None,
    end_month: Optional[int] = None,
    end_year: Optional[int] = None,
    employee_id: Optional[int] = None,
    status: Optional[str] = None,
    q: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    current_user: User = Depends(require_owner_or_manager),
):
    query = db.query(PayrollRecord)

    if start_year:
        query = query.filter(PayrollRecord.period_year >= start_year)
    if end_year:
        query = query.filter(PayrollRecord.period_year <= end_year)

    if employee_id:
        query = query.filter(PayrollRecord.employee_id == employee_id)
    if status:
        query = query.filter(PayrollRecord.status == status)
    if q:
        query = query.filter(PayrollRecord.employee_name_snapshot.ilike(f"%{q}%"))

    total = query.count()
    items = (
        query.order_by(PayrollRecord.period_year.desc(), PayrollRecord.period_month.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )

    return {"items": items, "total": total, "skip": skip, "limit": limit}


@router.post("", response_model=PayrollRead, status_code=status.HTTP_201_CREATED)
def create_payroll(
    payload: PayrollCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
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

    new_record = PayrollRecord(**payload_data, created_by_id=current_user.id)
    db.add(new_record)
    db.commit()
    db.refresh(new_record)
    return new_record


@router.get("/{payroll_id}", response_model=PayrollRead)
def get_payroll(
    payroll_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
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
    current_user: User = Depends(require_owner_or_manager),
):
    record = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")

    update_data = payload.model_dump(exclude_unset=True)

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

    db.commit()
    db.refresh(record)

    audit_log(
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
    return record


@router.post("/{payroll_id}/audit", response_model=PayrollRead)
def audit_payroll(
    payroll_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    record = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")

    if record.status == "paid":
        raise HTTPException(status_code=400, detail="Cannot audit paid payroll")
    if record.status == "cancelled":
        raise HTTPException(status_code=400, detail="Cannot audit a cancelled payroll")

    previous_status = record.status
    record.status = "audited"
    db.commit()
    db.refresh(record)
    audit_log(
        db,
        request,
        current_user,
        action="audit_payroll",
        entity_type="payroll_record",
        entity_id=payroll_id,
        description={"from": previous_status, "to": "audited"},
    )
    return record


def _settle_covered_advances(db: Session, record: PayrollRecord) -> None:
    """Mark only the advances this payslip actually deducted.

    The old implementation marked every pending advance before the period end,
    even if a manually edited payslip only covered a fraction of them. With a
    partial edit, the rest silently disappeared from the pending list without
    ever reducing anyone's pay.

    The candidate window is the period the payslip covers — the exact window
    `payroll_service.calculate_expected_net_salary` snapshotted the advances
    from. Settling a wider set would forgive advances this payslip never
    deducted, and settling a narrower one would leave a deducted advance
    pending and deduct it again next month.
    """
    remaining = _money(record.advance_amount)
    if remaining <= 0:
        return

    start_date = _period_start(record.period_year, record.period_month)
    end_date = _period_end(record.period_year, record.period_month)
    advances = (
        db.query(SalaryAdvance)
        .filter(
            SalaryAdvance.employee_id == record.employee_id,
            SalaryAdvance.is_deducted == False,  # noqa: E712
            SalaryAdvance.advance_date >= start_date,
            SalaryAdvance.advance_date < end_date,
        )
        .order_by(SalaryAdvance.advance_date.asc(), SalaryAdvance.id.asc())
        .all()
    )

    settled = Decimal("0.00")
    for advance in advances:
        amount = _money(advance.amount)
        if settled + amount > remaining:
            break
        advance.is_deducted = True
        advance.payroll_record_id = record.id
        settled += amount


def _pay_record(
    db: Session,
    record: PayrollRecord,
    *,
    payment_method: Optional[str],
    user_id: int,
    amount: Optional[Decimal] = None,
) -> Expense:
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

    method = (payment_method or record.payment_method or "cash").strip().lower()
    if method not in PAYMENT_METHODS:
        raise ValueError(f"Unsupported payment method: {method}")

    # The amount that actually leaves the cashbox.
    paid_amount = _money(record.net_salary if amount is None else amount)

    record.status = "paid"
    # UTC, like every other stored timestamp.
    record.payment_date = utc_now_naive()
    record.payment_method = method
    # The record must describe the payment that actually happened.
    record.net_salary = paid_amount

    new_expense = Expense(
        title=f"راتب {record.employee_name_snapshot} - {record.period_month}/{record.period_year}",
        description=f"تم إنشاء هذا المصروف تلقائياً من نظام الرواتب. {record.notes or ''}",
        amount=paid_amount,
        category="رواتب",
        payment_method=method,
        expense_date=utc_now_naive(),
        status="approved",
        reference_type="payroll",
        reference_id=record.id,
        created_by_user_id=user_id,
    )
    db.add(new_expense)
    db.flush()

    from app.crud.core_business import create_cash_transaction

    if new_expense.amount and float(new_expense.amount) > 0:
        create_cash_transaction(
            db,
            direction="out",
            amount=float(new_expense.amount),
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

    record.expense_id = new_expense.id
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

        _pay_record(
            db,
            record,
            payment_method=(payment_data or {}).get("payment_method"),
            user_id=current_user.id,
        )
        db.commit()
        db.refresh(record)
    except ValueError as exc:
        # Overdraft / invalid movement ? message for the user, not a 500.
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:  # noqa: BLE001 - converted to a controlled 500
        db.rollback()
        raise HTTPException(status_code=500, detail=str(exc))

    audit_log(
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
        },
    )
    return record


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
        db.commit()
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        raise HTTPException(status_code=500, detail=str(exc))

    audit_log(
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
        },
    )
    return {"paid_count": len(ids), "total_amount": total, "ids": ids}


@router.post("/{payroll_id}/cancel", response_model=PayrollRead)
def cancel_payroll(
    payroll_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    record = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")

    if record.status == "paid":
        raise HTTPException(
            status_code=400,
            detail="Cannot cancel a paid payroll — its expense and cash movement already exist",
        )
    if record.status == "cancelled":
        raise HTTPException(status_code=400, detail="Payroll record is already cancelled")

    record.status = "cancelled"
    db.commit()
    db.refresh(record)
    audit_log(
        db,
        request,
        current_user,
        action="cancel_payroll",
        entity_type="payroll_record",
        entity_id=payroll_id,
        description={"amount": str(record.net_salary), "employee_id": record.employee_id},
    )
    return record


@router.delete("/{payroll_id}")
def delete_payroll(
    payroll_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    record = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payroll record not found")

    if record.status == "paid":
        raise HTTPException(status_code=400, detail="لا يمكن رفض راتب مدفوع")

    snapshot = {
        "employee_id": getattr(record, "employee_id", None),
        "period": f"{record.period_year}-{record.period_month:02d}",
        "base_salary": float(getattr(record, "base_salary", 0) or 0),
        "status": record.status,
    }
    record.status = "cancelled"
    db.add(record)
    db.commit()
    audit_log(
        db,
        request,
        current_user,
        action="cancel_payroll",
        entity_type="payroll_record",
        entity_id=payroll_id,
        description={"deleted": snapshot, "new_status": "cancelled"},
    )
    return {"message": "Payroll record deleted successfully"}
