"""Owner cockpit statistics: one pure computation behind `/owner/dashboard-stats`.

This logic used to live inside the endpoint function (~400 lines between
validation, caching and nine separate aggregates), which made it
impossible to unit-test a figure without booting HTTP and easy to break
one section while editing another. The router now validates input, owns
the short-TTL cache, and delegates here; this module owns the numbers.

Rules that must survive any refactor (each was a production bug once):

  - One money vocabulary: revenue is `financial_summary.invoice_scope`
    (no drafts, no voids) over salon-day bounds; expenses are
    `expense_scope` (approved only). The cockpit, the financial reports
    and the accountant centre must never disagree about what counts.
  - A figure that could not be computed is `None`, never 0 and never a
    plausible-looking stand-in. "Unknown" and "zero" render differently
    and mean different things.
  - A trend with no measurable previous window is `None`, not +100%.
"""

from __future__ import annotations

import calendar as _calendar
import logging
from datetime import date, timedelta
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.booking_status import holds_barber_time
from app.core.clock import salon_day_bounds_utc, salon_now, utc_to_salon_naive
from app.core.employee_rules import SERVICE_PROVIDER_JOB_TITLES
from app.core.working_hours import day_key as working_day_key
from app.core.working_hours import normalize_working_hours, window_minutes
from app.models.appointment import Appointment
from app.models.business_settings import BusinessSettings
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.employee_working_hour import EmployeeWorkingHour
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.invoice_payment import InvoicePayment
from app.services.financial_summary import expense_scope, invoice_scope, money_bounds

logger = logging.getLogger(__name__)


def occupancy_for_window(
    db: Session,
    start_day: date,
    end_day: date,
    appointments_count: int,
    employee_id: int | None = None,
) -> int | None:
    """Booked appointments against real scheduled capacity.

    Capacity is one slot per worked hour, summed over each provider's actual
    `employee_working_hours` for the weekdays in the window. An employee who
    has any working-hour rows is off on weekdays without one; an employee
    with no rows at all falls back to the salon's configured hours (incl.
    per-date holiday overrides). This replaces the flat
    `providers × 8 slots × days` assumption, which counted Fridays off and
    part-timers as full days.

    `None` when capacity cannot be established (no providers but bookings
    exist, or no worked hours at all in the window); 0 appointments against
    any capacity is a real 0.
    """
    provider_q = db.query(Employee.id).filter(
        Employee.job_title.in_(list(SERVICE_PROVIDER_JOB_TITLES)),
        Employee.status == "active",
        Employee.is_active == True,  # noqa: E712 -- SQL, not Python
    )
    if employee_id:
        provider_q = provider_q.filter(Employee.id == employee_id)
    provider_ids = [row[0] for row in provider_q.all()]
    if not provider_ids:
        return 0 if appointments_count == 0 else None

    minutes_by_emp_day: dict[tuple[int, int], int] = {}
    employees_with_rows: set[int] = set()
    hour_rows = (
        db.query(EmployeeWorkingHour)
        .filter(EmployeeWorkingHour.employee_id.in_(provider_ids))
        .all()
    )
    for row in hour_rows:
        employees_with_rows.add(row.employee_id)
        if not row.is_active:
            continue
        start_m = row.start_time.hour * 60 + row.start_time.minute
        end_m = row.end_time.hour * 60 + row.end_time.minute
        diff = end_m - start_m
        if diff < 0:
            diff += 24 * 60
        minutes_by_emp_day[(row.employee_id, row.day_of_week)] = diff

    try:
        settings_row = db.query(BusinessSettings).first()
        shop_hours = normalize_working_hours(
            settings_row.working_hours if settings_row else None
        )
    except Exception:
        shop_hours = normalize_working_hours(None)
    holidays = shop_hours.get("holidays") or {}

    capacity_slots = 0
    day = start_day
    while day <= end_day:
        holiday_cfg = holidays.get(day.isoformat())
        if isinstance(holiday_cfg, dict):
            shop_minutes = window_minutes(holiday_cfg) if holiday_cfg.get("is_open") else 0
        else:
            day_cfg = shop_hours.get(working_day_key(day)) or {}
            shop_minutes = window_minutes(day_cfg) if day_cfg.get("is_open") else 0
        for emp_id in provider_ids:
            if emp_id in employees_with_rows:
                minutes = minutes_by_emp_day.get((emp_id, day.weekday()), 0)
            else:
                minutes = shop_minutes
            capacity_slots += minutes // 60
        day += timedelta(days=1)

    if capacity_slots <= 0:
        return 0 if appointments_count == 0 else None
    return min(100, int((appointments_count / capacity_slots) * 100))


