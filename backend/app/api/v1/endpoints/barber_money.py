"""Barber money surface: stats, earnings summary, commissions, charts, tips.

Mounted by the barber facade (``barber.py``); the money math itself stays
Decimal throughout (see barber_common).
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy import func, or_
from datetime import date, datetime, timedelta
from typing import Any, List, Optional
from decimal import Decimal, ROUND_HALF_UP
import logging

from app.services.websocket import manager

from app.api import deps
from app.models.invoice import Invoice
from app.models.employee import Employee
from app.models.employee_working_hour import EmployeeWorkingHour
from app.models.appointment import Appointment
from app.models.appointment_tip import AppointmentTip
from app.core.booking_status import (
    bump_appointment_version,
    transition_permission_denied,
)
from app.models.appointment_service import AppointmentService
from app.models.customer import Customer, normalize_phone
from app.services.customer_archive_service import find_active_phone_conflict
from app.models.month_closure import MonthClosure
from app.models.salary_advance import SalaryAdvance
from app.models.employee_presence_log import EmployeePresenceLog
from app.core.clock import as_utc_naive, salon_day_bounds_utc, salon_now, utc_now_naive
from app.core.pos import normalize_payment_method
from app.services.loyalty_service import sweep_expired_points
from app.schemas.dashboard import BarberStatsRead
from app.services import report_cache
from pydantic import BaseModel, ConfigDict
from app.api.v1.endpoints.barber_common import (
    _day_start,
    _dec,
    _money,
    _rate_decimal,
    _commission,
    _period_bounds,
    _PAYMENT_BUCKETS,
    TipPayload,
    _resolve_barber_id,
    _get_barber,
    _assert_appointment_access,
    _tip_total,
)
router = APIRouter()
logger = logging.getLogger(__name__)

@router.get("/stats", response_model=BarberStatsRead)
def get_barber_stats(
    request: Request,
    response: Response,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
    period: str = "today" # today, week, month
) -> Any:
    """
    Get detailed financial and performance stats for the barber.
    """
    if current_user.role != "barber" and current_user.role not in ["admin", "owner", "manager"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    # Get barber profile from Employee table
    barber_id = current_user.barber_id or current_user.employee_id
    if not barber_id:
        raise HTTPException(status_code=404, detail="Barber profile not found")

    barber = db.query(Employee).filter(Employee.id == barber_id).first()
    if not barber:
        raise HTTPException(status_code=404, detail="Barber profile not found")

    cache_key = report_cache.make_key(
        "barber-stats", barber.id, period, salon_now().date().isoformat()
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        response.headers["ETag"] = report_cache.etag_for(cached)
        return cached

    today = salon_now().date()

    # 1. Total Services Count (using appointment_date instead of start_at)
    # Note: also counting 'ready_for_payment' as completed from barber's perspective
    service_count = db.query(func.count(Appointment.id)).filter(
        Appointment.barber_id == barber.id,
        Appointment.status.in_(["completed", "ready_for_payment"]),
        Appointment.appointment_date == today
    ).scalar() or 0

    # 2. Distinct customers served today.
    #
    # This was `service_count` again under a second name, so the dashboard
    # showed the same figure twice with two different captions. A barber who
    # served 4 appointments to 3 people was told "3 services, 3 customers".
    distinct_customers = db.query(
        func.count(func.distinct(Appointment.customer_id))
    ).filter(
        Appointment.barber_id == barber.id,
        Appointment.status.in_(["completed", "ready_for_payment"]),
        Appointment.appointment_date == today,
        Appointment.customer_id.isnot(None),
    ).scalar() or 0

    # 3. Commissions (Calculated from Invoices linked to this barber)
    #
    # `is_draft` is filtered here: a draft is a POS basket that was never paid
    # for, and counting it as sales would report commission the barber has not
    # earned. `earnings-summary` has always filtered it; this endpoint did not,
    # so the two disagreed whenever a draft was open.
    total_sales = db.query(func.sum(Invoice.subtotal_amount)).filter(
        Invoice.barber_id == barber.id,
        Invoice.is_draft == False,  # noqa: E712 — SQL, not Python
        Invoice.is_voided == False,  # noqa: E712 — SQL, not Python
        Invoice.created_at >= _day_start(today),
        Invoice.created_at < _day_start(today + timedelta(days=1)),
    ).scalar() or 0

    rate = _rate_decimal(barber)
    total_commission = _commission(total_sales, rate)

    # 4. Advances actually received and not yet deducted from a payroll run.
    #
    # This was hard-coded to `0.0` with the comment "Mock value for now", which
    # made `net_due` equal the gross commission unconditionally: a barber who
    # had taken an advance was shown money they did not have coming.
    # `SalaryAdvance` already carries `employee_id` and `is_deducted`, and is
    # indexed on both, so the data to answer this has always been there.
    # Remaining (not original) balance: a partially recovered advance still
    # owes only what no payslip has taken back yet.
    total_advances = db.query(
        func.sum(SalaryAdvance.amount - func.coalesce(SalaryAdvance.settled_amount, 0))
    ).filter(
        SalaryAdvance.employee_id == barber.id,
        SalaryAdvance.is_deducted == False,  # noqa: E712
    ).scalar() or 0

    # Presence today, from the latest punch. The dashboard badge used to be a
    # constant "shift active" string whatever the barber had done; the latest
    # presence log is the fact the badge should render. `in`/`break_end` (and
    # the legacy present/checked_in spellings cashier-summary counts) mean
    # checked in; `break` is on a break; `out` is checked out; no log today
    # means not punched in yet -- three different facts, kept distinct.
    latest_presence = (
        db.query(EmployeePresenceLog)
        .filter(
            EmployeePresenceLog.employee_id == barber.id,
            EmployeePresenceLog.created_at >= _day_start(today),
            EmployeePresenceLog.created_at < _day_start(today + timedelta(days=1)),
        )
        .order_by(EmployeePresenceLog.created_at.desc(), EmployeePresenceLog.id.desc())
        .first()
    )
    presence_status = str(latest_presence.status).strip().lower() if latest_presence else None
    is_checked_in = presence_status in {"in", "break_end", "present", "checked_in", "active"}

    payload = {
        "services_today": service_count,
        "total_customers": distinct_customers,
        # `_rate_decimal`, not `barber.commission_rate or 15`: a configured 0%
        # is a real setting, and the old `or` answered 15 for it — the same
        # fallback `earnings-summary` had already stopped using.
        "commission_rate": f"{_rate_decimal(barber) * 100:.0f}%",
        "earned_commission": _money(total_commission),
        "received_advances": _money(total_advances),
        "net_due": _money(_dec(total_commission) - _dec(total_advances)),
        "presence_status": presence_status,
        "is_checked_in": is_checked_in,
        "last_presence_at": latest_presence.created_at.isoformat()
        if latest_presence and latest_presence.created_at
        else None,
        "commitment": {
            "absence_days": 0,
            "late_hours": 0
        }
    }
    report_cache.set(cache_key, payload, ttl_seconds=10)
    response.headers["ETag"] = report_cache.etag_for(payload)
    return payload




@router.get("/performance")
def get_barber_performance(
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
    days: int = Query(7, ge=1, le=365, description="Window size, capped at a year"),
) -> Any:
    """Daily service count and revenue for the charts.

    ## What this used to do

    It loaded **every** completed appointment in the window with `.all()` and
    then grouped them in Python:

        appointments = db.query(Appointment).filter(...).all()   # unbounded
        for apt in appointments:                                # O(rows) in Python
            daily_data[str(apt.appointment_date)]["revenue"] += ...

    A week with 100 appointments hydrated 100 ORM objects to produce seven
    numbers, and the window itself was unbounded: `?days=100000` returned 100,000
    rows from a single request.

    It is now a single `GROUP BY` in SQL — the same shape
    `get_barber_earnings_chart` already used 500 lines below in this file — and
    `days` is capped.
    """
    # Keep the old contract for managers browsing the dashboard: they have no
    # employee id of their own, so they get an empty chart rather than a 404.
    # `_get_barber` would raise 404 here.
    barber_id = _resolve_barber_id(current_user)
    if not barber_id:
        return {"data": []}

    today = salon_now().date()
    start_date = today - timedelta(days=days - 1)

    rows = (
        db.query(
            Appointment.appointment_date.label("d"),
            func.count(Appointment.id).label("services"),
            func.coalesce(func.sum(Appointment.total_estimated_price), 0).label("revenue"),
        )
        .filter(
            Appointment.barber_id == barber_id,
            Appointment.appointment_date >= start_date,
            Appointment.appointment_date <= today,
            Appointment.status.in_(["completed", "ready_for_payment"]),
        )
        .group_by(Appointment.appointment_date)
        .all()
    )

    by_date = {
        str(r.d): {"services": int(r.services or 0), "revenue": _money(r.revenue)}
        for r in rows
    }

    # Zero-fill in Python, which is cheap: this loop is bounded by `days` and
    # touches no database.
    data = []
    for offset in range(days):
        key = str(start_date + timedelta(days=offset))
        entry = by_date.get(key)
        data.append(
            {"date": key, "services": entry["services"], "revenue": entry["revenue"]}
            if entry
            else {"date": key, "services": 0, "revenue": 0}
        )

    return {"data": data}




@router.get("/earnings-summary")
def get_barber_earnings_summary(
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Summary of the barber's earnings.

    ## What was wrong here

    Four separate defects, all in one function:

    1. `Decimal * float` -> **HTTP 500** as soon as the barber had any sale
       that day (verified against a live instance).
    2. `today`/`week`/`month` were cumulative-to-date sums with no upper
       bound, so they were nested supersets of one another rather than three
       distinct periods.
    3. `"pending"` was a literal copy of the `month` expression — two of the
       four cards on `/barber/earnings` always rendered the same number.
    4. `cash`/`card`/`transfer` were `* 0.7` / `* 0.2` / `* 0.1`. Invented
       figures, presented as a real payment breakdown.
    """
    barber_id = _get_barber(db, current_user)
    barber = db.query(Employee).filter(Employee.id == barber_id).first()
    rate = _rate_decimal(barber)

    today = salon_now().date()

    def _sales(start: date, end: date) -> Decimal:
        """Sum of non-draft invoices in the closed window `[start, end)`.

        Voided invoices are excluded: `invoices.is_voided` now means exactly
        "this invoice was cancelled on its own", and a cancelled invoice earns
        no commission and must not inflate the day, the week or the month.
        """
        return _dec(
            db.query(func.sum(Invoice.subtotal_amount))
            .filter(
                Invoice.barber_id == barber_id,
                Invoice.is_draft == False,  # noqa: E712 — SQL, not Python
                Invoice.is_voided == False,  # noqa: E712 — SQL, not Python
                Invoice.created_at >= _day_start(start),
                Invoice.created_at < _day_start(end),
            )
            .scalar()
        )

    today_start, today_end = _period_bounds(today, "today")
    week_start, week_end = _period_bounds(today, "week")
    month_start, month_end = _period_bounds(today, "month")

    today_sales = _sales(today_start, today_end)
    week_sales = _sales(week_start, week_end)
    month_sales = _sales(month_start, month_end)

    # `pending` used to be a duplicate of `month`. It now means: commission
    # earned this month that the shop has not settled yet.
    #
    # Two things decide that, and neither of them is a plain invoice row any
    # more:
    #   * a voided invoice (`invoices.is_voided`) is never owed anything;
    #   * a month locked in the archive (`month_closures`) has been finalised,
    #     so its invoices are settled and no longer pending.
    # The month lock used to be marked by setting `invoices.is_voided` on every
    # row of that month, so `is_voided == False` meant "neither locked nor
    # voided". The lock now lives in its own table, so the pending figure has
    # to ask that table — reading the invoice rows alone would count a locked
    # month as still owed.
    live_month_sales = _dec(
        db.query(func.sum(Invoice.subtotal_amount))
        .filter(
            Invoice.barber_id == barber_id,
            Invoice.is_draft == False,  # noqa: E712
            Invoice.is_voided == False,  # noqa: E712
            Invoice.created_at >= _day_start(month_start),
            Invoice.created_at < _day_start(month_end),
        )
        .scalar()
    )
    locked_months = {
        (row.year, row.month)
        for row in db.query(MonthClosure.year, MonthClosure.month).all()
    }
    pending_sales = (
        Decimal("0") if (today.year, today.month) in locked_months else live_month_sales
    )

    # ── Real payment breakdown ────────────────────────────────────────────
    #
    # Grouped in SQL rather than multiplied by fixed ratios. Anything the
    # canonical vocabulary does not recognise is accumulated separately instead
    # of being silently folded into `cash`, so the buckets always add up to the
    # day's real total.
    buckets: dict[str, Decimal] = {"cash": Decimal("0"), "card": Decimal("0"), "transfer": Decimal("0")}
    unclassified = Decimal("0")
    rows = (
        db.query(Invoice.payment_method, func.sum(Invoice.subtotal_amount))
        .filter(
            Invoice.barber_id == barber_id,
            Invoice.is_draft == False,  # noqa: E712
            Invoice.is_voided == False,  # noqa: E712
            Invoice.created_at >= _day_start(today_start),
            Invoice.created_at < _day_start(today_end),
        )
        .group_by(Invoice.payment_method)
        .all()
    )
    for method, total in rows:
        amount = _dec(total)
        try:
            bucket = _PAYMENT_BUCKETS[normalize_payment_method(method)]
        except ValueError:
            unclassified += amount
            continue
        buckets[bucket] += amount

    # ── Tips ───────────────────────────────────────────────────────────────
    # From `appointment_tips`, the same closed windows the commission uses,
    # so a tip total can never disagree with the period it is labelled with.
    tips_today = _tip_total(db, barber_id, today_start, today_end)
    tips_week = _tip_total(db, barber_id, week_start, week_end)
    tips_month = _tip_total(db, barber_id, month_start, month_end)

    return {
        "today": _money(_commission(today_sales, rate)),
        "week": _money(_commission(week_sales, rate)),
        "month": _money(_commission(month_sales, rate)),
        "pending": _money(_commission(pending_sales, rate)),
        "cash": _money(buckets["cash"]),
        "card": _money(buckets["card"]),
        "transfer": _money(buckets["transfer"]),
        # Surfaced rather than discarded, so a method outside the vocabulary
        # shows up as its own figure instead of vanishing from the total.
        "other": _money(unclassified),
        "tips_today": _money(tips_today),
        "tips_week": _money(tips_week),
        "tips_month": _money(tips_month),
        "total_sales": _money(month_sales),
        "commission_rate": f"{rate * 100:.0f}%",
    }




