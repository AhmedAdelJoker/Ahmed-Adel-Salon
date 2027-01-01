"""One money truth for the financial reports page.

The page used to add up 5,000 raw invoice rows and 1,000 raw expense rows in
the browser: the totals could only ever describe the rows that were fetched,
two endpoints disagreed about which rows were "money", and the exported PDF
counted drafts and voided invoices the screen excluded. Every figure here is a
SQL aggregate over exactly one scope, so the page, the print-out and the
WhatsApp summary describe the same money.

Vocabulary (shared with the endpoints that had drifted):
- a revenue invoice: ``is_draft`` is False and ``is_voided`` is False
  (``is_voided`` is the void flag, not "paid").
- moved money out: ``Expense.status == "approved"``. Pending is still a
  decision; rejected never was money.
- a day is the *salon's* calendar day, expressed on the columns that carry it:
  ``Expense.business_date`` when populated, else the UTC moment shifted by the
  shop's offset; ``Invoice`` days come from ``created_at`` through the same
  helper, never from ``func.date()`` on a UTC column.
"""

from __future__ import annotations

import calendar
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Query, Session

from app.core.clock import (
    DEFAULT_TIMEZONE,
    salon_day_bounds_utc,
    salon_now,
    salon_timezone,
    utc_to_salon_naive,
)
from app.models.expense import Expense
from app.models.expense_budget import ExpenseBudget
from app.models.cash_transaction import CashTransaction
from app.models.invoice import Invoice
from app.models.invoice_payment import InvoicePayment
from app.utils.expense_labels import expense_label_ar

# Money that actually left the drawer. Pending is a decision that has not
# happened yet; rejected never happened.
EXPENSE_MOVED = "approved"

# Expenses still waiting for an approver. They never enter the headline
# totals, but the page discloses them next to the approved figure so a
# "profit" built on deferred decisions is never mistaken for cash.
EXPENSE_PENDING = "pending_audit"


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


def previous_window(start: date, end: date, mode: str = "prev") -> tuple[date, date]:
    """The comparison window before this one.

    ``prev`` (default): the equal-length window immediately before.
    ``lastYear``: the same calendar dates one year earlier (Feb 29 clamps
    to Feb 28) — the year-over-year basis seasonal salons actually plan
    against. Leap years may make the windows differ by a day; growth
    percentages are computed on totals, so that is honest, not hidden.
    """
    if mode == "lastYear":
        def _shift(d: date) -> date:
            try:
                return d.replace(year=d.year - 1)
            except ValueError:  # Feb 29 in a leap year
                return d.replace(year=d.year - 1, day=28)

        return _shift(start), _shift(end)
    length = (end - start).days + 1
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=length - 1)
    return prev_start, prev_end


def _normalize_compare(compare: Any) -> str | None:
    """Map the endpoint's compare flag to a window mode.

    Accepts the historic booleans (``True``/``"true"`` → prev,
    ``False``/``"false"`` → none) plus ``"prev"`` / ``"lastYear"`` /
    ``"none"`` so older clients keep working unchanged.
    """
    if compare is None or compare is False:
        return None
    if compare is True:
        return "prev"
    text = str(compare).strip().lower()
    if text in ("false", "none", "0", "no"):
        return None
    if text in ("lastyear", "last_year", "yoy", "year"):
        return "lastYear"
    return "prev"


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
    scoped = query.filter(Invoice.is_draft.is_(False), Invoice.is_voided.is_(False))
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


def expense_business_day():
    """SQL expression for the salon business day an expense belongs to.

    Mirrors `expense_scope`'s row selection (`business_date` first, UTC
    moment as the fallback for rows written before the backfill) so an
    ORDER BY on this expression lists rows in the same day order the
    scope filtered them into — the archive ledger and its export share
    it instead of each sorting on a different column.
    """
    return func.coalesce(Expense.business_date, func.date(Expense.expense_date))


# The two sort keys the archive ledger (and its exports) accept. ``date``
# is the business day above, not the raw write moment.
ARCHIVE_SORT_COLUMNS = {"date": expense_business_day(), "amount": Expense.amount}