def _trend(curr: float, prev: float) -> int | None:
    """Percentage change, or `None` when there is no measurable baseline.

    A percentage against a previous period that measured zero is unbounded;
    rendering it as a confident triple-digit gain is the dashboard
    equivalent of inventing the number. `None` renders as "no comparison",
    the same reading occupancy and the operating-summary baseline use.
    """
    if prev == 0:
        return 0 if curr == 0 else None
    try:
        return int(round((curr - prev) / abs(prev) * 100))
    except Exception:
        logger.exception("dashboard-stats: trend computation failed")
        return None


def build_dashboard_stats(
    db: Session,
    effective_scope: str,
    employee_id: int | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Every figure behind `GET /owner/dashboard-stats` for one window.

    `effective_scope` is the validated period (`today`, `yesterday`,
    `week`, `month`, `year`); validation and caching belong to the router.
    Windows are salon-local calendar days ("week" is the last 7 salon days
    today included, the same window `weekly_data` draws; "month" is
    month-to-date; "year" is year-to-date).
    """
    today = today or salon_now().date()

    if effective_scope == "today":
        start_day = today
    elif effective_scope == "yesterday":
        start_day = today - timedelta(days=1)
    elif effective_scope == "week":
        start_day = today - timedelta(days=6)
    elif effective_scope == "month":
        start_day = today.replace(day=1)
    elif effective_scope == "year":
        start_day = today.replace(month=1, day=1)
    else:
        start_day = today
    end_day = start_day if effective_scope == "yesterday" else today

    # UTC bounds of the salon-day window, on the clock `created_at` is stored.
    start_date = salon_day_bounds_utc(start_day)[0]
    end_date = salon_day_bounds_utc(end_day)[1]

    # 1. Revenue for the selected period (one money vocabulary: see module
    # docstring). This endpoint previously counted voided invoices as
    # revenue while its own weekly chart excluded them.
    rev_query = invoice_scope(
        db.query(func.sum(Invoice.total_amount)), start_date, end_date
    )
    if employee_id:
        rev_query = rev_query.filter(Invoice.barber_id == employee_id)
    today_revenue = float(rev_query.scalar() or 0)

    # 2. Expenses for the selected period (not tied to barbers). Money that
    # actually moved (status approved), on the expense's business day.
    exp_query = expense_scope(db.query(func.sum(Expense.amount)), start_day, end_day)
    today_expenses = float(exp_query.scalar() or 0)

    # 3. Net profit
    net_profit = today_revenue - today_expenses

    # 4. Appointments scheduled in this period. Cancelled / auto-cancelled /
    # no-show rows no longer own the barber's slot (`holds_barber_time`), so
    # counting them inflated both this figure and the occupancy built from it:
    # ten cancelled bookings read as a busy chair. The same predicate backs the
    # partial unique index, so the report and the scheduler agree on what an
    # appointment is.
    app_query = db.query(func.count(Appointment.id)).filter(
        Appointment.appointment_date >= start_day,
        Appointment.appointment_date <= end_day,
        holds_barber_time(),
    )
    if employee_id:
        app_query = app_query.filter(Appointment.barber_id == employee_id)
    today_appointments = app_query.scalar() or 0

    # 5. Average invoice
    inv_count_query = invoice_scope(db.query(func.count(Invoice.id)), start_date, end_date)
    if employee_id:
        inv_count_query = inv_count_query.filter(Invoice.barber_id == employee_id)
    inv_count = inv_count_query.scalar() or 0
    avg_invoice = today_revenue / inv_count if inv_count > 0 else 0.0

    # 5b. Collections on this period's invoices (accountant cockpit): what
    # was invoiced vs what was actually paid. `unconfirmedRevenue` is the
    # still-open balance; the efficiency share is the paid fraction. No
    # payment rows -> the whole period is unconfirmed, which is a
    # measurement, not a placeholder.
    paid_query = invoice_scope(
        db.query(func.coalesce(func.sum(InvoicePayment.amount), 0)).join(
            Invoice, Invoice.id == InvoicePayment.invoice_id
        ),
        start_date,
        end_date,
    )
    if employee_id:
        paid_query = paid_query.filter(Invoice.barber_id == employee_id)
    period_paid = float(paid_query.scalar() or 0)
    unconfirmed_revenue = max(today_revenue - period_paid, 0.0)
    collection_efficiency: float | None = None
    if today_revenue > 0:
        collection_efficiency = round(min(period_paid / today_revenue * 100, 100.0), 1)

    # 6. Month goal against the salon's configured target
    # (`monthly_revenue_target`, default 500,000), not a number typed into
    # this service. `None` when no positive target is configured.
    month_start_day = today.replace(day=1)
    month_start, month_end = money_bounds(month_start_day, today)
    month_rev_query = invoice_scope(
        db.query(func.sum(Invoice.total_amount)), month_start, month_end
    )
    if employee_id:
        month_rev_query = month_rev_query.filter(Invoice.barber_id == employee_id)
    month_revenue = float(month_rev_query.scalar() or 0)
    try:
        settings_row = db.query(BusinessSettings).first()
        revenue_target = float(settings_row.monthly_revenue_target) if settings_row else 0.0
    except Exception:
        revenue_target = 0.0
    month_goal: float | None = None
    if revenue_target > 0:
        month_goal = min(round(month_revenue / revenue_target * 100, 1), 100.0)

    # 6a. Month growth: month-to-date vs the same elapsed slice of last month.
    prev_month_last_day = _calendar.monthrange(
        today.year if today.month > 1 else today.year - 1,
        today.month - 1 if today.month > 1 else 12,
    )[1]
    prev_month_start_day = (
        today.replace(day=1) - timedelta(days=1)
    ).replace(day=1)
    prev_month_end_day = prev_month_start_day.replace(
        day=min(today.day, prev_month_last_day)
    )
    prev_month_start, prev_month_end = money_bounds(prev_month_start_day, prev_month_end_day)
    prev_month_query = invoice_scope(
        db.query(func.sum(Invoice.total_amount)), prev_month_start, prev_month_end
    )
    if employee_id:
        prev_month_query = prev_month_query.filter(Invoice.barber_id == employee_id)
    prev_month_revenue = float(prev_month_query.scalar() or 0)
    monthly_growth: float | None = None
    if prev_month_revenue > 0:
        monthly_growth = round((month_revenue - prev_month_revenue) / prev_month_revenue * 100, 1)

    # 6b. Occupancy: appointments vs real scheduled capacity (working
    # hours). `None` means "could not be computed", which is not zero --
    # a failed query used to fall back to a plausible-looking 72 that
    # rendered next to measured figures as though it had been measured.
    occupancy: int | None
    try:
        occupancy = occupancy_for_window(
            db, start_day, end_day, int(today_appointments or 0), employee_id
        )
    except Exception:
        logger.exception("dashboard-stats: occupancy unavailable")
        occupancy = None

    # 7. Weekly series (always the last 7 salon days, regardless of the
    # selected period -- the frontend labels it as such).
    weekly_data = []
    weekday_map = {
        0: "الإثنين",
        1: "الثلاثاء",
        2: "الأربعاء",
        3: "الخميس",
        4: "الجمعة",
        5: "السبت",
        6: "الأحد",
    }
    try:
        week_first = today - timedelta(days=6)
        rev_by_day: dict[str, float] = {}
        rev_start = salon_day_bounds_utc(week_first)[0]
        rev_end = salon_day_bounds_utc(today)[1]
        rev_rows = invoice_scope(
            db.query(Invoice.created_at, Invoice.total_amount), rev_start, rev_end
        )
        if employee_id:
            rev_rows = rev_rows.filter(Invoice.barber_id == employee_id)
        for created_at, amount in rev_rows.all():
            if created_at is None:
                continue
            day_key = utc_to_salon_naive(created_at).date().isoformat()
            rev_by_day[day_key] = rev_by_day.get(day_key, 0.0) + float(amount or 0)

        app_by_day = {}
        app_rows = db.query(
            func.date(Appointment.appointment_date).label("d"),
            func.count(Appointment.id).label("cnt"),
        ).filter(
            Appointment.appointment_date >= week_first,
            Appointment.appointment_date <= today,
            holds_barber_time(),
        )
        if employee_id:
            app_rows = app_rows.filter(Appointment.barber_id == employee_id)
        app_rows = app_rows.group_by(func.date(Appointment.appointment_date)).all()
        for r in app_rows:
            d = str(r.d)[:10]
            app_by_day[d] = int(r.cnt or 0)

        for i in range(6, -1, -1):
            day_date = today - timedelta(days=i)
            day_key = day_date.isoformat()
            weekly_data.append({
                # `name` stays for older clients; `date` is what lets the
                # frontend localize the day instead of showing Arabic in an
                # English UI (the weekday is a UI concern, not server data).
                "name": weekday_map[day_date.weekday()],
                "date": day_key,
                "revenue": rev_by_day.get(day_key, 0.0),
                "appointments": app_by_day.get(day_key, 0),
            })
    except Exception:
        logger.exception("dashboard-stats: weekly series grouped query failed, per-day fallback")
        for i in range(6, -1, -1):
            day_date = today - timedelta(days=i)
            day_start, day_end = salon_day_bounds_utc(day_date)
            day_rev_query = invoice_scope(
                db.query(func.sum(Invoice.total_amount)), day_start, day_end
            )
            if employee_id:
                day_rev_query = day_rev_query.filter(Invoice.barber_id == employee_id)
            day_revenue = float(day_rev_query.scalar() or 0)
            day_app_query = db.query(func.count(Appointment.id)).filter(
                Appointment.appointment_date == day_date,
                holds_barber_time(),
            )
            if employee_id:
                day_app_query = day_app_query.filter(Appointment.barber_id == employee_id)
            weekly_data.append({
                "name": weekday_map[day_date.weekday()],
                "date": day_date.isoformat(),
                "revenue": day_revenue,
                "appointments": day_app_query.scalar() or 0,
            })

    # 8. Service distribution: top services in period by revenue share.
    service_distribution = []
    try:
        svc_rows = invoice_scope(
            db.query(
                InvoiceItem.service_name,
                func.sum(InvoiceItem.total_price).label("total"),
                func.count(InvoiceItem.id).label("cnt"),
            ).join(Invoice, Invoice.id == InvoiceItem.invoice_id),
            start_date,
            end_date,
        )
        if employee_id:
            svc_rows = svc_rows.filter(Invoice.barber_id == employee_id)
        svc_rows = (
            svc_rows.group_by(InvoiceItem.service_name)
            .order_by(func.sum(InvoiceItem.total_price).desc())
            .limit(6)
            .all()
        )
        total_svc = sum(float(r.total or 0) for r in svc_rows) or 1
        for r in svc_rows:
            pct = int(round(float(r.total or 0) / total_svc * 100))
            if pct > 0:
                # A stable code, not Arabic display text: the fallback used to
                # be the literal "خدمة", which leaked into an English UI and
                # into CSV exports. The frontend owns localization.
                service_distribution.append({"name": r.service_name or "unknown", "value": pct})
        if service_distribution:
            s_sum = sum(d["value"] for d in service_distribution)
            if s_sum != 100 and s_sum > 0:
                service_distribution[0]["value"] += 100 - s_sum
    except Exception:
        logger.exception("dashboard-stats: service distribution unavailable")
        service_distribution = []

    # 9. Trends vs the equal-length previous window, under the same scopes.
    try:
        period_days = max(1, (end_day - start_day).days + 1)
        prev_end_day = start_day - timedelta(days=1)
        prev_start_day = prev_end_day - timedelta(days=period_days - 1)
        prev_start, prev_end = money_bounds(prev_start_day, prev_end_day)

        prev_rev_query = invoice_scope(
            db.query(func.sum(Invoice.total_amount)), prev_start, prev_end
        )
        if employee_id:
            prev_rev_query = prev_rev_query.filter(Invoice.barber_id == employee_id)
        prev_rev = float(prev_rev_query.scalar() or 0)

        prev_exp = float(
            expense_scope(
                db.query(func.sum(Expense.amount)), prev_start_day, prev_end_day
            ).scalar() or 0
        )

        prev_app_query = db.query(func.count(Appointment.id)).filter(
            Appointment.appointment_date >= prev_start_day,
            Appointment.appointment_date <= prev_end_day,
            holds_barber_time(),
        )
        if employee_id:
            prev_app_query = prev_app_query.filter(Appointment.barber_id == employee_id)
        prev_app = prev_app_query.scalar() or 0

        prev_inv_query = invoice_scope(
            db.query(func.count(Invoice.id)), prev_start, prev_end
        )
        if employee_id:
            prev_inv_query = prev_inv_query.filter(Invoice.barber_id == employee_id)
        prev_inv_cnt = prev_inv_query.scalar() or 0
        prev_avg = (prev_rev / prev_inv_cnt) if prev_inv_cnt else 0

        try:
            prev_occupancy = occupancy_for_window(
                db, prev_start_day, prev_end_day, int(prev_app or 0), employee_id
            )
        except Exception:
            prev_occupancy = None

        todayRevenueTrend = _trend(today_revenue, prev_rev)
        todayExpensesTrend = _trend(today_expenses, prev_exp)
        netProfitTrend = _trend(net_profit, prev_rev - prev_exp)
        todayAppointmentsTrend = _trend(today_appointments, prev_app)
        avgInvoiceTrend = _trend(avg_invoice, prev_avg)
        occupancyTrend = (
            _trend(occupancy or 0, prev_occupancy or 0)
            if occupancy is not None and prev_occupancy is not None
            else None
        )
    except Exception:
        # Unknown, not zero: a failed comparison must not render as "flat".
        logger.exception("dashboard-stats: previous-window trends unavailable")
        todayRevenueTrend = todayExpensesTrend = netProfitTrend = (
            todayAppointmentsTrend
        ) = avgInvoiceTrend = occupancyTrend = None

    # 10. New customers this week (last 7 salon days, stored-clock bounds).
    # `None` on failure, never 0: "no new customers" is a measurement this
    # query did not make when it failed, and the UI renders None as an em
    # dash ("—") while 0 renders as a real zero.
    newCustomersThisWeek: int | None
    try:
        week_start_dt = salon_day_bounds_utc(today - timedelta(days=6))[0]
        new_cust_q = db.query(func.count(Customer.customer_id)).filter(
            Customer.created_at >= week_start_dt
        )
        if hasattr(Customer, "is_deleted"):
            new_cust_q = new_cust_q.filter(Customer.is_deleted == False)  # noqa: E712
        newCustomersThisWeek = int(new_cust_q.scalar() or 0)
    except Exception:
        logger.exception("dashboard-stats: new-customers count unavailable")
        newCustomersThisWeek = None

    return {
        "stats": {
            "todayRevenue": today_revenue,
            "todayExpenses": today_expenses,
            "netProfit": net_profit,
            "todayAppointments": today_appointments,
            "avgInvoice": avg_invoice,
            "monthGoal": month_goal,
            "monthlyGrowth": monthly_growth,
            "unconfirmedRevenue": unconfirmed_revenue,
            "collectionEfficiency": collection_efficiency,
            "occupancy": occupancy,
            "todayRevenueTrend": todayRevenueTrend,
            "todayExpensesTrend": todayExpensesTrend,
            "netProfitTrend": netProfitTrend,
            "todayAppointmentsTrend": todayAppointmentsTrend,
            "avgInvoiceTrend": avgInvoiceTrend,
            "occupancyTrend": occupancyTrend,
            "newCustomersThisWeek": newCustomersThisWeek,
        },
        "weekly_data": weekly_data,
        "service_distribution": service_distribution,
    }
