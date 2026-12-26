from datetime import date, datetime, timedelta
from decimal import Decimal

from fastapi import APIRouter, Query, Depends, HTTPException, Request, Response
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_db, require_roles
from app.core.clock import salon_day_bounds_utc, salon_now, utc_now_naive, utc_to_salon_naive
from app.models.business_settings import BusinessSettings
from app.models.cash_settlement_audit import CashSettlementAudit
from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.month_closure import MonthClosure
from app.services.expense_governance import OPEN_EDIT_STATUSES, SELF_APPROVAL_LIMIT
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.invoice_payment import InvoicePayment
from app.models.loyalty_ledger import LoyaltyLedgerEntry
from app.models.payroll_record import PayrollRecord
from app.models.pos_shift import PosShift
from app.models.service import Service
from app.models.service_session import ServiceSession
from app.models.user import User
from app.schemas.report import (
    EmployeePerformanceItem,
    EmployeePerformanceResponse,
    EmployeePerformanceSummary,
    CustomerCohortsRead,
    OperationalLedgerRead,
    OperationalReportRead,
    PaymentMethodBreakdownRead,
    ReportOverviewRead,
    TopBarberRead,
    TopServiceRead,
)
from app.services import report_cache
from app.services.financial_summary import (
    as_day,
    build_financial_summary,
    build_monthly_forecast,
    expense_business_day,
    expense_budget_status,
    expense_scope,
    invoice_scope,
    money_bounds,
    window_days,
)
from app.utils.expense_labels import expense_label_ar

router = APIRouter(prefix="/reports", tags=["Reports"])


def _respond_cached(request: Request, response: Response, payload):
    """Attach an ETag and honour If‑None‑Match, then return the payload.

    Report pages poll on a timer; an unchanged payload answers 304 instead
    of re-sending (and re-serialising) the whole body every minute.
    """
    etag = report_cache.etag_for(payload)
    response.headers["ETag"] = etag
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag})
    return payload


def _parse_day(value: str | None) -> date | None:
    """Optional YYYY-MM-DD query value with one loud 400 for bad input.

    The same date arrives as a string on several report routes; a single
    parser keeps their error message (and their accepted format) identical.
    """
    if value is None:
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="صيغة التاريخ غير صحيحة. استخدم YYYY-MM-DD")


def _settings_version(db: Session) -> int:
    """Settings revision for cache keys.

    Report payloads embed settings values (monthly target, currency), so a
    settings save must not hide behind a warm cache entry. The version bump
    already happens on every settings write; a missing row keys as 0, so
    creating the row invalidates too.
    """
    row = db.query(BusinessSettings.version).first()
    return int(row[0]) if row else 0