@router.get("/commissions")
def get_barber_commissions(
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
    period: str = "week",
    limit: int = Query(200, ge=1, le=500),
) -> Any:
    """Commission list for the barber over a period."""
    barber_id = _get_barber(db, current_user)
    barber = db.query(Employee).filter(Employee.id == barber_id).first()
    rate = _rate_decimal(barber)

    # Same closed-window helper as `earnings-summary`, so a commission row can
    # never sum to more than the figure the summary reports for the same period.
    start, end = _period_bounds(salon_now().date(), period)

    # Which months the archive has finalised. A row from a locked month is
    # settled — it rode a payslip already — and the list used to render it
    # "مدفوع" (paid at the till), which is true but answers the wrong
    # question: the barber asks "did I receive it?".
    locked_months = {
        (row.year, row.month)
        for row in db.query(MonthClosure.year, MonthClosure.month).all()
    }

    invoices = db.query(Invoice).options(
        selectinload(Invoice.items),
        joinedload(Invoice.customer),
    ).filter(
        Invoice.barber_id == barber_id,
        Invoice.created_at >= _day_start(start),
        Invoice.created_at < _day_start(end),
        Invoice.is_draft == False,  # noqa: E712
    ).order_by(Invoice.created_at.desc()).limit(limit).all()

    items = []
    for inv in invoices:
        item_names = []
        for it in (inv.items or []):
            name = getattr(it, "service_name", None)
            if name:
                item_names.append(name)
        customer = getattr(inv, "customer", None)
        customer_name = (
            f"{customer.first_name} {(customer.last_name or '')}".strip()
            if customer is not None else "عميل نقدي"
        )
        items.append({
            "id": inv.id,
            "invoice_no": inv.invoice_no or f"#{inv.id}",
            "date": str(inv.created_at.date()) if inv.created_at else str(start),
            "amount": _money(inv.subtotal_amount),
            # Decimal throughout, so this row's commission can be summed
            # against the summary's figure without a rounding drift. A voided
            # invoice is listed for the record but earns nothing, so it must
            # not add commission the summary does not report.
            "commission": _money(
                Decimal("0")
                if inv.is_voided
                else _commission(inv.subtotal_amount, rate)
            ),
            "customer_name": customer_name,
            "service_name": ", ".join(item_names[:2]) or "خدمة",
            # The customer paid at the till when the invoice was issued, so an
            # issued invoice is paid. `is_voided` now means the invoice was
            # voided on its own — which is the opposite of paid.
            "paid": not bool(inv.is_voided),
            "voided": bool(inv.is_voided),
            # True when the month this row belongs to has been closed and its
            # commission was carried into payroll, i.e. the barber actually
            # received it. Distinct from "paid", which only means the till
            # collected the money.
            "settled": bool(
                not inv.is_voided
                and inv.created_at is not None
                and (inv.created_at.year, inv.created_at.month) in locked_months
            ),
        })
    return items




