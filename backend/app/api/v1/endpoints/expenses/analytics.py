"""Summary, trend and monthly/period analytics (typed responses).

Routed under /expenses by the package __init__.
"""

from .shared import *  # noqa: F401,F403

router = APIRouter()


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


@router.get("/summary", response_model=ExpenseSummaryResponse)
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


def _shift_month(day: date, offset: int) -> date:
    index = day.year * 12 + day.month - 1 + offset
    year, month_index = divmod(index, 12)
    return date(year, month_index + 1, 1)


@router.get("/trend", response_model=ExpenseTrendResponse)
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


@router.get("/analytics", response_model=ExpenseMonthlyAnalyticsResponse)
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


@router.get("/analytics/period", response_model=ExpensePeriodAnalyticsResponse)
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