@router.get("/financial-summary")
def financial_summary(
    request: Request,
    response: Response,
    from_date: str | None = Query(None, description="بداية النطاق YYYY-MM-DD (يوم المحل)"),
    to_date: str | None = Query(None, description="نهاية النطاق YYYY-MM-DD (يوم المحل)"),
    compare: str = Query("prev", description="أساس المقارنة: prev (الفترة السابقة) | lastYear (نفس الفترة العام الماضي) | none | true/false (توافق قديم)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """أرقام صفحة التقارير المالية من مصدر واحد.

    الإجماليات والمنحنى اليومي وتوزيع وسائل الدفع وبند مصروف، وكلها فوق نفس
    النطاق: لا مسودات، لا فواتير ملغاة، ومصروفات «معتمدة» فقط. الصفحة والـ PDF
    والواتساب يقرأون من هنا فيتّفقوا على نفس الرقم.
    """
    cache_key = report_cache.make_key(
        "financial-summary", from_date or "", to_date or "", compare, _settings_version(db)
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        return _respond_cached(request, response, cached)
    try:
        summary = build_financial_summary(
            db,
            from_day=from_date,
            to_day=to_date,
            compare=compare,
        )
    except ValueError as exc:
        # Invalid date or over-cap range: a loud 400, never a silently
        # widened window describing a different period than asked.
        raise HTTPException(status_code=400, detail=str(exc))
    # Business labels are a presentation concern: the service returns the raw
    # keys, the endpoint speaks Arabic.
    for row in summary["categories"]:
        row["label_ar"] = expense_label_ar(row["name"])
    report_cache.set(cache_key, summary, ttl_seconds=60)
    return _respond_cached(request, response, summary)


@router.get("/financial-forecast")
def financial_forecast(
    request: Request,
    response: Response,
    months: int = Query(6, ge=3, le=12, description="عدد الأشهر (3–12)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """Monthly actuals + transparent 30-day projection from one scope.

    One cacheable call replaces the page's six parallel summary requests.
    The current month is partial (month-to-date) — the page labels it so.
    """
    cache_key = report_cache.make_key(
        "financial-forecast", months, _settings_version(db)
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        return _respond_cached(request, response, cached)
    forecast = build_monthly_forecast(db, months=months)
    report_cache.set(cache_key, forecast, ttl_seconds=60)
    return _respond_cached(request, response, forecast)


@router.get("/financial-drilldown")
def financial_drilldown(
    kind: str = Query(..., description="day | payment | category"),
    from_date: str | None = Query(None, description="بداية الفترة (payment/category)"),
    to_date: str | None = Query(None, description="نهاية الفترة (payment/category)"),
    day: str | None = Query(None, description="اليوم (kind=day)"),
    range_end: str | None = Query(None, description="نهاية النطاق المجمع (kind=day)"),
    method: str | None = Query(None, description="وسيلة الدفع (kind=payment)"),
    category: str | None = Query(None, description="تصنيف المصروف الخام (kind=category)"),
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """Rows behind the financial page's drill-down panel, filtered server-side.

    Same scopes as the headline summary (``invoice_scope`` /
    ``expense_scope``), so panel rows always reconcile with the totals
    they were opened from — the old client-side fetch included drafts
    (``status=open`` only excluded voids) and keyed expenses by
    ``expense_date`` instead of the business date the totals use.

    - ``day``: invoices + approved expenses of one salon day (or an
      aggregated range), by ``business_date`` for expenses.
    - ``payment``: invoices of the period touched by one instrument —
      per-instrument payment rows first (split sales count under each
      leg, matching ``payment_breakdown``), invoice-level method as the
      fallback for rows predating payment records.
    - ``category``: approved expense movements of one raw category.

    Responses carry ``total`` beside each page so the panel can show
    true counts while fetching a bounded page; CSV exports page through
    with ``skip``/``limit``.
    """
    if kind not in ("day", "payment", "category"):
        raise HTTPException(status_code=422, detail="kind يجب أن يكون day أو payment أو category")

    def _invoice_item(invoice: Invoice, customer: Customer | None) -> dict:
        name = (invoice.customer_name_snapshot or "").strip()
        if not name and customer is not None:
            name = f"{customer.first_name or ''} {customer.last_name or ''}".strip()
        return {
            "id": invoice.id,
            "invoice_no": invoice.invoice_no,
            "client_name": name,
            "client_name_ar": name,
            "payment_method": invoice.payment_method,
            "total_amount": float(invoice.total_amount or 0),
            "created_at": invoice.created_at.isoformat() if invoice.created_at else None,
        }

    def _expense_item(expense: Expense) -> dict:
        day_value = expense.business_date or (
            expense.expense_date.date().isoformat() if expense.expense_date else None
        )
        return {
            "id": expense.id,
            "title": expense.title,
            "description": expense.description if hasattr(expense, "description") else None,
            "category": expense.category,
            "amount": float(expense.amount or 0),
            "expense_date": day_value,
            "business_date": expense.business_date.isoformat() if expense.business_date else None,
            "created_at": expense.created_at.isoformat() if expense.created_at else None,
        }

    def _row_values(row):
        # Joined queries yield Row objects iterating (invoice, customer);
        # single-entity queries yield the entity itself.
        try:
            return tuple(row)
        except TypeError:
            return (row,)

    def _page(query, serializer):
        total = query.count()
        rows = query.offset(skip).limit(limit).all()
        return {
            "items": [serializer(*_row_values(row)) for row in rows],
            "total": total,
            "skip": skip,
            "limit": limit,
        }

    invoice_base = (
        db.query(Invoice, Customer)
        .outerjoin(Customer, Customer.customer_id == Invoice.customer_id)
    )
    expense_base = db.query(Expense)

    if kind == "day":
        day_start = as_day(day)
        if day_start is None:
            raise HTTPException(status_code=422, detail="يلزم تمرير day بصيغة YYYY-MM-DD")
        day_end = as_day(range_end) or day_start
        if day_end < day_start:
            day_start, day_end = day_end, day_start
        start_utc, end_utc = money_bounds(day_start, day_end)
        inv_query = invoice_scope(invoice_base, start_utc, end_utc).order_by(Invoice.created_at.asc())
        exp_query = expense_scope(expense_base, day_start, day_end).order_by(
            expense_business_day().asc(), Expense.id.asc()
        )
        return {
            "kind": kind,
            "invoices": _page(inv_query, _invoice_item),
            "expenses": _page(exp_query, _expense_item),
        }

    try:
        start, end = window_days(from_date, to_date)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    start_utc, end_utc = money_bounds(start, end)

    if kind == "payment":
        if not method:
            raise HTTPException(status_code=422, detail="يلزم تمرير method")
        canonical = method.strip().lower()
        if canonical == "bank_card":
            canonical = "card"
        method_aliases = (canonical, "bank_card") if canonical == "card" else (canonical,)

        with_rows_ids = (
            invoice_scope(
                db.query(Invoice.id)
                .join(InvoicePayment, InvoicePayment.invoice_id == Invoice.id)
                .filter(func.lower(InvoicePayment.payment_method).in_(method_aliases)),
                start_utc,
                end_utc,
            )
            .distinct()
            .all()
        )
        no_rows = db.query(InvoicePayment.invoice_id).distinct()
        fallback_ids = (
            invoice_scope(
                db.query(Invoice.id).filter(
                    ~Invoice.id.in_(no_rows),
                    func.lower(Invoice.payment_method).in_(method_aliases),
                ),
                start_utc,
                end_utc,
            )
            .all()
        )
        ids = sorted({row[0] for row in with_rows_ids} | {row[0] for row in fallback_ids})
        total = len(ids)
        page_ids = ids[skip : skip + limit]
        rows = (
            invoice_base.filter(Invoice.id.in_(page_ids)).order_by(Invoice.created_at.asc()).all()
            if page_ids
            else []
        )
        by_id = {row[0].id: row for row in rows}
        return {
            "kind": kind,
            "invoices": {
                "items": [_invoice_item(*by_id[i]) for i in page_ids if i in by_id],
                "total": total,
                "skip": skip,
                "limit": limit,
            },
        }

    # kind == "category"
    if not category:
        raise HTTPException(status_code=422, detail="يلزم تمرير category")
    exp_query = (
        expense_scope(expense_base, start, end)
        .filter(Expense.category == category)
        .order_by(expense_business_day().desc(), Expense.id.desc())
    )
    return {"kind": kind, "expenses": _page(exp_query, _expense_item)}


@router.get("/needs-attention")
def needs_attention(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """Phase 3 "needs action" board: one aggregate over everything that
    is waiting on a human decision or a missing step, each item with a
    count, money total where it applies, age of the oldest item, and a
    deep link to the screen that resolves it. Items with nothing
    pending are omitted, so an empty list means a clean desk."""
    today = salon_now().date()
    items: list[dict] = []

    def _days_since(moment) -> int | None:
        if moment is None:
            return None
        return max(0, (today - utc_to_salon_naive(moment).date()).days)

    def _add(key, count, href, total=None, oldest_days=None, severity="warning", meta=None):
        if count and int(count) > 0:
            items.append(
                {
                    "key": key,
                    "count": int(count),
                    "total": float(total) if total is not None else None,
                    "oldest_days": oldest_days,
                    "href": href,
                    "severity": severity,
                    **(meta or {}),
                }
            )

    # Pending expenses (money waiting for an approver).
    count, total, oldest = (
        db.query(
            func.count(Expense.id),
            func.coalesce(func.sum(Expense.amount), 0),
            func.min(Expense.created_at),
        )
        .filter(Expense.status == "pending_audit")
        .one()
    )
    _add("pending_expenses", count, "/expenses?status=pending_audit", total, _days_since(oldest))

    # ...of those, the ones at/above the Maker-Checker limit.
    count, total, oldest = (
        db.query(
            func.count(Expense.id),
            func.coalesce(func.sum(Expense.amount), 0),
            func.min(Expense.created_at),
        )
        .filter(Expense.status == "pending_audit", Expense.amount >= SELF_APPROVAL_LIMIT)
        .one()
    )
    _add("large_pending_expenses", count, "/expenses?status=pending_audit", total, _days_since(oldest), severity="danger")

    # Categories whose approved spend already passed this month's budget.
    # Same helper as the budgets panel and the owner alerts, so the three
    # surfaces state one number. Only a real overrun (>= 100%) lands here;
    # the 80% warning stays on the analytics panel.
    over_budgets = [
        row
        for row in expense_budget_status(db, today.replace(day=1))
        if row["status"] == "over"
    ]
    if over_budgets:
        _add(
            "budget_overrun",
            len(over_budgets),
            "/expenses?tab=analytics",
            total=sum(float(r["actual"] or 0) - float(r["budget"] or 0) for r in over_budgets),
            severity="danger",
            meta={
                "categories": [
                    {
                        "code": r["category"],
                        "label_ar": r["label_ar"],
                        "budget": r["budget"],
                        "actual": r["actual"],
                    }
                    for r in over_budgets
                ]
            },
        )

    # Edit requests still in the manager/owner review chain.
    count, oldest = (
        db.query(func.count(ExpenseEditRequest.id), func.min(ExpenseEditRequest.created_at))
        .filter(ExpenseEditRequest.status.in_(OPEN_EDIT_STATUSES))
        .one()
    )
    _add("edit_requests_pending", count, "/expenses?tab=approvals", oldest_days=_days_since(oldest))

    # Closed shifts whose cash was never counted.
    count, oldest = (
        db.query(func.count(PosShift.id), func.min(PosShift.closed_at))
        .filter(PosShift.status == "closed", PosShift.actual_closing_cash.is_(None))
        .one()
    )
    _add(
        "unsettled_shifts",
        count,
        "/owner/cashbox-settlement",
        oldest_days=_days_since(oldest),
        severity="danger" if (_days_since(oldest) or 0) >= 2 else "warning",
    )

    approved_shift_ids = select(CashSettlementAudit.shift_id).where(
        CashSettlementAudit.action == "approved"
    )
    # Counted but never approved.
    count, oldest = (
        db.query(func.count(PosShift.id), func.min(PosShift.closed_at))
        .filter(
            PosShift.actual_closing_cash.is_not(None),
            PosShift.id.notin_(approved_shift_ids),
        )
        .one()
    )
    _add("unapproved_settlements", count, "/owner/cashbox-settlement", oldest_days=_days_since(oldest))

    # Shortages (counted below expected) still awaiting approval.
    shortage_q = db.query(
        func.count(PosShift.id),
        func.coalesce(func.sum(PosShift.expected_closing_cash - PosShift.actual_closing_cash), 0),
        func.min(PosShift.closed_at),
    ).filter(
        PosShift.actual_closing_cash.is_not(None),
        PosShift.expected_closing_cash.is_not(None),
        (PosShift.expected_closing_cash - PosShift.actual_closing_cash) > Decimal("0.01"),
        PosShift.id.notin_(approved_shift_ids),
    )
    count, total, oldest = shortage_q.one()
    _add("shortage_shifts", count, "/owner/cashbox-settlement", total, _days_since(oldest), severity="danger")

    # Ended months with ledger activity but no signed-off closure.
    first_tx = db.query(func.min(CashTransaction.transaction_date)).scalar()
    if first_tx is not None:
        first_day = utc_to_salon_naive(first_tx).date().replace(day=1)
        closures = {
            (int(y), int(m))
            for y, m in db.query(MonthClosure.year, MonthClosure.month).all()
        }
        missing: list[str] = []
        cursor = first_day
        while (cursor.year, cursor.month) < (today.year, today.month):
            if (cursor.year, cursor.month) not in closures:
                missing.append(f"{cursor.year:04d}-{cursor.month:02d}")
            cursor = date(
                cursor.year + (1 if cursor.month == 12 else 0),
                1 if cursor.month == 12 else cursor.month + 1,
                1,
            )
        _add(
            "unclosed_months",
            len(missing),
            "/owner/cashbox?tab=monthly",
            meta={"oldest_month": missing[0] if missing else None},
        )

    # Cashbox integrity drift: cached vault balances (or the daily
    # aggregates) disagreeing with the ledger is a stop-everything signal —
    # every money screen downstream would be quoting different numbers.
    try:
        from app.services.cashbox_reconciliation_service import reconcile_cashbox

        recon = reconcile_cashbox(db)
        drifted = [row for row in recon["accounts"] if not row["ok"]]
        drift_count = len(drifted) + (0 if recon["aggregates_ok"] else 1)
        if drift_count:
            drift_total = sum(
                abs(row["delta"]) for row in drifted if row["delta"] is not None
            )
            _add(
                "cashbox_drift",
                drift_count,
                "/owner/cashbox",
                total=float(drift_total) if drift_total else None,
                severity="danger",
            )
    except Exception:
        pass

    items.sort(key=lambda item: 0 if item["severity"] == "danger" else 1)
    return {"generated_at": salon_now().isoformat(), "items": items}


@router.get("/daily-rollup")
def daily_rollup(
    from_date: str | None = Query(None, description="بداية النطاق YYYY-MM-DD (يوم المحل)"),
    to_date: str | None = Query(None, description="نهاية النطاق YYYY-MM-DD (يوم المحل)"),
    refresh: bool = Query(False, description="إعادة حساب الأيام حتى لو وُجدت صفوف مخزنة"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """Day-by-day ledger rollups (stored aggregates, same definitions as
    the daily summary). Missing days in the range are computed on first
    read; today is always recomputed live; `refresh=true` recomputes the
    whole range. Ranges are capped so a first call stays bounded."""
    from app.services.daily_rollup import (
        list_daily_rollups,
        resolve_rollup_range,
        rollup_to_dict,
    )

    try:
        from_day, to_day = resolve_rollup_range(from_date, to_date)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    rows = list_daily_rollups(db, from_day, to_day, force_refresh=refresh)
    return {
        "from_date": from_day.isoformat(),
        "to_date": to_day.isoformat(),
        "days": [rollup_to_dict(row) for row in rows],
    }


@router.get("/data-quality")
def data_quality(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """Data-hygiene counters the owner pages silently trip over.

    Each check is a cheap COUNT over an indexed predicate; the page can
    surface them as attention cards instead of letting unattributed sales
    or month-old drafts hide inside otherwise healthy totals.
    """
    from datetime import timedelta

    del current_user
    cache_key = report_cache.make_key("data-quality")
    cached = report_cache.get(cache_key)
    if cached is not None:
        return _respond_cached(request, response, cached)
    now = utc_now_naive()
    today = salon_now().date()
    window_start = salon_day_bounds_utc(today - timedelta(days=30))[0]
    week_ago = now - timedelta(days=7)
    day_ago = now - timedelta(hours=24)
    quarter_ago = now - timedelta(days=90)

    unattributed = (
        db.query(func.count(Invoice.id))
        .filter(
            Invoice.is_draft.is_(False),
            Invoice.is_voided.is_(False),
            Invoice.created_at >= window_start,
            Invoice.barber_id.is_(None),
        )
        .scalar()
        or 0
    )
    stale_drafts = (
        db.query(func.count(Invoice.id))
        .filter(Invoice.is_draft.is_(True), Invoice.created_at < week_ago)
        .scalar()
        or 0
    )
    stale_shifts = (
        db.query(func.count(PosShift.id))
        .filter(PosShift.status == "open", PosShift.opened_at < day_ago)
        .scalar()
        or 0
    )
    missing_business_date = (
        db.query(func.count(Expense.id))
        .filter(
            Expense.business_date.is_(None),
            Expense.status.in_(("approved", "recorded")),
            Expense.expense_date >= quarter_ago,
        )
        .scalar()
        or 0
    )
    unpaid_past_payroll = (
        db.query(func.count(PayrollRecord.id))
        .filter(
            PayrollRecord.status.in_(("calculated", "audited")),
            or_(
                PayrollRecord.period_year < today.year,
                and_(
                    PayrollRecord.period_year == today.year,
                    PayrollRecord.period_month < today.month,
                ),
            ),
        )
        .scalar()
        or 0
    )

    checks = [
        {"key": "unattributed_invoices", "count": int(unattributed), "severity": "warning"},
        {"key": "stale_drafts", "count": int(stale_drafts), "severity": "warning"},
        {"key": "stale_open_shifts", "count": int(stale_shifts), "severity": "danger"},
        {
            "key": "expenses_missing_business_date",
            "count": int(missing_business_date),
            "severity": "warning",
        },
        {"key": "unpaid_past_payroll", "count": int(unpaid_past_payroll), "severity": "danger"},
    ]
    payload = {"checks": checks, "total_issues": sum(c["count"] for c in checks)}
    report_cache.set(cache_key, payload, ttl_seconds=60)
    return _respond_cached(request, response, payload)


@router.get("/demand-heatmap")
def demand_heatmap(
    request: Request,
    response: Response,
    from_date: str | None = Query(None, description="بداية النطاق YYYY-MM-DD (يوم المحل)"),
    to_date: str | None = Query(None, description="نهاية النطاق YYYY-MM-DD (يوم المحل)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """Demand concentration by salon weekday × hour.

    Counts real invoices (and booked appointments) per (weekday, hour) in
    salon-local time over the range — the staffing view: which hours of
    which days actually carry demand. Rows are [Mon..Sun], each row holds
    24 hourly counts.
    """
    from app.core.clock import utc_to_salon_naive
    from app.models.appointment import Appointment
    from app.services.daily_rollup import resolve_rollup_range

    del current_user
    try:
        from_day, to_day = resolve_rollup_range(from_date, to_date)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    cache_key = report_cache.make_key(
        "demand-heatmap", from_day.isoformat(), to_day.isoformat()
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        return _respond_cached(request, response, cached)
    start_utc, _ = salon_day_bounds_utc(from_day)
    _, end_utc = salon_day_bounds_utc(to_day)

    def _matrix(rows) -> list[list[int]]:
        matrix = [[0] * 24 for _ in range(7)]
        for (created_at,) in rows:
            if created_at is None:
                continue
            local = utc_to_salon_naive(created_at)
            matrix[local.weekday()][local.hour] += 1
        return matrix

    invoice_rows = (
        db.query(Invoice.created_at)
        .filter(
            Invoice.is_draft.is_(False),
            Invoice.is_voided.is_(False),
            Invoice.created_at >= start_utc,
            Invoice.created_at <= end_utc,
        )
        .all()
    )
    appointment_rows = (
        db.query(Appointment.created_at)
        .filter(
            Appointment.created_at >= start_utc,
            Appointment.created_at <= end_utc,
        )
        .all()
    )
    payload = {
        "from_date": from_day.isoformat(),
        "to_date": to_day.isoformat(),
        "invoices": _matrix(invoice_rows),
        "appointments": _matrix(appointment_rows),
    }
    report_cache.set(cache_key, payload, ttl_seconds=60)
    return _respond_cached(request, response, payload)


@router.get("/customer-cohorts", response_model=CustomerCohortsRead)
def customer_cohorts(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """Monthly retention cohorts by salon month of first real invoice.

    Each cohort is the set of customers whose first non-draft/non-void
    invoice falls in that month; `retention[m]` is the share of the cohort
    with at least one invoice m months later (0 = the cohort month itself,
    always 100%). Last 12 cohorts, oldest first.
    """
    from app.core.clock import utc_to_salon_naive

    del current_user
    cache_key = report_cache.make_key("customer-cohorts")
    cached = report_cache.get(cache_key)
    if cached is not None:
        return _respond_cached(request, response, cached)
    pairs = (
        db.query(Invoice.customer_id, Invoice.created_at)
        .filter(
            Invoice.is_draft.is_(False),
            Invoice.is_voided.is_(False),
            Invoice.customer_id.isnot(None),
        )
        .all()
    )
    if not pairs:
        payload = {"cohorts": []}
        report_cache.set(cache_key, payload, ttl_seconds=60)
        return _respond_cached(request, response, payload)

    def _month_key(moment) -> tuple[int, int]:
        local = utc_to_salon_naive(moment)
        return (local.year, local.month)

    first_month: dict[int, tuple[int, int]] = {}
    active_months: dict[int, set[tuple[int, int]]] = {}
    for customer_id, created_at in pairs:
        if created_at is None:
            continue
        key = _month_key(created_at)
        active_months.setdefault(customer_id, set()).add(key)
        if customer_id not in first_month or key < first_month[customer_id]:
            first_month[customer_id] = key

    def _offset(a: tuple[int, int], b: tuple[int, int]) -> int:
        return (b[0] - a[0]) * 12 + (b[1] - a[1])

    cohorts: dict[tuple[int, int], dict[int, int]] = {}
    sizes: dict[tuple[int, int], int] = {}
    for customer_id, cohort in first_month.items():
        sizes[cohort] = sizes.get(cohort, 0) + 1
        for month in active_months.get(customer_id, ()):
            offset = _offset(cohort, month)
            if 0 <= offset <= 11:
                cohorts.setdefault(cohort, {})
                cohorts[cohort][offset] = cohorts[cohort].get(offset, 0) + 1

    ordered = sorted(sizes)[-12:]
    payload = {
        "cohorts": [
            {
                "cohort": f"{year:04d}-{month:02d}",
                "size": sizes[(year, month)],
                "retention": [
                    round(
                        100.0
                        * cohorts.get((year, month), {}).get(offset, 0)
                        / sizes[(year, month)],
                        1,
                    )
                    if sizes[(year, month)]
                    else 0.0
                    for offset in range(12)
                ],
            }
            for year, month in ordered
        ]
    }
    report_cache.set(cache_key, payload, ttl_seconds=60)
    return _respond_cached(request, response, payload)


@router.get("/operational", response_model=OperationalReportRead)
def operational_report(
    request: Request,
    response: Response,
    from_date: str | None = Query(None, description="بداية النطاق YYYY-MM-DD (يوم المحل)"),
    to_date: str | None = Query(None, description="نهاية النطاق YYYY-MM-DD (يوم المحل)"),
    compare: bool = Query(True, description="أضف الفترة السابقة المتساوية للمقارنة"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """التقارير التشغيلية محسوبة على السيرفر من مصدر واحد.

    نفس تعريفات صفحة `/owner/reports` (تدفق نقدي تشغيلي، صافي مبيعات موزّع
    على البنود، عمولة الـ snapshot)، لكن بطلب واحد بدل تجميع آلاف الصفوف
    في المتصفح. كل قسم بيتدهور لوحده عند فشل مصدره (`failures`).
    """
    from app.services.operational_report import OperationalRangeTooLarge, build_operational_report

    cache_key = report_cache.make_key(
        "operational", from_date or "", to_date or "", compare, _settings_version(db)
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        return _respond_cached(request, response, cached)
    try:
        # Ledger rows are paginated by /reports/operational/ledger; the main
        # payload's cash section stays aggregates-only (rows: []).
        payload = build_operational_report(
            db, _parse_day(from_date), _parse_day(to_date), compare=compare, ledger_limit=0
        )
    except OperationalRangeTooLarge as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    report_cache.set(cache_key, payload, ttl_seconds=45)
    return _respond_cached(request, response, payload)


@router.get("/operational/ledger", response_model=OperationalLedgerRead)
def operational_ledger(
    request: Request,
    response: Response,
    from_date: str | None = Query(None, description="بداية النطاق YYYY-MM-DD (يوم المحل)"),
    to_date: str | None = Query(None, description="نهاية النطاق YYYY-MM-DD (يوم المحل)"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    q: str = Query(""),
    direction: str | None = Query(None, description="in|out"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    """صفحة مرقّمة من سجل حركات الخزنة التشغيلي (بحث وفلتر على السيرفر)."""
    from app.services.operational_report import OperationalRangeTooLarge, build_operational_ledger

    if direction is not None and direction not in ("in", "out"):
        raise HTTPException(status_code=400, detail="direction must be in|out")
    cache_key = report_cache.make_key(
        "operational-ledger", from_date or "", to_date or "", page, page_size, q, direction or ""
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        return _respond_cached(request, response, cached)
    try:
        payload = build_operational_ledger(
            db, _parse_day(from_date), _parse_day(to_date),
            page=page, page_size=page_size, q=q, direction=direction,
        )
    except OperationalRangeTooLarge as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    report_cache.set(cache_key, payload, ttl_seconds=45)
    return _respond_cached(request, response, payload)


@router.get("/overview", response_model=ReportOverviewRead)
def reports_overview(
    from_date: str | None = Query(None, description="بداية النطاق YYYY-MM-DD اختياري"),
    to_date: str | None = Query(None, description="نهاية النطاق YYYY-MM-DD اختياري"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner")),
):
    # من تاريخ/إلى تاريخ اختياريان: بدونهم يبقى التقرير كل-Time كما كان، ومعهم
    # يقيس النطاق المطلوب على يوم المحل لا على يوم الخادم.
    scope = [
        Invoice.is_draft.is_(False),
        # A voided invoice is not revenue: the ledger, the POS commission and
        # the adjustment dialog all exclude it, so an overview that kept it
        # stated money the salon never earned.
        Invoice.is_voided.is_(False),
    ]
    start_day = as_day(from_date)
    end_day = as_day(to_date)
    range_start = range_end = None
    if start_day and end_day:
        range_start, range_end = money_bounds(start_day, end_day)
    elif start_day:
        range_start = money_bounds(start_day, start_day)[0]
    elif end_day:
        range_end = money_bounds(end_day, end_day)[1]
    if range_start is not None:
        scope.append(Invoice.created_at >= range_start)
    if range_end is not None:
        scope.append(Invoice.created_at <= range_end)

    # The same salon-day window scopes the session tables. Previously
    # done_sessions, top services and sessions-per-barber ignored the range
    # entirely, so one response mixed ranged revenue with all-time session
    # counts and presented them as one period.
    session_date_scope = []
    if range_start is not None:
        session_date_scope.append(ServiceSession.created_at >= range_start)
    if range_end is not None:
        session_date_scope.append(ServiceSession.created_at <= range_end)
    invoice_date_scope = []
    if range_start is not None:
        invoice_date_scope.append(Invoice.created_at >= range_start)
    if range_end is not None:
        invoice_date_scope.append(Invoice.created_at <= range_end)

    # Drafts are not sales: exclude from all revenue aggregates
    total_revenue = db.query(func.coalesce(func.sum(Invoice.total_amount), 0)).filter(*scope).scalar() or 0
    total_invoices = db.query(func.count(Invoice.id)).filter(*scope).scalar() or 0
    done_sessions = (
        db.query(func.count(ServiceSession.id))
        .filter(
            # Stored vocabulary is only active/completed (ck_service_sessions_status);
            # completed_unpaid/checked_out were never written by any code path.
            ServiceSession.status == "completed",
            *session_date_scope,
        )
        .scalar()
        or 0
    )

    average_invoice = float(total_revenue) / int(total_invoices) if total_invoices else 0

    # NOTE: ServiceSession has no service_id and Invoice has no session_id,
    # so top services are aggregated from sold invoice items instead.
    # Drafts are excluded via CASE so zero-rows are preserved.
    realistic = and_(
        Invoice.is_draft.is_(False),
        Invoice.is_voided.is_(False),
        *invoice_date_scope,
    )
    item_revenue = case((realistic, InvoiceItem.total_price), else_=0)
    item_count = case((realistic, 1), else_=0)
    top_services_rows = (
        db.query(
            Service.id.label("service_id"),
            Service.name.label("service_name"),
            func.sum(item_count).label("sessions_count"),
            func.coalesce(func.sum(item_revenue), 0).label("total_revenue"),
        )
        .join(InvoiceItem, InvoiceItem.service_id == Service.id, isouter=True)
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id, isouter=True)
        .group_by(Service.id, Service.name)
        .order_by(func.coalesce(func.sum(item_revenue), 0).desc())
        .limit(5)
        .all()
    )

    # NOTE: revenue per barber comes from Invoice.barber_id; aggregated
    # separately to avoid fan-out between sessions and invoices.
    sessions_per_barber = dict(
        db.query(ServiceSession.barber_id, func.count(ServiceSession.id))
        .filter(*session_date_scope)
        .group_by(ServiceSession.barber_id)
        .all()
    )
    revenue_per_barber = dict(
        db.query(Invoice.barber_id, func.coalesce(func.sum(Invoice.total_amount), 0))
        .filter(Invoice.barber_id.isnot(None), *scope)
        .group_by(Invoice.barber_id)
        .all()
    )
    top_barbers_rows = sorted(
        (
            {
                "barber_id": emp_id,
                "barber_name": emp_name,
                "sessions_count": int(sessions_per_barber.get(emp_id, 0)),
                "total_revenue": float(revenue_per_barber.get(emp_id, 0) or 0),
            }
            for emp_id, emp_name in db.query(Employee.id, Employee.full_name).all()
        ),
        key=lambda r: r["total_revenue"],
        reverse=True,
    )[:5]

    payment_methods_rows = (
        db.query(
            Invoice.payment_method.label("payment_method"),
            func.coalesce(func.sum(Invoice.total_amount), 0).label("total_amount"),
        )
        .filter(*scope)
        .group_by(Invoice.payment_method)
        .all()
    )

    return ReportOverviewRead(
        total_revenue=float(total_revenue),
        total_invoices=int(total_invoices),
        average_invoice=float(average_invoice),
        done_sessions=int(done_sessions),
        top_services=[
            TopServiceRead(
                service_id=row.service_id,
                service_name=row.service_name,
                sessions_count=int(row.sessions_count or 0),
                total_revenue=float(row.total_revenue or 0),
            )
            for row in top_services_rows
        ],
        top_barbers=[
            TopBarberRead(
                barber_id=row["barber_id"],
                barber_name=row["barber_name"],
                sessions_count=int(row["sessions_count"] or 0),
                total_revenue=float(row["total_revenue"] or 0),
            )
            for row in top_barbers_rows
        ],
        payment_methods=[
            PaymentMethodBreakdownRead(
                payment_method=row.payment_method,
                total_amount=float(row.total_amount or 0),
            )
            for row in payment_methods_rows
        ],
    )


def _employee_performance_results(db: Session, start_dt, end_dt) -> list[dict]:
    """Per-employee totals for one window, computed in SQL.

    One staff truth, shared with payroll and the operational cockpit: the
    invoice NET total is allocated across its lines in proportion to line
    gross, the line's employee is the performer (invoice barber is only the
    fallback), products are not services, and commission is the snapshot
    stored on the line at sale time — the same figure payroll pays.
    Recomputing commission from the employee's *current* rate made this
    page disagree with payslips after any rate change.

    Invoices with no items at all attribute their whole total to the invoice
    barber (one "service", top service "فاتورة"), exactly as the previous
    in-Python aggregation did. The grouping runs in SQL (a handful of
    grouped queries) instead of loading every invoice and item into Python
    objects for every page of the roster.
    """
    from collections import defaultdict
    from decimal import Decimal

    non_draft = Invoice.is_draft == False  # noqa: E712
    not_voided = Invoice.is_voided == False  # noqa: E712
    date_filter = Invoice.created_at.between(start_dt, end_dt)

    qty = case((InvoiceItem.quantity > 0, InvoiceItem.quantity), else_=1)
    raw_gross = func.coalesce(InvoiceItem.total_price, InvoiceItem.unit_price * qty)
    line_gross = case((raw_gross < 0, 0), else_=raw_gross)
    performer = func.coalesce(InvoiceItem.employee_id, Invoice.barber_id)
    product_only = and_(
        InvoiceItem.product_id.isnot(None),
        InvoiceItem.product_id > 0,
        or_(InvoiceItem.service_id.is_(None), InvoiceItem.service_id == 0),
    )

    # Per-invoice gross (ALL lines, products included) + first line, for the
    # proportional allocation of the invoice net total.
    gross_subq = (
        db.query(
            InvoiceItem.invoice_id.label("invoice_id"),
            func.sum(line_gross).label("inv_gross"),
            func.min(InvoiceItem.id).label("first_item_id"),
        )
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
        .filter(non_draft, not_voided, date_filter)
        .group_by(InvoiceItem.invoice_id)
        .subquery()
    )
    allocated = case(
        (
            gross_subq.c.inv_gross > 0,
            Invoice.total_amount * line_gross / gross_subq.c.inv_gross,
        ),
        (InvoiceItem.id == gross_subq.c.first_item_id, Invoice.total_amount),
        else_=0,
    )

    employees = {
        e.id: e
        for e in db.query(Employee.id, Employee.full_name, Employee.display_name, Employee.job_title, Employee.commission_rate).all()
    }

    def _new_stat(emp_id):
        emp = employees.get(emp_id)
        if emp is None:
            return None
        return {
            "employee_id": emp_id,
            "employee_name": emp.full_name or emp.display_name or f"موظف #{emp_id}",
            "job_title": emp.job_title,
            "sales": Decimal("0"),
            "commission": Decimal("0"),
            "service_count": Decimal("0"),
            "invoice_count": 0,
            "top_service": defaultdict(Decimal),
            "has_items": False,
        }

    stats: dict[int, dict] = {}

    def _stat(emp_id):
        if emp_id not in stats:
            stat = _new_stat(emp_id)
            if stat is None:
                return None
            stats[emp_id] = stat
        return stats[emp_id]

    rows = (
        db.query(
            performer.label("emp_id"),
            func.sum(allocated).label("sales"),
            func.coalesce(func.sum(InvoiceItem.commission_amount), 0).label("commission"),
            func.sum(qty).label("service_qty"),
            func.count(func.distinct(Invoice.id)).label("invoice_count"),
        )
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
        .join(gross_subq, gross_subq.c.invoice_id == InvoiceItem.invoice_id)
        .filter(
            non_draft,
            not_voided,
            date_filter,
            performer.isnot(None),
            ~product_only,
        )
        .group_by(performer)
        .all()
    )
    for row in rows:
        stat = _stat(row.emp_id)
        if stat is None:
            continue
        stat["has_items"] = True
        stat["sales"] += Decimal(str(row.sales or 0)).quantize(Decimal("0.01"))
        stat["commission"] += Decimal(str(row.commission or 0)).quantize(Decimal("0.01"))
        stat["service_count"] += Decimal(str(row.service_qty or 0))
        stat["invoice_count"] += int(row.invoice_count or 0)

    service_name_expr = func.coalesce(
        func.nullif(InvoiceItem.service_name, ""), "خدمة"
    )
    top_rows = (
        db.query(
            performer.label("emp_id"),
            service_name_expr.label("sname"),
            func.sum(qty).label("qty"),
        )
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
        .filter(
            non_draft,
            not_voided,
            date_filter,
            performer.isnot(None),
            ~product_only,
        )
        .group_by(performer, service_name_expr)
        .all()
    )
    for row in top_rows:
        stat = stats.get(row.emp_id)
        if stat is not None:
            stat["top_service"][row.sname] += Decimal(str(row.qty or 0))

    # Invoices without any items: the whole total belongs to the barber.
    bare_rows = (
        db.query(
            Invoice.barber_id.label("emp_id"),
            func.coalesce(func.sum(Invoice.total_amount), 0).label("sales"),
            func.count(Invoice.id).label("invoice_count"),
        )
        .filter(
            non_draft,
            not_voided,
            date_filter,
            Invoice.barber_id.isnot(None),
            ~db.query(InvoiceItem.id)
            .filter(InvoiceItem.invoice_id == Invoice.id)
            .exists(),
        )
        .group_by(Invoice.barber_id)
        .all()
    )
    for row in bare_rows:
        stat = _stat(row.emp_id)
        if stat is None:
            continue
        count = int(row.invoice_count or 0)
        stat["sales"] += Decimal(str(row.sales or 0)).quantize(Decimal("0.01"))
        stat["service_count"] += Decimal(count)
        stat["invoice_count"] += count
        stat["top_service"]["فاتورة"] += Decimal(count)

    results = []
    for emp_id, stat in stats.items():
        if stat["service_count"] == 0:
            continue
        emp = employees[emp_id]
        top_service = None
        if stat["top_service"]:
            top_service = max(
                stat["top_service"].items(), key=lambda kv: kv[1]
            )[0]
        commission_rate = None
        if stat["has_items"] and emp.commission_rate is not None:
            rate = Decimal(str(emp.commission_rate))
            if rate > 1:
                rate = rate / Decimal("100")
            commission_rate = float(rate)
        avg_ticket = (
            float(stat["sales"] / stat["invoice_count"])
            if stat["invoice_count"]
            else 0
        )
        results.append({
            "employee_id": emp_id,
            "employee_name": stat["employee_name"],
            "job_title": stat["job_title"],
            "sales": float(stat["sales"]),
            "commission": float(stat["commission"]),
            "service_count": int(stat["service_count"]),
            "invoice_count": stat["invoice_count"],
            "avg_ticket": avg_ticket,
            "top_service_name": top_service,
            "commission_rate": commission_rate,
        })
    return results


@router.get("/employee-performance", response_model=EmployeePerformanceResponse)
def employee_performance(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
    from_date: str = Query(..., description="تاريخ البداية YYYY-MM-DD"),
    to_date: str = Query(..., description="تاريخ النهاية YYYY-MM-DD"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    search: str = Query("", description="بحث بالاسم أو الخدمة"),
    employee_id: int | None = Query(None, description="حصر النتيجة في موظف واحد"),
):
    """
    تقرير أداء الموظفين مع الترقيم (pagination).
    يعيد: قائمة الموظفين مع المبيعات، العمولة، عدد الخدمات، الفواتير، متوسط الفاتورة، وأعلى خدمة.
    """
    from datetime import datetime
    from collections import defaultdict
    from decimal import Decimal

    # Parse dates as salon-local calendar days and compare using UTC bounds.
    try:
        from_day = datetime.strptime(from_date, "%Y-%m-%d").date()
        to_day = datetime.strptime(to_date, "%Y-%m-%d").date()
        if to_day < from_day:
            from_day, to_day = to_day, from_day
        start_dt, _ = salon_day_bounds_utc(from_day)
        _, end_dt = salon_day_bounds_utc(to_day)
    except ValueError:
        from fastapi import HTTPException
        raise HTTPException(status_code=400, detail="صيغة التاريخ غير صحيحة. استخدم YYYY-MM-DD")

    # Base query: real invoices in date range.
    #
    # `is_voided` is the cancel/void flag on the invoice model — "closed" here
    # does NOT mean "paid". Every other money path in the product excludes
    # those rows (`/invoices` sums the non-voided rows only, and the POS pays
    # no commission for a voided invoice), so a report that kept them counted
    # money the salon never earned.
    non_draft = Invoice.is_draft == False
    not_voided = Invoice.is_voided == False
    date_filter = Invoice.created_at.between(start_dt, end_dt)

    # The window aggregation is cached as PLAIN ROWS (search/sort/page are
    # cheap and stay per-request): the roster pager asks for the same
    # period once per page, and without this every page recomputed the
    # whole window.
    cache_key = report_cache.make_key(
        "employee-performance", start_dt.date().isoformat(), end_dt.date().isoformat()
    )
    results = report_cache.get(cache_key)
    if results is None:
        results = _employee_performance_results(db, start_dt, end_dt)
        report_cache.set(cache_key, results, ttl_seconds=60)

    # Apply search filter
    if search:
        search_lower = search.lower()
        results = [r for r in results if search_lower in r["employee_name"].lower() or (r["top_service_name"] and search_lower in r["top_service_name"].lower())]

    # One-employee drill-down (the operational cockpit's staff table lands
    # here): filtered per request off the cached window, like search.
    if employee_id is not None:
        results = [r for r in results if r["employee_id"] == employee_id]

    # Sort by sales desc (a copy: `results` may be the cached list)
    results = sorted(results, key=lambda x: x["sales"], reverse=True)

    total = len(results)

    # Pagination
    start = (page - 1) * page_size
    end = start + page_size
    paginated = results[start:end]

    # Summary
    total_sales = sum(r["sales"] for r in results)
    total_commission = sum(r["commission"] for r in results)
    total_services = sum(r["service_count"] for r in results)
    total_invoices = sum(r["invoice_count"] for r in results)
    employee_count = len(results)
    avg_sales = total_sales / employee_count if employee_count else 0

    summary = EmployeePerformanceSummary(
        total_sales=total_sales,
        total_commission=total_commission,
        total_services=total_services,
        total_invoices=total_invoices,
        employee_count=employee_count,
        avg_sales_per_employee=avg_sales,
    )

    return EmployeePerformanceResponse(
        items=[EmployeePerformanceItem(**r) for r in paginated],
        total=total,
        page=page,
        page_size=page_size,
        summary=summary,
    )

@router.get("/loyalty-summary")
def loyalty_summary(
    from_date: str | None = Query(None, description="YYYY-MM-DD"),
    to_date: str | None = Query(None, description="YYYY-MM-DD"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    from_day = as_day(from_date) if from_date else None
    to_day = as_day(to_date) if to_date else None
    start_dt, end_dt = money_bounds(from_day, to_day)

    q = db.query(
        LoyaltyLedgerEntry.entry_type,
        func.coalesce(func.sum(LoyaltyLedgerEntry.points), 0).label("points"),
        func.count(LoyaltyLedgerEntry.id).label("count"),
    )
    if start_dt is not None:
        q = q.filter(LoyaltyLedgerEntry.created_at >= start_dt)
    if end_dt is not None:
        q = q.filter(LoyaltyLedgerEntry.created_at <= end_dt)
    rows = q.group_by(LoyaltyLedgerEntry.entry_type).all()

    by_type = {str(r.entry_type): {"points": float(r.points or 0), "count": int(r.count or 0)} for r in rows}
    earned = by_type.get("earn", {"points": 0.0, "count": 0})
    redeemed = by_type.get("redeem", {"points": 0.0, "count": 0})
    expired = by_type.get("expire", {"points": 0.0, "count": 0})

    outstanding = db.query(func.coalesce(func.sum(Customer.loyalty_points), 0)).scalar() or 0
    active_customers = (
        db.query(func.count(Customer.customer_id))
        .filter(Customer.loyalty_points > 0)
        .scalar()
        or 0
    )

    return {
        "earned_points": float(earned["points"]),
        "earned_count": earned["count"],
        "redeemed_points": abs(float(redeemed["points"])),
        "redeemed_count": redeemed["count"],
        "expired_points": abs(float(expired["points"])),
        "expired_count": expired["count"],
        "outstanding_points": float(outstanding),
        "active_customers": int(active_customers),
    }


@router.get("/loyalty-ledger")
def loyalty_ledger(
    from_date: str | None = Query(None, description="YYYY-MM-DD"),
    to_date: str | None = Query(None, description="YYYY-MM-DD"),
    entry_type: str | None = Query(None, description="earn|redeem|expire|adjust"),
    customer_id: int | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "manager", "owner", "accountant")),
):
    from_day = as_day(from_date) if from_date else None
    to_day = as_day(to_date) if to_date else None
    start_dt, end_dt = money_bounds(from_day, to_day)

    q = (
        db.query(LoyaltyLedgerEntry, Customer)
        .outerjoin(Customer, Customer.customer_id == LoyaltyLedgerEntry.customer_id)
    )
    if start_dt is not None:
        q = q.filter(LoyaltyLedgerEntry.created_at >= start_dt)
    if end_dt is not None:
        q = q.filter(LoyaltyLedgerEntry.created_at <= end_dt)
    if entry_type:
        q = q.filter(LoyaltyLedgerEntry.entry_type == entry_type)
    if customer_id:
        q = q.filter(LoyaltyLedgerEntry.customer_id == customer_id)

    total = q.with_entities(func.count(LoyaltyLedgerEntry.id)).scalar() or 0
    rows = (
        q.order_by(LoyaltyLedgerEntry.created_at.desc(), LoyaltyLedgerEntry.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    items = []
    for entry, customer in rows:
        name = None
        if customer:
            name = f"{customer.first_name or ''} {customer.last_name or ''}".strip() or None
        items.append(
            {
                "id": entry.id,
                "customer_id": entry.customer_id,
                "customer_name": name,
                "invoice_id": entry.invoice_id,
                "entry_type": entry.entry_type,
                "points": float(entry.points or 0),
                "balance_after": float(entry.balance_after) if entry.balance_after is not None else None,
                "note": entry.note,
                "created_at": entry.created_at.isoformat() if entry.created_at else None,
            }
        )

    return {"items": items, "total": int(total), "page": page, "page_size": page_size}