@router.get("/earnings-chart")
def get_barber_earnings_chart(
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
    period: str = "week",
) -> Any:
    """Daily revenue for charts (plain array)."""
    barber_id = _get_barber(db, current_user)
    # `today` used to fall through to the `else` branch and return 365 points,
    # so the chart titled "اليوم" on /barber/earnings drew a year-long series
    # under a one-day label. Each period now gets its own window, matching the
    # windows `earnings-summary` and `/commissions` already use.
    if period == "today":
        days = 1
    elif period == "week":
        days = 7
    elif period == "month":
        days = 30
    elif period == "year":
        days = 365
    else:
        days = 7
    start = salon_now().date() - timedelta(days=days - 1)

    _, chart_end = salon_day_bounds_utc(salon_now().date())
    raw = (
        db.query(Invoice.created_at, Invoice.subtotal_amount)
        .filter(
            Invoice.barber_id == barber_id,
            Invoice.created_at >= _day_start(start),
            Invoice.created_at <= chart_end,
            Invoice.is_draft == False,
            Invoice.is_voided == False,
        )
        .all()
    )
    from app.core.clock import utc_to_salon_naive

    by_day: dict[str, float] = {}
    for created_at, subtotal in raw:
        if created_at is None:
            continue
        key = utc_to_salon_naive(created_at).date().isoformat()
        by_day[key] = by_day.get(key, 0.0) + float(subtotal or 0)

    data = []
    for i in range(days):
        day = start + timedelta(days=i)
        data.append({"date": str(day), "revenue": by_day.get(str(day), 0)})
    return data




