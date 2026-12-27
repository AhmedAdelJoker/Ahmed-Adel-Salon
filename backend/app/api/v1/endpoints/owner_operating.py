"""`GET /owner/operating-summary` -- the cockpit data behind `/owner`.

Why one endpoint and not three
------------------------------
The cockpit needs a daily series for the sparkline, a ranking of staff, a
ranking of services, and the state of the trading day. Four separate requests
would be four chances to partially fail, and a partially failed dashboard is
worse than a broken one: the revenue chart renders while the staff table shows
"no data", and the reader has no way to tell that one of them failed rather than
one of them being empty.

So it is one request, and every section degrades together. A section that cannot
be computed is `null`, never a zero and never a placeholder -- the same rule the
occupancy fix established. An empty staff ranking and an unavailable one are
different facts.

Deduplication decisions worth stating, because they affect every number here:

  - Drafts and voids are excluded. `is_draft` invoices are not money, and
    `is_voided` is the void flag (set when an approved adjustment voids the
    invoice) -- the same revenue vocabulary `financial_summary.invoice_scope`
    owns. This endpoint previously filtered drafts only, so a voided invoice
    counted here while every financial report excluded it.
  - Revenue is attributed to `invoices.created_at`, the day the invoice was
    raised. Cash-basis reporting would use a payment timestamp; that is a
    different and equally defensible number, but mixing the two within one panel
    is not.
  - Service revenue comes from `invoice_items.total_price`, so a line that is
    product-only does not inflate the service ranking.

`day_status` describes the salon as it is right now. An open shift past the
working day is reported here as well as in `/owner/alerts`, because "what needs
you" and "what state is the business in" are different questions that happen to
share one row.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import case, func
from sqlalchemy.orm import Session

from app.api.deps import ensure_page_access, require_owner_manager_or_accountant
from app.core.rate_limit import rate_limit
from app.db.session import get_db
from app.models.appointment import Appointment
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.pos_shift import PosShift
from app.models.user import User

from app.core.clock import as_utc_naive, salon_now, salon_day_bounds_utc, to_salon_wallclock
from app.schemas.dashboard import OperatingSummaryRead
from app.services import report_cache
from app.services.financial_summary import invoice_scope

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/owner", tags=["Owner Reports"])

# Long enough for a weekday cycle to be visible, short enough that each bar is
# readable in a cockpit-width sparkline.
DEFAULT_SERIES_DAYS = 14
# How long an open shift is tolerated before it is called out as overdue.
SHIFT_OVERDUE_HOURS = 12

# Drafts are not money, and neither are voids (`is_voided` is the void flag).
# The filter itself lives in `financial_summary.invoice_scope` -- the one
# money vocabulary every report shares -- so the cockpit and the KPIs above
# it cannot disagree about what counts as revenue.


def _num(value: Any) -> float:
    return float(value or 0)


def _with_etag(request: Request, response: Response, payload: dict[str, Any]):
    """Return `payload` with an ETag, or 304 when the client already has it.

    The header used to be attached and never read. A 304 is only sent to a
    client that opted in with `If-None-Match`; the React app never sends it, so
    its axios layer cannot receive one (a browser's own HTTP cache handles
    conditional requests transparently when it adds the header itself).
    """
    etag = report_cache.etag_for(payload)
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag})
    response.headers["ETag"] = etag
    return payload


def _day_key(moment: datetime) -> date:
    """The salon-local calendar day a timestamp belongs to.

    `created_at` is stored in UTC. Filing a 23:30 UTC invoice under the UTC date
    puts it on the wrong day for a salon that closes at midnight, and the error
    is invisible in the total because the total does not care which day a
    payment landed on. A naive stored stamp *is* UTC by the storage
    convention, so it must go through `to_salon_wallclock` (which re-attaches
    UTC before converting); `to_salon` alone passes naive values through
    unchanged and files them under the UTC date.
    """
    wall = to_salon_wallclock(moment)
    return (wall or moment).date()


def _daily_series(db: Session, today: date, days: int) -> list[dict[str, Any]]:
    """Revenue and appointment count per day, oldest first.

    Built from the raw rows rather than a SQL `GROUP BY` on a date expression,
    because SQLite and PostgreSQL disagree about how to truncate a timezone-aware
    timestamp to a day and that disagreement is invisible in tests that only ever
    run on SQLite. The row count here is bounded by the invoices in the window,
    not by the size of the table.
    """
    start_day = today - timedelta(days=days - 1)
    # UTC bound of the salon day the window starts on. Comparing a naive
    # local midnight against the UTC `created_at` column shifted the window
    # by the salon offset and dropped the first hours of the first day.
    since = salon_day_bounds_utc(start_day)[0]

    revenue_by_day: dict[date, float] = {}
    rollup_days: set[date] = set()

    # Closed days may be served from the daily rollup (computed once, refreshed
    # by the scheduler) instead of re-scanning every invoice row in the window
    # on each cockpit poll. The rollup uses the same revenue scope (non-draft,
    # non-void, salon day), so the series agrees with the live computation.
    #
    # Read-only on purpose: this is a GET, and the previous call into
    # `list_daily_rollups` backfilled missing days with upserts and commits --
    # up to 13 writes per first poll, on the request path, with lock contention
    # on SQLite. A row is used only when it is at least as new as that day's
    # latest money write; a missing or stale day falls through to the live scan
    # below and is simply not persisted. Today is still trading, so it is
    # never served from a row. Any rollup failure falls back to live.
    try:
        from app.models.daily_rollup import DailyRollup
        from app.services.daily_rollup import _latest_money_write_by_day

        closed_end = today - timedelta(days=1)
        if closed_end >= start_day:
            latest_writes = _latest_money_write_by_day(db, start_day, closed_end)
            stored = (
                db.query(DailyRollup)
                .filter(
                    DailyRollup.rollup_date >= start_day,
                    DailyRollup.rollup_date <= closed_end,
                )
                .all()
            )
            for row in stored:
                # Postgres returns timestamptz (aware), SQLite naive; the
                # write stamps are normalized naive-UTC. Compare in one
                # convention or the whole block falls back to live on PG.
                generated = (
                    as_utc_naive(row.generated_at) if row.generated_at is not None else None
                )
                newest_write = latest_writes.get(row.rollup_date)
                if generated is not None and (
                    newest_write is None or generated >= newest_write
                ):
                    revenue_by_day[row.rollup_date] = _num(row.total_sales)
                    rollup_days.add(row.rollup_date)
    except Exception:
        logger.exception("operating-summary: daily rollup unavailable, live scan")
        revenue_by_day = {}
        rollup_days = set()

    # Live rows fill every day the rollup could not vouch for -- including
    # today, which is still trading. Days already served from a fresh rollup
    # are skipped so the two sources never double-count.
    invoices = invoice_scope(
        db.query(Invoice.created_at, Invoice.total_amount), since
    ).all()
    for created_at, total in invoices:
        key = _day_key(created_at)
        if key in rollup_days:
            continue
        revenue_by_day[key] = revenue_by_day.get(key, 0.0) + _num(total)

    # Counted in SQL, and bounded above by today: loading every appointment
    # date in the window (and every future booking after it) into Python
    # made the series cost grow with the booking book instead of the window.
    appt_rows = (
        db.query(Appointment.appointment_date, func.count(Appointment.id))
        .filter(
            Appointment.appointment_date >= start_day,
            Appointment.appointment_date <= today,
        )
        .group_by(Appointment.appointment_date)
        .all()
    )
    appointments_by_day: dict[date, int] = {
        (d.date() if isinstance(d, datetime) else d): int(cnt or 0)
        for d, cnt in appt_rows
        if d is not None
    }

    series = []
    for offset in range(days):
        day = today - timedelta(days=days - 1 - offset)
        revenue = revenue_by_day.get(day, 0.0)
        series.append(
            {
                "date": day.isoformat(),
                "revenue": round(revenue, 2),
                "appointments": appointments_by_day.get(day, 0),
                "is_today": day == today,
            }
        )
    return series


def _previous_window_average(series: list[dict[str, Any]]) -> float | None:
    """Mean revenue over the days before today.

    Null when there is no history, so the comparison reads "no comparison
    available" instead of "today is up 100%". A baseline of zero makes every
    first day look like a triumph, which is the `_trend(0, x)` mistake in a
    different place.
    """
    history = [row for row in series if not row["is_today"]]
    if not history:
        return None
    return round(sum(row["revenue"] for row in history) / len(history), 2)


def _top_barbers(db: Session, since: datetime, limit: int) -> list[dict[str, Any]] | None:
    rows = invoice_scope(
        db.query(
            Employee.id,
            Employee.full_name,
            func.count(Invoice.id),
            func.sum(Invoice.total_amount),
        ).join(Invoice, Invoice.barber_id == Employee.id),
        since,
    ).group_by(Employee.id, Employee.full_name).order_by(func.sum(Invoice.total_amount).desc()).limit(limit).all()

    if not rows:
        # No revenue in the window is a real, reportable state -- an empty
        # ranking, not an unavailable one.
        return []

    return [
        {
            "id": employee_id,
            "name": name,
            "invoices": int(invoice_count or 0),
            "revenue": round(_num(revenue), 2),
        }
        for employee_id, name, invoice_count, revenue in rows
    ]


def _top_services(db: Session, since: datetime, limit: int) -> list[dict[str, Any]] | None:
    rows = invoice_scope(
        db.query(
            InvoiceItem.service_name,
            func.count(InvoiceItem.id),
            func.sum(InvoiceItem.total_price),
        ).join(Invoice, Invoice.id == InvoiceItem.invoice_id),
        since,
    ).group_by(InvoiceItem.service_name).order_by(func.sum(InvoiceItem.total_price).desc()).limit(limit).all()

    if not rows:
        return []

    return [
        {
            "name": name,
            "count": int(item_count or 0),
            "revenue": round(_num(revenue), 2),
        }
        for name, item_count, revenue in rows
    ]


def _day_status(db: Session, now: datetime) -> dict[str, Any]:
    """Is the salon trading, and since when.

    `open_shift` is null when nothing is open, which is different from an open
    shift with no money in it.
    """
    open_shift = (
        db.query(PosShift)
        .filter(PosShift.status == "open")
        .order_by(PosShift.opened_at.desc())
        .first()
    )

    last_closed = (
        db.query(PosShift)
        .filter(PosShift.status == "closed")
        .order_by(PosShift.closed_at.desc())
        .first()
    )

    shift: dict[str, Any] | None = None
    if open_shift is not None:
        # `opened_at` is stored UTC (SQLite `CURRENT_TIMESTAMP` / PG
        # timestamptz); `now` is salon wall-clock. Converting the stored
        # stamp to salon wall-clock first is what makes the subtraction
        # honest -- treating the naive UTC value as salon time inflated
        # hours_open by the full UTC offset.
        opened = to_salon_wallclock(open_shift.opened_at)
        hours_open = (
            round((now - opened).total_seconds() / 3600, 1)
            if opened
            else None
        )
        shift = {
            "id": open_shift.id,
            "user_id": open_shift.user_id,
            "opening_cash": _num(open_shift.opening_cash),
            "opened_at": open_shift.opened_at.isoformat()
            if open_shift.opened_at
            else None,
            "hours_open": hours_open,
            # An open shift this long is a cash discrepancy waiting to be argued
            # about, and it is also in /owner/alerts. Both are correct: this is
            # the state of the business, that is what needs a decision.
            "overdue": hours_open is not None and hours_open > SHIFT_OVERDUE_HOURS,
        }

    return {
        "now": now.isoformat(),
        "is_open": open_shift is not None,
        "open_shift": shift,
        "last_closed_at": last_closed.closed_at.isoformat()
        if last_closed and last_closed.closed_at
        else None,
        # Not `_num`: an uncounted drawer is unknown, not zero cash. The
        # frontend hides the chip for null and would have printed "0 ج.م".
        "last_closing_cash": float(last_closed.actual_closing_cash)
        if last_closed is not None and last_closed.actual_closing_cash is not None
        else None,
    }


@router.get(
    "/operating-summary",
    response_model=OperatingSummaryRead,
    # Same reasoning as `/owner/dashboard-stats`: an expensive aggregate polled
    # by every cockpit screen gets a light per-client quota, far above real use.
    dependencies=[
        Depends(rate_limit("owner-operating-summary", max_requests=60, window_seconds=60))
    ],
)
def operating_summary(
    request: Request,
    response: Response,
    days: int = Query(DEFAULT_SERIES_DAYS, ge=7, le=90),
    limit: int = Query(5, ge=1, le=20),
    db: Session = Depends(get_db),
    # `require_owner_manager_or_accountant` returns the authenticated `User`, not an
    # `Employee`; the annotation used to name the wrong model.
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Daily series, staff and service rankings, and the state of the day.

    Sections are computed independently and each may be null. A failure in one
    does not blank the others, and none of them substitutes a number for a
    section it could not build.
    """
    # A per-user revocation of `/owner` must stop this read too, not only the
    # React route (see owner.py for the same guard).
    ensure_page_access(current_user, "/owner")

    now = salon_now()
    today = now.date()

    cache_key = report_cache.make_key(
        "owner-operating-summary", days, limit, today.isoformat()
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        return _with_etag(request, response, cached)
    start_day = today - timedelta(days=days - 1)
    since = salon_day_bounds_utc(start_day)[0]

    daily: list[dict[str, Any]] | None = None
    baseline: float | None = None
    barbers: list[dict[str, Any]] | None = None
    services: list[dict[str, Any]] | None = None
    status: dict[str, Any] | None = None

    # Each section degrades on its own so a single failure does not blank the
    # cockpit, but the exception is logged rather than discarded. A bare
    # `except Exception: pass` around a section makes the section look like data
    # rather than like a failure, and costs an hour to debug the next time.
    try:
        daily = _daily_series(db, today, days)
        baseline = _previous_window_average(daily)
    except Exception:
        logger.exception("operating-summary: daily series unavailable")
        daily = None

    # Every appointment in the window, split by whether it was cancelled. A high
    # rate is the one that needs a decision, so do not hide it behind the KPI
    # trend numbers.
    try:
        # Bounded above by today: future bookings are not cancellations yet,
        # and counting them in the denominator deflated the rate by however
        # far ahead the book happened to be filled. Counted in SQL for the
        # same reason as the daily series above.
        total_appts, cancelled_count = (
            db.query(
                func.count(Appointment.id),
                func.coalesce(
                    func.sum(
                        case(
                            (Appointment.status.in_(("cancelled", "auto_cancelled")), 1),
                            else_=0,
                        )
                    ),
                    0,
                ),
            )
            .filter(
                Appointment.appointment_date >= start_day,
                Appointment.appointment_date <= today,
            )
            .one()
        )
        total_appts = int(total_appts or 0)
        cancelled_count = int(cancelled_count or 0)
        cancellations: dict[str, Any] | None = {
            "count": cancelled_count,
            "total": total_appts,
            "rate": round((cancelled_count / total_appts) * 100, 1)
            if total_appts > 0
            else None,
        }
    except Exception:
        logger.exception("operating-summary: cancellation stats unavailable")
        cancellations = None

    try:
        barbers = _top_barbers(db, since, limit)
    except Exception:
        logger.exception("operating-summary: staff ranking unavailable")
        barbers = None

    try:
        services = _top_services(db, since, limit)
    except Exception:
        logger.exception("operating-summary: service ranking unavailable")
        services = None

    try:
        status = _day_status(db, now)
    except Exception:
        logger.exception("operating-summary: day status unavailable")
        status = None

    payload = {
        "daily": daily,
        "previous_window_average": baseline,
        "top_barbers": barbers,
        "top_services": services,
        "day_status": status,
        "cancellations": cancellations,
        "generated_at": now.isoformat(),
    }
    # 50s against the page's 60s poll: write-through invalidation on money
    # commits clears the entry the moment a sale lands, so the TTL only
    # bounds misses the listeners cannot see, and a cache that expires
    # before the next poll protects nothing.
    report_cache.set(cache_key, payload, ttl_seconds=50)
    return _with_etag(request, response, payload)