def expense_budget_status(db: Session, month_start: date) -> list[dict[str, Any]]:
    """Budget vs actual per category for one salon month.

    The single computation behind the budgets panel, the needs-attention
    board and the owner budget-overrun alerts — one scope (approved money
    in `expense_scope`), one status vocabulary (over >= 100% of budget,
    warn >= 80%, else ok; unbudgeted when no budget row exists).
    """
    month_end = date(
        month_start.year,
        month_start.month,
        calendar.monthrange(month_start.year, month_start.month)[1],
    )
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
    rows: list[dict[str, Any]] = []
    for category in sorted(set(budgets) | set(actuals)):
        budget = budgets.get(category)
        actual = actuals.get(category, Decimal("0"))
        if budget is None:
            pct, status = None, "unbudgeted"
        else:
            pct = (
                float(((actual / budget) * 100).quantize(Decimal("0.1")))
                if budget > 0
                else None
            )
            status = (
                "over"
                if pct is not None and pct >= 100
                else "warn"
                if pct is not None and pct >= 80
                else "ok"
            )
        rows.append(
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
    return rows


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
def _canonical_method(method: Any) -> str:
    """One vocabulary for payment instruments.

    The till sends short names, older rows carry settlement names, and the
    shift service already folds ``bank_card`` into ``card`` — the financial
    report must group the same way or it will never reconcile with the
    cashbox settlement for the same period.
    """
    name = str(method or "cash").strip().lower()
    return "card" if name == "bank_card" else (name or "cash")


def _collected_for_period(db: Session, start_utc: datetime, end_utc: datetime) -> Decimal:
    """Money actually received against this period's invoices.

    Per-instrument ``InvoicePayment`` rows are authoritative when they exist
    (a split sale contributes its cash part to cash and its card part to
    card). Invoices that predate payment rows — or were seeded by an
    import — fall back to their invoice total, the same precedent
    ``pos_shift_service.classify_sales`` set so historical totals do not
    move. ``outstanding`` is derived by the caller as revenue − collected.
    """
    paid_rows: Decimal = _money(
        invoice_scope(
            db.query(
                func.coalesce(
                    func.sum(
                        db.query(func.sum(InvoicePayment.amount))
                        .filter(InvoicePayment.invoice_id == Invoice.id)
                        .correlate(Invoice)
                        .scalar_subquery()
                    ),
                    0,
                )
            ),
            start_utc,
            end_utc,
        ).scalar()
    )
    with_rows = db.query(InvoicePayment.invoice_id).distinct()
    fallback: Decimal = _money(
        invoice_scope(
            db.query(func.coalesce(func.sum(Invoice.total_amount), 0)).filter(
                ~Invoice.id.in_(with_rows)
            ),
            start_utc,
            end_utc,
        ).scalar()
    )
    return paid_rows + fallback


def _refunded_for_period(db: Session, start_utc: datetime, end_utc: datetime) -> Decimal:
    """Money handed back to customers in this window.

    Refunds are cash movements (`invoice_return`), not negative payment rows,
    because the original tender is history. Measuring them by the movement's
    own date is what makes the refund land in the period it actually left the
    drawer, even when the sale was invoiced months earlier.
    """
    return _money(
        db.query(func.coalesce(func.sum(CashTransaction.amount), 0))
        .filter(
            CashTransaction.type.in_(("invoice_return",)),
            CashTransaction.direction == "out",
            CashTransaction.is_voided.is_not(True),
            CashTransaction.transaction_date >= start_utc,
            CashTransaction.transaction_date <= end_utc,
        )
        .scalar()
    )


def invoice_totals(db: Session, start: date, end: date) -> dict[str, Any]:
    """Decomposed revenue for one window.

    ``revenue`` stays the legacy customer-charged total (``total_amount``,
    VAT included) so existing consumers keep their numbers. The decomposed
    fields beside it are the financially honest view:

    - ``gross_sales``: ``subtotal_amount`` before discounts.
    - ``discounts``: stored ``discount_amount`` (manual + loyalty + points).
    - ``tax_amount``: VAT collected on behalf of the state — a liability,
      never salon revenue.
    - ``service_charge``: service charge snapshotted at sale time.
    - ``net_revenue``: ``total_amount − tax_amount`` — what the salon
      actually earned before expenses, on both the checkout path (which
      adds the service charge on top of the taxable amount) and the
      recompute path. Deriving it from the stored total keeps it
      reconciling to the cent either way.
    - ``collected`` / ``outstanding``: received vs still-owed on this
      period's invoices (see ``_collected_for_period``).
    """
    start_utc, end_utc = money_bounds(start, end)
    row = invoice_scope(
        db.query(
            func.coalesce(func.sum(Invoice.total_amount), 0),
            func.coalesce(func.sum(Invoice.subtotal_amount), 0),
            func.coalesce(func.sum(Invoice.discount_amount), 0),
            func.coalesce(func.sum(Invoice.tax_amount), 0),
            func.coalesce(func.sum(Invoice.service_charge_amount), 0),
            func.count(Invoice.id),
        ),
        start_utc,
        end_utc,
    ).one()
    total, subtotal, discounts, tax, service_charge, count = row
    invoice_count = int(count or 0)
    revenue = _money(total)
    tax_amount = _money(tax)
    net_revenue = (revenue - tax_amount).quantize(Decimal("0.01"))
    collected = _collected_for_period(db, start_utc, end_utc)
    refunded = _refunded_for_period(db, start_utc, end_utc)
    # What the till actually kept: a partial return pays money back out, and
    # the invoice keeps its original payment rows for history. Without this
    # subtraction `collected` exceeds `revenue` and the outstanding figure is
    # masked by the max(0, ...) below.
    net_collected = (collected - refunded).quantize(Decimal("0.01"))
    return {
        "revenue": revenue,
        "gross_sales": _money(subtotal),
        "discounts": _money(discounts),
        "tax_amount": tax_amount,
        "service_charge": _money(service_charge),
        "net_revenue": net_revenue,
        "collected": net_collected,
        "refunded": refunded,
        "outstanding": max(Decimal("0.00"), revenue - net_collected),
        "invoice_count": invoice_count,
        "avg_ticket": (revenue / invoice_count).quantize(Decimal("0.01")) if invoice_count else Decimal("0.00"),
    }


def expense_totals(db: Session, start: date, end: date) -> dict[str, Any]:
    amount, count = expense_scope(
        db.query(func.coalesce(func.sum(Expense.amount), 0), func.count(Expense.id)),
        start,
        end,
    ).one()
    # Disclosed, never summed in: money still waiting for an approver.
    pending_amount, pending_count = expense_scope(
        db.query(func.coalesce(func.sum(Expense.amount), 0), func.count(Expense.id)),
        start,
        end,
        status=EXPENSE_PENDING,
    ).one()
    return {
        "expenses": _money(amount),
        "expense_count": int(count or 0),
        "pending_expenses": _money(pending_amount),
        "pending_expense_count": int(pending_count or 0),
    }


def payment_breakdown(db: Session, start: date, end: date) -> list[dict[str, Any]]:
    """Collected money per instrument for this period's invoices.

    Groups the per-instrument ``InvoicePayment`` rows (so a split sale
    lands in cash *and* card, matching the shift settlement), with the
    invoice-level fallback for rows that predate payment records. Shares
    are of the collected total, which the caller can cross-check against
    ``totals.collected``.
    """
    start_utc, end_utc = money_bounds(start, end)
    buckets: dict[str, dict[str, Any]] = {}

    def _add(method: Any, amount: Any, count: Any) -> None:
        key = _canonical_method(method)
        bucket = buckets.setdefault(key, {"amount": Decimal("0"), "count": 0})
        bucket["amount"] += _money(amount)
        bucket["count"] += int(count or 0)

    for method, amount, count in (
        invoice_scope(
            db.query(
                InvoicePayment.payment_method,
                func.coalesce(func.sum(InvoicePayment.amount), 0),
                func.count(InvoicePayment.id),
            ).join(Invoice, InvoicePayment.invoice_id == Invoice.id),
            start_utc,
            end_utc,
        )
        .group_by(InvoicePayment.payment_method)
        .all()
    ):
        _add(method, amount, count)

    with_rows = db.query(InvoicePayment.invoice_id).distinct()
    for method, amount, count in (
        invoice_scope(
            db.query(
                Invoice.payment_method,
                func.coalesce(func.sum(Invoice.total_amount), 0),
                func.count(Invoice.id),
            ).filter(~Invoice.id.in_(with_rows)),
            start_utc,
            end_utc,
        )
        .group_by(Invoice.payment_method)
        .all()
    ):
        _add(method, amount, count)

    total = sum((bucket["amount"] for bucket in buckets.values()), Decimal("0")) or Decimal("1")
    return [
        {
            "method": method,
            "amount": bucket["amount"],
            "count": bucket["count"],
            "share": _ratio(bucket["amount"], total),
        }
        for method, bucket in sorted(buckets.items(), key=lambda item: item[1]["amount"], reverse=True)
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


def _postgres_salon_day(column):
    """SQL expression for the salon calendar day of a stored UTC instant.

    PostgreSQL only: ``timezone(zone, timestamptz)::date`` honours DST via
    the IANA zone. SQLite has no tz database (dates shift by a fixed
    offset at best), so SQLite keeps the proven Python bucketing below —
    two light column-only queries, never a full-row hydration.

    WARNING (verified live on PG 18): this is only correct when the
    stored timestamptz values are true instants (aware writes or DB
    ``now()``). Naive UTC wall-clock values inserted into a timestamptz
    column are interpreted in the SESSION zone, silently shifting days
    near midnight — a PG-migration-wide semantics decision, not a
    daily_series-local one. Do not migrate columns to timestamptz
    without auditing every naive writer first.
    """
    tz_key = getattr(salon_timezone(), "key", None) or DEFAULT_TIMEZONE
    return func.date(func.timezone(tz_key, column))


def daily_series(db: Session, start: date, end: date) -> list[dict[str, Any]]:
    """One point per salon day, zero-filled, so the chart axis never shifts.

    PostgreSQL aggregates with ``GROUP BY`` on the salon-day expression
    (one pass over indexes); other dialects bucket two light columns in
    Python. Both paths must land on the same day rule — ``_salon_day``
    (UTC→salon naive) on one side, ``timezone(...)::date`` on the other.
    """
    start_utc, end_utc = money_bounds(start, end)
    buckets: dict[str, dict[str, Decimal]] = {
        day.isoformat(): {"revenue": Decimal("0"), "expenses": Decimal("0")}
        for day in day_span(start, end)
    }

    # Closed days (≤92-day windows) serve from daily_rollups when the
    # financial column is present — same scopes, computed once. Today
    # always stays live below. Any rollup failure (e.g. a database that
    # has not run the finroll migration yet) falls back to the live
    # aggregation, which is authoritative either way.
    rollup_days: set[str] = set()
    closed_end = min(end, salon_now().date() - timedelta(days=1))
    if start <= closed_end and (closed_end - start).days + 1 <= 92:
        filled: list[str] = []
        try:
            from app.services.daily_rollup import list_financial_rollups

            for row in list_financial_rollups(db, start, closed_end):
                if row.expenses_approved is None:
                    continue
                key = row.rollup_date.isoformat()
                if key in buckets:
                    buckets[key]["revenue"] = _money(row.total_sales)
                    buckets[key]["expenses"] = _money(row.expenses_approved)
                    rollup_days.add(key)
                    filled.append(key)
        except Exception:
            # Roll back any partially-filled days so the live loops below
            # recompute them from zero instead of double-counting.
            for key in filled:
                buckets[key] = {"revenue": Decimal("0"), "expenses": Decimal("0")}
            rollup_days = set()

    dialect = db.bind.dialect.name if db.bind is not None else ""
    if dialect == "postgresql":
        invoice_day = _postgres_salon_day(Invoice.created_at)
        for day, amount in (
            invoice_scope(
                db.query(invoice_day.label("day"), func.coalesce(func.sum(Invoice.total_amount), 0)),
                start_utc,
                end_utc,
            )
            .group_by(invoice_day)
            .all()
        ):
            if day is None:
                continue
            key = day.isoformat() if hasattr(day, "isoformat") else str(day)
            if key in rollup_days:
                continue
            bucket = buckets.get(key)
            if bucket is not None:
                bucket["revenue"] += _money(amount)

        expense_day = func.coalesce(
            Expense.business_date, _postgres_salon_day(Expense.expense_date)
        )
        for day, amount in (
            expense_scope(
                db.query(expense_day.label("day"), func.coalesce(func.sum(Expense.amount), 0)),
                start,
                end,
            )
            .group_by(expense_day)
            .all()
        ):
            if day is None:
                continue
            key = day.isoformat() if hasattr(day, "isoformat") else str(day)
            if key in rollup_days:
                continue
            bucket = buckets.get(key)
            if bucket is not None:
                bucket["expenses"] += _money(amount)
    else:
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
        for amount, created_at in invoice_rows:
            day = _salon_day(created_at)
            if day is None or day.isoformat() in rollup_days:
                continue
            bucket = buckets.get(day.isoformat())
            if bucket is not None:
                bucket["revenue"] += _money(amount)
        for amount, business_date, expense_date in expense_rows:
            day = business_date or _salon_day(expense_date)
            if day is None or day.isoformat() in rollup_days:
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
    compare: Any = True,
) -> dict[str, Any]:
    """Every figure the financial reports page shows, from one scope.

    ``from_day``/``to_day`` are salon calendar days (``YYYY-MM-DD``); an empty
    window means the last 30 days. ``compare`` selects the comparison basis
    (``"prev"`` equal-length previous window, ``"lastYear"`` same dates a
    year earlier, ``"none"``/``False`` for no comparison) so the growth
    chips describe a like-for-like period.
    """
    start, end = window_days(from_day, to_day)
    compare_mode = _normalize_compare(compare)
    prev: tuple[date, date] | None = (
        previous_window(start, end, compare_mode) if compare_mode else None
    )

    revenue = invoice_totals(db, start, end)
    expenses = expense_totals(db, start, end)
    # Legacy `net` keeps its historic meaning (customer-charged revenue
    # minus approved expenses) for consumers that already read it.
    net = round(revenue["revenue"] - expenses["expenses"], 2)
    # The operating view excludes VAT (a pass-through liability) from both
    # sides: margin is earned on net revenue, not on money owed to the state.
    operating_net = (revenue["net_revenue"] - expenses["expenses"]).quantize(Decimal("0.01"))
    totals = {
        "revenue": revenue["revenue"],
        "gross_sales": revenue["gross_sales"],
        "discounts": revenue["discounts"],
        "tax_amount": revenue["tax_amount"],
        "service_charge": revenue["service_charge"],
        "net_revenue": revenue["net_revenue"],
        "collected": revenue["collected"],
        "outstanding": revenue["outstanding"],
        "collection_rate": _ratio(revenue["collected"], revenue["revenue"]),
        "expenses": expenses["expenses"],
        "pending_expenses": expenses["pending_expenses"],
        "pending_expense_count": expenses["pending_expense_count"],
        "net": net,
        "operating_net": operating_net,
        "margin": _ratio(operating_net, revenue["net_revenue"]),
        "invoice_count": revenue["invoice_count"],
        "expense_count": expenses["expense_count"],
        "avg_ticket": revenue["avg_ticket"],
        "expense_ratio": _ratio(expenses["expenses"], revenue["net_revenue"]),
    }

    series = daily_series(db, start, end)
    best_day = None
    if series:
        best = max(series, key=lambda point: point["net"])
        best_day = best if best["net"] != 0 else None

    summary: dict[str, Any] = {
        "range": {"from": start.isoformat(), "to": end.isoformat()},
        "compare_mode": compare_mode,
        "totals": totals,
        "series": series,
        "best_day": best_day,
        "payments": payment_breakdown(db, start, end),
        "categories": expense_categories(db, start, end),
        # Sample quality travels with the numbers: the page must never run
        # anomaly maths over a handful of mostly-zero days and call the
        # noise insight. `active_days` counts days with any revenue.
        "quality": {
            "sample_days": len(series),
            "active_days": sum(1 for point in series if _money(point["revenue"]) > 0),
        },
    }

    if prev is not None:
        prev_start, prev_end = prev
        prev_revenue = invoice_totals(db, prev_start, prev_end)
        prev_expenses = expense_totals(db, prev_start, prev_end)
        prev_net = round(prev_revenue["revenue"] - prev_expenses["expenses"], 2)
        prev_operating_net = (
            prev_revenue["net_revenue"] - prev_expenses["expenses"]
        ).quantize(Decimal("0.01"))
        prev_margin = _ratio(prev_operating_net, prev_revenue["net_revenue"])
        summary["previous"] = {"from": prev_start.isoformat(), "to": prev_end.isoformat()}
        summary["previous_totals"] = {
            "revenue": prev_revenue["revenue"],
            "net_revenue": prev_revenue["net_revenue"],
            "tax_amount": prev_revenue["tax_amount"],
            "collected": prev_revenue["collected"],
            "expenses": prev_expenses["expenses"],
            "pending_expenses": prev_expenses["pending_expenses"],
            "net": prev_net,
            "operating_net": prev_operating_net,
            "margin": prev_margin,
            "invoice_count": prev_revenue["invoice_count"],
            "expense_count": prev_expenses["expense_count"],
        }
        summary["previous_series"] = daily_series(db, prev_start, prev_end)
        summary["growth"] = {
            "revenue": _pct_change(totals["revenue"], prev_revenue["revenue"]),
            "net_revenue": _pct_change(totals["net_revenue"], prev_revenue["net_revenue"]),
            "expenses": _pct_change(totals["expenses"], prev_expenses["expenses"]),
            "net": _pct_change(totals["net"], prev_net),
            "operating_net": _pct_change(totals["operating_net"], prev_operating_net),
            "margin_delta": round(totals["margin"] - prev_margin, 1),
        }
    else:
        summary["previous"] = None
        summary["previous_totals"] = None
        summary["previous_series"] = None
        summary["growth"] = {
            "revenue": None,
            "net_revenue": None,
            "expenses": None,
            "net": None,
            "operating_net": None,
            "margin_delta": None,
        }

    return summary


def build_monthly_forecast(db: Session, months: int = 6) -> dict[str, Any]:
    """Monthly actuals plus a 30-day projection, in one server computation.

    Replaces the page's six parallel ``/financial-summary`` calls with one
    cacheable response. Buckets carry both bases: ``revenue`` (charged,
    VAT-inclusive, legacy) and ``net_revenue`` (earned, ex-VAT). The
    projection is deliberately transparent — last-30-days daily averages
    with a ±1.96σ band over the daily operating-net spread — and says so
    in ``assumptions`` instead of dressing an average up as a model.
    """
    today = salon_now().date()
    clamped = max(3, min(12, int(months or 6)))
    first_of_month = date(today.year, today.month, 1)
    keys: list[tuple[int, int]] = []
    year, month = first_of_month.year, first_of_month.month
    for _ in range(clamped):
        keys.append((year, month))
        month -= 1
        if month == 0:
            year, month = year - 1, 12
    keys.reverse()

    buckets: list[dict[str, Any]] = []
    for year, month in keys:
        start = date(year, month, 1)
        end = date(year, month, calendar.monthrange(year, month)[1])
        if end >= today:
            end = today
        rev = invoice_totals(db, start, end)
        exp = expense_totals(db, start, end)
        operating_net = (rev["net_revenue"] - exp["expenses"]).quantize(Decimal("0.01"))
        buckets.append(
            {
                "key": f"{year:04d}-{month:02d}",
                "revenue": rev["revenue"],
                "net_revenue": rev["net_revenue"],
                "collected": rev["collected"],
                "expenses": exp["expenses"],
                "pending_expenses": exp["pending_expenses"],
                "operating_net": operating_net,
            }
        )

    window_start = today - timedelta(days=29)
    bases = invoice_totals(db, window_start, today)
    costs = expense_totals(db, window_start, today)
    daily = daily_series(db, window_start, today)
    nets = [Decimal(str(point["net"])) for point in daily]
    if nets:
        mean_net = sum(nets, Decimal("0")) / Decimal(len(nets))
        variance = sum(((n - mean_net) ** 2 for n in nets), Decimal("0")) / Decimal(len(nets))
        std_net = variance.sqrt()
    else:
        std_net = Decimal("0")
    days = Decimal(len(daily) or 1)
    avg_daily_net_revenue = (bases["net_revenue"] / days).quantize(Decimal("0.01"))
    avg_daily_expenses = (costs["expenses"] / days).quantize(Decimal("0.01"))
    avg_daily_operating = avg_daily_net_revenue - avg_daily_expenses
    proj_operating = (avg_daily_operating * 30).quantize(Decimal("0.01"))
    # Spread of a 30-day sum if days were independent: σ·√30. Presented as
    # a ±1.96σ band, the honest 95% corridor around the naive projection.
    band = (Decimal("1.96") * std_net * Decimal(30).sqrt()).quantize(Decimal("0.01"))

    return {
        "months": buckets,
        "basis_days": len(daily),
        "projection_30d": {
            "avg_daily_net_revenue": avg_daily_net_revenue,
            "avg_daily_expenses": avg_daily_expenses,
            "proj_net_revenue": (avg_daily_net_revenue * 30).quantize(Decimal("0.01")),
            "proj_expenses": (avg_daily_expenses * 30).quantize(Decimal("0.01")),
            "proj_operating_net": proj_operating,
            "low": (proj_operating - band).quantize(Decimal("0.01")),
            "high": (proj_operating + band).quantize(Decimal("0.01")),
        },
        "assumptions": {
            "basis": "last_30_days_daily_average",
            "band": "95pct_independent_days",
        },
    }