@router.post("/appointments/{appointment_id}/tip")
def add_appointment_tip(
    appointment_id: int,
    payload: TipPayload,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """
    Record — or correct — the tip for an appointment.

    Upsert, not append: one row per appointment, so a double tap or a dialog
    re-submitted after a timeout updates the amount instead of recording a
    second tip. The old implementation appended a text line to
    `appointment.notes`, which was unqueryable, unreportable, and polluted the
    field every board renders (queue, schedule, reception). Historical note
    lines are left in place; only new writes move to the table.
    """
    appointment = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="الموعد غير موجود")
    _assert_appointment_access(appointment, current_user)
    amount = max(0.0, float(payload.amount or 0))

    tip = (
        db.query(AppointmentTip)
        .filter(AppointmentTip.appointment_id == appointment_id)
        .first()
    )
    if tip is None:
        if not appointment.barber_id:
            raise HTTPException(
                status_code=409,
                detail="لا يمكن تسجيل بقشيش لحجز غير مسند إلى حلاق",
            )
        tip = AppointmentTip(
            appointment_id=appointment_id,
            employee_id=appointment.barber_id,
        )
        db.add(tip)
    tip.amount = amount
    tip.recorded_by_user_id = current_user.id
    db.commit()
    return {"message": "تم تسجيل البقشيش", "tip": amount}




@router.get("/appointments/{appointment_id}/tip")
def read_appointment_tip(
    appointment_id: int,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """The tip already recorded for an appointment (0 when none)."""
    appointment = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="الموعد غير موجود")
    _assert_appointment_access(appointment, current_user)
    tip = (
        db.query(AppointmentTip)
        .filter(AppointmentTip.appointment_id == appointment_id)
        .first()
    )
    return {"tip": _money(tip.amount if tip else 0)}
