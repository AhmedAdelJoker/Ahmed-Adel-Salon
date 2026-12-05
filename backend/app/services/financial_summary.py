"""One money truth for the financial reports page.

The page used to add up 5,000 raw invoice rows and 1,000 raw expense rows in
the browser: the totals could only ever describe the rows that were fetched,
two endpoints disagreed about which rows were "money", and the exported PDF
counted drafts and voided invoices the screen excluded. Every figure here is a
SQL aggregate over exactly one scope, so the page, the print-out and the
WhatsApp summary describe the same money.

Vocabulary (shared with the endpoints that had drifted):
- a revenue invoice: ``is_draft`` is False and ``is_closed`` is False
  (``is_closed`` is the void flag, not "paid").
- moved money out: ``Expense.status == "approved"``. Pending is still a
  decision; rejected never was money.
- a day is the *salon's* calendar day, expressed on the columns that carry it:
  ``Expense.business_date`` when populated, else the UTC moment shifted by the
  shop's offset; ``Invoice`` days come from ``created_at`` through the same
  helper, never from ``func.date()`` on a UTC column.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Query, Session

from app.core.clock import salon_day_bounds_utc, salon_now, utc_to_salon_naive
from app.models.expense import Expense
from app.models.invoice import Invoice

# Money that actually left the drawer. Pending is a decision that has not
# happened yet; rejected never happened.
EXPENSE_MOVED = "approved"


# --------------------------------------------------------------------------- #
# windows
# --------------------------------------------------------------------------- #
def as_day(value: Any) -> date | None:
    """Parse a request value into a calendar day (``YYYY-MM-DD`` or a date)."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if not text:
        return None
    try:
        return datetime.strptime(text[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


# Phase 0: the operational report already caps its window at a year;
# the financial summary accepted 2000→2100 and loaded every row in it
# twice (current + compare). Same cap, same reasoning.
MAX_RANGE_DAYS = 366


def window_days(from_day: date | str | None, to_day: date | str | None) -> tuple[date, date]:
    """Resolve the request to a closed ``[start, end]`` pair of salon days.

    Phase 0: a non-empty but unparseable date raises ValueError instead
    of silently widening to the default 30-day window — the caller must
    never be shown another period's numbers under the period asked for.
    Spans over MAX_RANGE_DAYS raise too.
    """
    for label, value in (("البداية", from_day), ("النهاية", to_day)):
        if isinstance(value, str) and value.strip() and as_day(value) is None:
            raise ValueError(f"صيغة تاريخ {label} غير صالحة — استخدم YYYY-MM-DD")
    start = as_day(from_day)
    end = as_day(to_day) or salon_now().date()
    if start is None:
        start = end - timedelta(days=29)
    if end < start:
        start, end = end, start
    if (end - start).days + 1 > MAX_RANGE_DAYS:
        raise ValueError(
            f"النطاق يتجاوز {MAX_RANGE_DAYS} يومًا — اختر نطاقًا أقصر"
        )
    return start, end


def previous_window(start: date, end: date) -> tuple[date, date]:
    """The equal-length window immediately before this one."""
    length = (end - start).days + 1
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=length - 1)
    return prev_start, prev_end


def money_bounds(start: date, end: date) -> tuple[datetime, datetime]:
    """The window's UTC bounds — the instants the money columns are stored in."""
    return salon_day_bounds_utc(start)[0], salon_day_bounds_utc(end)[1]


def day_span(start: date, end: date) -> list[date]:
    return [start + timedelta(days=index) for index in range((end - start).days + 1)]


def _salon_day(value: datetime | None) -> date | None:
    if value is None:
        return None
    return utc_to_salon_naive(value).date()


# --------------------------------------------------------------------------- #
# scopes — the only place a money filter is written
# --------------------------------------------------------------------------- #
def invoice_scope(query: Query, start: datetime | None = None, end: datetime | None = None) -> Query:
    """Revenue invoices only: no drafts, no voids, inside the window."""
    scoped = query.filter(Invoice.is_draft.is_(False), Invoice.is_closed.is_(False))
    if start is not None:
        scoped = scoped.filter(Invoice.created_at >= start)
    if end is not None:
        scoped = scoped.filter(Invoice.created_at <= end)
    return scoped


def expense_scope(
    query: Query,
    start: date | None = None,
    end: date | None = None,
    status: str | None = EXPENSE_MOVED,
) -> Query:
    """Expenses that moved money, inside the window.

    The day filter runs on ``business_date`` (the calendar day the row belongs
    to) and falls back to the UTC moment for rows written before that column
    was backfilled, so a NULL never silently drops a row from the totals.
    """
    scoped = query
    if status:
        scoped = scoped.filter(Expense.status == status)
    clauses: list[Any] = []
    if start is not None:
        start_utc = money_bounds(start, start)[0]
        clauses.append(
            or_(
                Expense.business_date >= start,
                and_(Expense.business_date.is_(None), Expense.expense_date >= start_utc),
            )
        )
    if end is not None:
        end_utc = money_bounds(end, end)[1]
        clauses.append(
            or_(
                Expense.business_date <= end,
                and_(Expense.business_date.is_(None), Expense.expense_date <= end_utc),
            )
        )
    if clauses:
        scoped = scoped.filter(and_(*clauses))
    return scoped


# --------------------------------------------------------------------------- #
# value helpers
# --------------------------------------------------------------------------- #
def _money(value: Any) -> Decimal:
    # Phase 1 Decimal end-to-end: sums arrive Decimal from the DB and
    # stay Decimal through every total/ratio below (JSON encoding turns
    # them into numbers at the edge). The old float() cast here forced
    # every caller back through binary float.
    if value is None:
        return Decimal("0.00")
    return Decimal(str(value)).quantize(Decimal("0.01"))


def _ratio(part, whole) -> Decimal:
    if not whole:
        return Decimal("0.0")
    return ((Decimal(str(part)) / Decimal(str(whole))) * 100).quantize(Decimal("0.1"))


def _pct_change(current, previous) -> Decimal | None:
    previous = Decimal(str(previous))
    if previous > 0:
        return (((Decimal(str(current)) - previous) / previous) * 100).quantize(Decimal("0.1"))
    # Previous period zero or in the red: growth in points, not a division.
    return None


# --------------------------------------------------------------------------- #
# aggregates
# --------------------------------------------------------------------------- #
def invoice_totals(db: Session, start: date, end: date) -> dict[str, Any]:
    start_utc, end_utc = money_bounds(start, end)
    amount, count = invoice_scope(
        db.query(func.coalesce(func.sum(Invoice.total_amount), 0), func.count(Invoice.id)),
        start_utc,
        end_utc,
    ).one()
    invoice_count = int(count or 0)
    revenue = _money(amount)
    return {
        "revenue": revenue,
        "invoice_count": invoice_count,
        "avg_ticket": (revenue / invoice_count).quantize(Decimal("0.01")) if invoice_count else Decimal("0.00"),
    }


def expense_totals(db: Session, start: date, end: date) -> dict[str, Any]:
    amount, count = expense_scope(
        db.query(func.coalesce(func.sum(Expense.amount), 0), func.count(Expense.id)),
        start,
        end,
    ).one()
    return {"expenses": _money(amount), "expense_count": int(count or 0)}


def payment_breakdown(db: Session, start: date, end: date) -> list[dict[str, Any]]:
    start_utc, end_utc = money_bounds(start, end)
    rows = (
        invoice_scope(
            db.query(
                Invoice.payment_method,
                func.coalesce(func.sum(Invoice.total_amount), 0).label("amount"),
                func.count(Invoice.id).label("count"),
            ),
            start_utc,
            end_utc,
        )
        .group_by(Invoice.payment_method)
        .order_by(func.coalesce(func.sum(Invoice.total_amount), 0).desc())
        .all()
    )
    total = sum((_money(row.amount) for row in rows), Decimal("0")) or Decimal("1")
    return [
        {
            "method": row.payment_method or "cash",
            "amount": _money(row.amount),
            "count": int(row.count or 0),
            "share": _ratio(_money(row.amount), total),
        }
        for row in rows
    ]


def expense_categories(db: Session, start: date, end: date) -> list[dict[str, Any]]:
    rows = (
        expense_scope(
            db.query(
                Expense.category,
                func.coalesce(func.sum(Expense.amount), 0).label("amount"),
                func.count(Expense.id).label("count"),
            ),
            start,
            end,
        )
        .group_by(Expense.category)
        .order_by(func.coalesce(func.sum(Expense.amount), 0).desc())
        .all()
    )
    total = sum((_money(row.amount) for row in rows), Decimal("0")) or Decimal("1")
    return [
        {
            "name": row.category,
            "amount": _money(row.amount),
            "count": int(row.count or 0),
            "share": _ratio(_money(row.amount), total),
        }
        for row in rows
        if _money(row.amount) > 0
    ]


def daily_series(db: Session, start: date, end: date) -> list[dict[str, Any]]:
    """One point per salon day, zero-filled, so the chart axis never shifts.

    Only the two columns each row needs are selected: hydrating the invoices
    with their items and payments to add them up in Python is what made the
    old page slow on a busy month.
    """
    start_utc, end_utc = money_bounds(start, end)
    invoice_rows = (
        invoice_scope(db.query(Invoice.total_amount, Invoice.created_at), start_utc, end_utc)
        .all()
    )
    expense_rows = (
        expense_scope(
            db.query(Expense.amount, Expense.business_date, Expense.expense_date),
            start,
            end,
        )
        .all()
    )

    buckets: dict[str, dict[str, Decimal]] = {
        day.isoformat(): {"revenue": Decimal("0"), "expenses": Decimal("0")} for day in day_span(start, end)
    }
    for amount, created_at in invoice_rows:
        day = _salon_day(created_at)
        if day is None:
            continue
        bucket = buckets.get(day.isoformat())
        if bucket is not None:
            bucket["revenue"] += _money(amount)

    for amount, business_date, expense_date in expense_rows:
        day = business_date or _salon_day(expense_date)
        if day is None:
            continue
        bucket = buckets.get(day.isoformat())
        if bucket is not None:
            bucket["expenses"] += _money(amount)

    series = []
    for day in day_span(start, end):
        point = buckets[day.isoformat()]
        series.append(
            {
                "date": day.isoformat(),
                "label": day.strftime("%d/%m"),
                "revenue": round(point["revenue"], 2),
                "expenses": round(point["expenses"], 2),
                "net": round(point["revenue"] - point["expenses"], 2),
            }
        )
    return series


# --------------------------------------------------------------------------- #
# the summary the page reads
# --------------------------------------------------------------------------- #
def build_financial_summary(
    db: Session,
    from_day: date | str | None = None,
    to_day: date | str | None = None,
    compare: bool = True,
) -> dict[str, Any]:
    """Every figure the financial reports page shows, from one scope.

    ``from_day``/``to_day`` are salon calendar days (``YYYY-MM-DD``); an empty
    window means the last 30 days. ``compare`` adds the previous equal-length
    window so the growth chips describe a like-for-like period.
    """
    start, end = window_days(from_day, to_day)
    prev: tuple[date, date] | None = previous_window(start, end) if compare else None

    revenue = invoice_totals(db, start, end)
    expenses = expense_totals(db, start, end)
    net = round(revenue["revenue"] - expenses["expenses"], 2)
    totals = {
        "revenue": revenue["revenue"],
        "expenses": expenses["expenses"],
        "net": net,
        "margin": _ratio(net, revenue["revenue"]),
        "invoice_count": revenue["invoice_count"],
        "expense_count": expenses["expense_count"],
        "avg_ticket": revenue["avg_ticket"],
        "expense_ratio": _ratio(expenses["expenses"], revenue["revenue"]),
    }

    series = daily_series(db, start, end)
    best_day = None
    if series:
        best = max(series, key=lambda point: point["net"])
        best_day = best if best["net"] != 0 else None

    summary: dict[str, Any] = {
        "range": {"from": start.isoformat(), "to": end.isoformat()},
        "totals": totals,
        "series": series,
        "best_day": best_day,
        "payments": payment_breakdown(db, start, end),
        "categories": expense_categories(db, start, end),
    }

    if prev is not None:
        prev_start, prev_end = prev
        prev_revenue = invoice_totals(db, prev_start, prev_end)
        prev_expenses = expense_totals(db, prev_start, prev_end)
        prev_net = round(prev_revenue["revenue"] - prev_expenses["expenses"], 2)
        prev_margin = _ratio(prev_net, prev_revenue["revenue"])
        summary["previous"] = {"from": prev_start.isoformat(), "to": prev_end.isoformat()}
        summary["previous_totals"] = {
            "revenue": prev_revenue["revenue"],
            "expenses": prev_expenses["expenses"],
            "net": prev_net,
            "margin": prev_margin,
            "invoice_count": prev_revenue["invoice_count"],
            "expense_count": prev_expenses["expense_count"],
        }
        summary["previous_series"] = daily_series(db, prev_start, prev_end)
        summary["growth"] = {
            "revenue": _pct_change(totals["revenue"], prev_revenue["revenue"]),
            "expenses": _pct_change(totals["expenses"], prev_expenses["expenses"]),
            "net": _pct_change(totals["net"], prev_net),
            "margin_delta": round(totals["margin"] - prev_margin, 1),
        }
    else:
        summary["previous"] = None
        summary["previous_totals"] = None
        summary["previous_series"] = None
        summary["growth"] = {
            "revenue": None,
            "expenses": None,
            "net": None,
            "margin_delta": None,
        }

    return summary