from datetime import datetime, time, timedelta, date
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.api.deps import require_owner_or_manager
from app.models.user import User
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.expense import Expense
from app.models.appointment import Appointment
from app.models.employee import Employee
from app.models.business_settings import BusinessSettings
from app.models.invoice_payment import InvoicePayment
from app.core.clock import salon_day_bounds_utc, salon_now, utc_to_salon_naive
from app.core.employee_rules import SERVICE_PROVIDER_JOB_TITLES
from app.services.financial_summary import expense_scope, invoice_scope, money_bounds
from app.schemas.dashboard import OwnerDashboardStatsRead
from app.services import report_cache

router = APIRouter(prefix="/owner", tags=["Owner Reports"])


@router.get("/dashboard-stats", response_model=OwnerDashboardStatsRead)
def get_dashboard_stats(
    request: Request,
    response: Response,
    scope: str | None = Query(None),
    period: str | None = Query(None),
    employee_id: int | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    # التوافق: الفرونت يرسل ?period=week والقديم ?scope=today
    effective_scope = (scope or period or "today").lower()
    if effective_scope not in ("today", "yesterday", "week", "month", "year"):
        effective_scope = "today"
    if employee_id is not None:
        if employee_id <= 0:
            from fastapi import HTTPException
            raise HTTPException(status_code=400, detail="معرف الموظف غير صالح")
        if not db.query(Employee).filter(Employee.id == employee_id).first():
            from fastapi import HTTPException
            raise HTTPException(status_code=404, detail="الموظف غير موجود")
    # Set date filters based on effective_scope. Days are salon-local calendar
    # days (every other surface uses `salon_now()`; server-local `now()` put
    # the dashboard on a different day than the till for the first hours after
    # midnight). Labels match the windows: "week" is the last 7 salon days
    # (today included, the same window `weekly_data` draws), "month" is
    # month-to-date, "year" is year-to-date.
    today = salon_now().date()

    # Short-TTL cache (owner + accountant polls). The settings version is in
    # the key because the payload embeds the monthly target: a settings save
    # bumps the version and must not hide behind a warm entry.
    try:
        _settings_row = db.query(BusinessSettings.version).first()
        _settings_version = int(_settings_row[0]) if _settings_row else 0
    except Exception:
        _settings_version = 0
    cache_key = report_cache.make_key(
        "owner-dashboard-stats",
        effective_scope,
        employee_id or "",
        today.isoformat(),
        _settings_version,
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        response.headers["ETag"] = report_cache.etag_for(cached)
        return cached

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

    # 1. todayRevenue (for the selected period). One money vocabulary with the
    # financial reports: `invoice_scope` (no drafts, no voids) over salon-day
    # bounds -- this endpoint previously counted voided invoices as revenue
    # while its own weekly chart excluded them.
    rev_query = invoice_scope(
        db.query(func.sum(Invoice.total_amount)), start_date, end_date
    )
    if employee_id:
        rev_query = rev_query.filter(Invoice.barber_id == employee_id)
    today_revenue = float(rev_query.scalar() or 0)

    # 2. todayExpenses (for the selected period, expenses aren't tied to barbers).
    # `expense_scope` counts money that actually moved (status approved) on
    # the expense's business day -- the same figure the financial reports
    # subtract, so net profit here cannot disagree with them.
    exp_query = expense_scope(db.query(func.sum(Expense.amount)), start_day, end_day)
    today_expenses = float(exp_query.scalar() or 0)

    # 3. netProfit
    net_profit = today_revenue - today_expenses

    # 4. todayAppointments (total count scheduled in this period)
    app_query = db.query(func.count(Appointment.id)).filter(
        Appointment.appointment_date >= start_day,
        Appointment.appointment_date <= end_day
    )
    if employee_id:
        app_query = app_query.filter(Appointment.barber_id == employee_id)
    today_appointments = app_query.scalar() or 0

    # 5. avgInvoice
    inv_count_query = invoice_scope(db.query(func.count(Invoice.id)), start_date, end_date)
    if employee_id:
        inv_count_query = inv_count_query.filter(Invoice.barber_id == employee_id)
    inv_count = inv_count_query.scalar() or 0
    avg_invoice = today_revenue / inv_count if inv_count > 0 else 0.0

    # 5b. Collections on this period's invoices (accountant cockpit): what was
    # invoiced vs what was actually paid. `unconfirmedRevenue` is the still-open
    # balance of the period's revenue invoices; the efficiency share is the
    # paid fraction. No payments table rows -> the whole period is unconfirmed,
    # which is a measurement, not a placeholder.
    paid_query = (
        db.query(func.coalesce(func.sum(InvoicePayment.amount), 0))
        .join(Invoice, Invoice.id == InvoicePayment.invoice_id)
        .filter(
            Invoice.is_draft == False,  # noqa: E712 -- SQL, not Python
            Invoice.is_closed == False,  # noqa: E712 -- the void flag
            Invoice.created_at >= start_date,
            Invoice.created_at <= end_date,
        )
    )
    if employee_id:
        paid_query = paid_query.filter(Invoice.barber_id == employee_id)
    period_paid = float(paid_query.scalar() or 0)
    unconfirmed_revenue = max(today_revenue - period_paid, 0.0)
    collection_efficiency: float | None = None
    if today_revenue > 0:
        collection_efficiency = round(min(period_paid / today_revenue * 100, 100.0), 1)

    # 6. monthGoal against the salon's configured target (`monthly_revenue_target`
    # in business settings, default 500,000), not a number typed into this
    # endpoint. `null` when no positive target is configured.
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
    import calendar as _calendar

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

    # 6b. occupancy: appointments vs capacity (employees * 8 slots/day)
    #
    # `None` means "could not be computed", which is not the same as zero. A
    # failed query used to fall back to 72 -- a plausible-looking number that
    # rendered next to six real figures as though it had been measured. On a
    # dashboard, a fabricated figure that matches the shape of the real ones is
    # the hardest kind to notice, because nothing about it looks wrong.
    #
    # Callers must distinguish the two; see ServiceDistribution, which renders
    # "—" rather than 0% for a null occupancy.
    occupancy: int | None
    emp_count: int | None = None
    try:
        # Capacity counts people who can actually serve appointments, over
        # the salon days in the window. There is deliberately no floor: the
        # old code raised any nonzero occupancy to 10%, which reported a
        # busier salon than the bookings support.
        emp_count = (
            db.query(func.count(Employee.id))
            .filter(
                Employee.job_title.in_(list(SERVICE_PROVIDER_JOB_TITLES)),
                Employee.status == "active",
                Employee.is_active == True,  # noqa: E712 -- SQL, not Python
            )
            .scalar()
        ) or 0
        days_in_period = max(1, (end_day - start_day).days + 1)
        if emp_count == 0:
            occupancy = 0 if today_appointments == 0 else None
        else:
            capacity = max(1, emp_count * 8 * days_in_period)
            occupancy = min(100, int((today_appointments / capacity) * 100))
    except Exception:
        occupancy = None

    # 7. weekly_data — optimized: 2 grouped queries instead of 14
    weekly_data = []
    weekday_map = {
        0: "الإثنين",
        1: "الثلاثاء",
        2: "الأربعاء",
        3: "الخميس",
        4: "الجمعة",
        5: "السبت",
        6: "الأحد"
    }
    try:
        # Revenue per day in one query
        week_first = today - timedelta(days=6)
        rev_by_day: dict[str, float] = {}
        rev_start = salon_day_bounds_utc(week_first)[0]
        rev_end = salon_day_bounds_utc(today)[1]
        rev_rows = (
            db.query(Invoice.created_at, Invoice.total_amount)
            .filter(
                Invoice.is_draft == False,
                Invoice.is_closed == False,
                Invoice.created_at >= rev_start,
                Invoice.created_at <= rev_end,
            )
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
            func.count(Appointment.id).label("cnt")
        ).filter(Appointment.appointment_date >= week_first, Appointment.appointment_date <= today)
        if employee_id:
            app_rows = app_rows.filter(Appointment.barber_id == employee_id)
        app_rows = app_rows.group_by(func.date(Appointment.appointment_date)).all()
        for r in app_rows:
            d = str(r.d)[:10]
            app_by_day[d] = int(r.cnt or 0)

        for i in range(6, -1, -1):
            day_date = today - timedelta(days=i)
            day_key = day_date.isoformat()
            day_revenue = rev_by_day.get(day_key, 0.0)
            day_appointments = app_by_day.get(day_key, 0)
            day_name_ar = weekday_map[day_date.weekday()]
            weekly_data.append({
                "name": day_name_ar,
                "revenue": day_revenue,
                "appointments": day_appointments,
            })
    except Exception:
        # Fallback to old loop if grouped query fails
        for i in range(6, -1, -1):
            day_date = today - timedelta(days=i)
            day_start, day_end = salon_day_bounds_utc(day_date)
            day_rev_query = db.query(func.sum(Invoice.total_amount)).filter(
                Invoice.is_draft == False,
                Invoice.is_closed == False,
                Invoice.created_at >= day_start, Invoice.created_at <= day_end
            )
            if employee_id:
                day_rev_query = day_rev_query.filter(Invoice.barber_id == employee_id)
            day_revenue = float(day_rev_query.scalar() or 0)
            day_name_ar = weekday_map[day_date.weekday()]
            day_app_count = db.query(func.count(Appointment.id)).filter(
                Appointment.appointment_date == day_date
            )
            if employee_id:
                day_app_count = day_app_count.filter(Appointment.barber_id == employee_id)
            day_appointments = day_app_count.scalar() or 0
            weekly_data.append({
                "name": day_name_ar,
                "revenue": day_revenue,
                "appointments": day_appointments,
            })

    # 8. service_distribution: top services in period by revenue share
    service_distribution = []
    try:
        svc_rows = db.query(
            InvoiceItem.service_name,
            func.sum(InvoiceItem.total_price).label("total"),
            func.count(InvoiceItem.id).label("cnt")
        ).join(Invoice, Invoice.id == InvoiceItem.invoice_id).filter(
            Invoice.is_draft == False,
            Invoice.is_closed == False,
            Invoice.created_at >= start_date,
            Invoice.created_at <= end_date
        )
        if employee_id:
            svc_rows = svc_rows.filter(Invoice.barber_id == employee_id)
        svc_rows = svc_rows.group_by(InvoiceItem.service_name).order_by(func.sum(InvoiceItem.total_price).desc()).limit(6).all()
        total_svc = sum(float(r.total or 0) for r in svc_rows) or 1
        for r in svc_rows:
            pct = int(round(float(r.total or 0) / total_svc * 100))
            if pct > 0:
                service_distribution.append({"name": r.service_name or "خدمة", "value": pct})
        # normalize to 100%
        if service_distribution:
            s_sum = sum(d["value"] for d in service_distribution)
            if s_sum != 100 and s_sum > 0:
                service_distribution[0]["value"] += 100 - s_sum
    except Exception:
        service_distribution = []

    # 9. trends — compare current period vs previous period
    def _trend(curr: float, prev: float) -> int:
        if prev == 0:
            return 0 if curr == 0 else 100
        try:
            return int(round((curr - prev) / abs(prev) * 100))
        except Exception:
            return 0

    try:
        # Previous window: the equal-length salon-day window immediately before
        # this one, under the same money scopes as the current window.
        period_days = max(1, (end_day - start_day).days + 1)
        prev_end_day = start_day - timedelta(days=1)
        prev_start_day = prev_end_day - timedelta(days=period_days - 1)
        prev_start, prev_end = money_bounds(prev_start_day, prev_end_day)

        prev_rev_query = invoice_scope(db.query(func.sum(Invoice.total_amount)), prev_start, prev_end)
        if employee_id:
            prev_rev_query = prev_rev_query.filter(Invoice.barber_id == employee_id)
        prev_rev = float(prev_rev_query.scalar() or 0)

        # Previous expenses (approved only, business day -- same scope as above)
        prev_exp = float(
            expense_scope(db.query(func.sum(Expense.amount)), prev_start_day, prev_end_day).scalar() or 0
        )

        # Previous appointments
        prev_app_query = db.query(func.count(Appointment.id)).filter(
            Appointment.appointment_date >= prev_start_day,
            Appointment.appointment_date <= prev_end_day,
        )
        if employee_id:
            prev_app_query = prev_app_query.filter(Appointment.barber_id == employee_id)
        prev_app = prev_app_query.scalar() or 0

        # Previous avg invoice
        prev_inv_query = invoice_scope(db.query(func.count(Invoice.id)), prev_start, prev_end)
        if employee_id:
            prev_inv_query = prev_inv_query.filter(Invoice.barber_id == employee_id)
        prev_inv_cnt = prev_inv_query.scalar() or 0
        prev_avg = (prev_rev / prev_inv_cnt) if prev_inv_cnt else 0

        # Previous occupancy. Same rule as above: None when it cannot be
        # computed, because _trend(0, ...) reports a confident +100% against a
        # baseline that was never measured. No 10% floor here either.
        prev_occupancy: int | None
        if emp_count is None:
            prev_occupancy = None
        elif emp_count == 0:
            prev_occupancy = 0 if prev_app == 0 else None
        else:
            prev_capacity = max(1, emp_count * 8 * period_days)
            prev_occupancy = min(100, int((prev_app / prev_capacity) * 100))

        todayRevenueTrend = _trend(today_revenue, prev_rev)
        todayExpensesTrend = _trend(today_expenses, prev_exp)
        netProfitTrend = _trend(net_profit, prev_rev - prev_exp)
        todayAppointmentsTrend = _trend(today_appointments, prev_app)
        avgInvoiceTrend = _trend(avg_invoice, prev_avg)
        occupancyTrend = _trend(occupancy or 0, prev_occupancy or 0) if occupancy is not None and prev_occupancy is not None else 0
    except Exception:
        todayRevenueTrend = todayExpensesTrend = netProfitTrend = todayAppointmentsTrend = avgInvoiceTrend = occupancyTrend = 0

    # 10. newCustomersThisWeek (last 7 salon days, stored-clock bounds)
    try:
        from app.models.customer import Customer
        week_start_dt = salon_day_bounds_utc(today - timedelta(days=6))[0]
        new_cust_q = db.query(func.count(Customer.customer_id)).filter(Customer.created_at >= week_start_dt)
        # Exclude soft-deleted if column exists
        if hasattr(Customer, "is_deleted"):
            new_cust_q = new_cust_q.filter(Customer.is_deleted == False)
        # Customer model may not have created_at as datetime; fallback
        newCustomersThisWeek = int(new_cust_q.scalar() or 0)
    except Exception:
        try:
            # Fallback: count customers with first visit in week (approx via visits)
            newCustomersThisWeek = 0
        except Exception:
            newCustomersThisWeek = 0

    payload = {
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
    report_cache.set(cache_key, payload, ttl_seconds=30)
    response.headers["ETag"] = report_cache.etag_for(payload)
    return payload
