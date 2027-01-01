from typing import Optional

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session
from sqlalchemy import func as sql_func

from app.core.pagination import PageParams, paginate

from app.db.session import get_db
from app.api.deps import (
    ensure_page_access,
    require_owner_manager_or_accountant,
    require_cashier_manager_owner,
    require_any_staff,
)
from app.models.user import User
from app.models.customer import Customer
from app.models.appointment import Appointment
from app.models.service_session import ServiceSession
from app.models.product import Product
from app.models.invoice import Invoice
from app.models.notification import Notification
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.pos_shift import PosShift
from app.models.employee_presence_log import EmployeePresenceLog
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.core.clock import salon_day_bounds_utc, salon_now
from app.core.employee_rules import SERVICE_PROVIDER_JOB_TITLES
from app.schemas.dashboard import CashierSummaryRead, ManagerSummaryRead, OwnerSummaryRead
from app.services import report_cache

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


def _sum_invoice_total(invoices):
    total = 0
    for invoice in invoices:
        total += float(invoice.total_amount or 0)
    return total


def _invoices_revenue_count(db: Session, extra_filters=None):
    """SQL-side revenue + count (drafts and voids excluded).

    Revenue vocabulary is the one `financial_summary.invoice_scope` owns:
    `is_draft` false AND `is_voided` false (`is_voided` is the void flag set
    when an adjustment voids an invoice, not a "paid" flag). The dashboard
    summaries previously filtered drafts only, so a voided invoice still
    counted as today's sales here while every financial report excluded it.
    """
    q = db.query(
        sql_func.coalesce(sql_func.sum(Invoice.total_amount), 0),
        sql_func.count(Invoice.id),
    ).filter(Invoice.is_draft == False, Invoice.is_voided == False)
    if extra_filters is not None:
        for f in extra_filters:
            q = q.filter(f)
    total, count = q.one()
    return float(total or 0), int(count or 0)


def _cached(request: Request, response: Response, cache_key, ttl_seconds: int, builder):
    """Serve a dashboard payload through the short-TTL report cache.

    The ETag header is attached for clients that revalidate, but a 304 is
    deliberately not returned: the frontend's axios layer treats 304 as a
    failed request, and React Query is the client-side cache. Correctness
    never depends on this cache -- money writes clear it on commit (see
    `report_cache`) and the TTL bounds everything else.
    """
    cached = report_cache.get(cache_key)
    if cached is not None:
        response.headers["ETag"] = report_cache.etag_for(cached)
        return cached
    payload = builder()
    report_cache.set(cache_key, payload, ttl_seconds=ttl_seconds)
    response.headers["ETag"] = report_cache.etag_for(payload)
    return payload


@router.get("/owner-summary", response_model=OwnerSummaryRead)
def owner_summary(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    cache_key = report_cache.make_key("dashboard-owner-summary")

    def _build():
        customers_count = db.query(Customer).filter(Customer.is_deleted == False).count()
        appointments_count = db.query(Appointment).count()
        sessions_count = db.query(ServiceSession).count()
        products_count = db.query(Product).count()
        # Drafts and voids are not sales: exclude from aggregates (SQL-side)
        total_revenue, invoices_count = _invoices_revenue_count(db)

        notifications_count = (
            db.query(Notification)
            .filter(Notification.user_role == "owner", Notification.is_read == False)
            .count()
        )

        return {
            "customersCount": customers_count,
            "appointmentsCount": appointments_count,
            "sessionsCount": sessions_count,
            "productsCount": products_count,
            "invoicesCount": invoices_count,
            "notificationsCount": notifications_count,
            "totalRevenue": total_revenue,
        }

    return _cached(request, response, cache_key, 30, _build)


@router.get("/manager-summary", response_model=ManagerSummaryRead)
def manager_summary(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Today's operating picture for the manager dashboard.

    The dashboard reads snake_case today-scoped fields (`active_barbers`,
    `today_appointments`, `open_shifts`, `operational_efficiency`,
    `pending_discounts`). This endpoint used to return only all-time camelCase
    totals, so every card rendered its zero fallback (and efficiency a
    hard-coded "95%"). The legacy all-time keys are kept for any other
    consumer; the today fields are the contract the page actually uses.

    `operational_efficiency` is the share of today's appointments that were
    already due (scheduled time reached, not cancelled) and are completed /
    ready for payment. `null` when nothing was due yet -- "not measurable"
    must not render as 0% or a made-up percentage.
    """
    # A per-user revocation of /manager must hold on the API too, not only in
    # the React route guard.
    ensure_page_access(current_user, "/manager")
    cache_key = report_cache.make_key(
        "dashboard-manager-summary", salon_now().date().isoformat()
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        response.headers["ETag"] = report_cache.etag_for(cached)
        return cached

    today = salon_now().date()
    now_time = salon_now().time()

    appointments_count = db.query(Appointment).count()
    active_sessions_count = db.query(ServiceSession).filter(ServiceSession.status != "completed").count()
    products_count = db.query(Product).count()
    # Drafts and voids are not sales: exclude from revenue aggregates (SQL-side)
    total_revenue, _ = _invoices_revenue_count(db)

    active_barbers = (
        db.query(Employee)
        .filter(
            Employee.job_title.in_(list(SERVICE_PROVIDER_JOB_TITLES)),
            Employee.is_active == True,
        )
        .count()
    )

    today_appointments_q = db.query(Appointment).filter(Appointment.appointment_date == today)
    today_appointments = today_appointments_q.count()

    completed_today = (
        today_appointments_q.filter(
            Appointment.status.in_(["completed", "ready_for_payment", "done"])
        ).count()
    )
    due_today = (
        today_appointments_q.filter(
            Appointment.appointment_time <= now_time,
            Appointment.status.notin_(["cancelled", "auto_cancelled", "no_show"]),
        ).count()
    )
    operational_efficiency: float | None = None
    if due_today > 0:
        operational_efficiency = round(min(completed_today, due_today) / due_today * 100, 1)

    open_shifts = (
        db.query(PosShift)
        .filter(PosShift.status.in_(["open", "opened"]))
        .count()
    )

    pending_discounts = (
        db.query(DiscountApprovalRequest)
        .filter(DiscountApprovalRequest.status == "pending")
        .count()
    )
    pending_adjustments = (
        db.query(InvoiceAdjustmentRequest)
        .filter(InvoiceAdjustmentRequest.status == "pending")
        .count()
    )

    today_start, today_end = salon_day_bounds_utc(today)
    today_revenue, today_invoices_count = _invoices_revenue_count(
        db, [Invoice.created_at >= today_start, Invoice.created_at <= today_end]
    )

    notifications_count = (
        db.query(Notification)
        .filter(Notification.user_role == "manager", Notification.is_read == False)
        .count()
    )

    payload = {
        # Today-scoped contract consumed by the manager dashboard.
        "active_barbers": int(active_barbers or 0),
        "today_appointments": int(today_appointments or 0),
        "completed_today": int(completed_today or 0),
        "open_shifts": int(open_shifts or 0),
        "operational_efficiency": operational_efficiency,
        "pending_discounts": int(pending_discounts or 0),
        "pending_adjustments": int(pending_adjustments or 0),
        "pending_approvals": int((pending_discounts or 0) + (pending_adjustments or 0)),
        "today_revenue": float(today_revenue or 0),
        "today_invoices_count": int(today_invoices_count or 0),
        # Legacy all-time keys, kept so existing consumers do not break.
        "appointmentsCount": appointments_count,
        "activeSessionsCount": active_sessions_count,
        "productsCount": products_count,
        "notificationsCount": notifications_count,
        "totalRevenue": total_revenue,
    }
    report_cache.set(cache_key, payload, ttl_seconds=15)
    response.headers["ETag"] = report_cache.etag_for(payload)
    return payload


@router.get("/cashier-summary", response_model=CashierSummaryRead)
def cashier_summary(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    ensure_page_access(current_user, "/cashier")
    # Per-user (the open-shift fields are the caller's own) and per salon day.
    cache_key = report_cache.make_key(
        "dashboard-cashier-summary", current_user.id, salon_now().date().isoformat()
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        response.headers["ETag"] = report_cache.etag_for(cached)
        return cached

    from datetime import date, datetime, time
    # These bounds are compared against `Invoice.created_at` and
    # `Expense.created_at`, which SQLite writes with CURRENT_TIMESTAMP -- UTC,
    # always. Building them from a *local* midnight selects the wrong 24 hours
    # by the UTC offset: it drops the first hours of the shop's morning into
    # yesterday and pulls the tail of today forward. `salon_day_bounds_utc` takes
    # the shop's day and expresses it in the clock the column is stored in.
    today_start, today_end = salon_day_bounds_utc()

    customers_count = db.query(Customer).filter(Customer.is_deleted == False).count()
    
    # Today's appointments
    today_appointments = db.query(Appointment).filter(
        Appointment.appointment_date == salon_now().date()
    ).count()
    
    # Daily Cancellations
    today_cancellations = db.query(Appointment).filter(
        Appointment.appointment_date == salon_now().date(),
        Appointment.status.in_(["cancelled", "auto_cancelled"])
    ).count()
    
    cancellation_rate = 0
    if today_appointments > 0:
        cancellation_rate = (today_cancellations / today_appointments) * 100

    # Today's invoices (drafts are not sales) — SQL-side count + sum
    today_sales, today_invoices_count = _invoices_revenue_count(
        db, [Invoice.created_at >= today_start, Invoice.created_at <= today_end]
    )
    
    # Today's expenses
    today_expenses_result = db.query(sql_func.coalesce(sql_func.sum(Expense.amount), 0)).filter(
        Expense.created_at >= today_start, Expense.created_at <= today_end
    ).scalar()
    today_expenses = float(today_expenses_result or 0)

    # Low stock count — SQL-side (no full-table fetch)
    low_stock_count = db.query(Product).filter(
        Product.quantity <= Product.min_quantity_alert
    ).count()

    # Notifications count
    notifications_count = (
        db.query(Notification)
        .filter(Notification.user_role == "cashier", Notification.is_read == False)
        .count()
    )

    # Current shift info
    current_shift = db.query(PosShift).filter(
        PosShift.status.in_(["open", "opened"]),
        PosShift.user_id == current_user.id,
    ).order_by(PosShift.opened_at.desc()).first()
    
    has_open_shift = current_shift is not None
    current_shift_id = current_shift.id if current_shift else None

    # Present employees count (checked in today via presence logs)
    present_employees_count = db.query(EmployeePresenceLog.employee_id).filter(
        EmployeePresenceLog.created_at >= today_start,
        EmployeePresenceLog.status.in_(["present", "checked_in", "active"])
    ).distinct().count()

    # Waiting customers (appointments with waiting/pending/confirmed status for today)
    waiting_customers = db.query(Appointment).filter(
        Appointment.appointment_date == salon_now().date(),
        Appointment.status.in_(["waiting", "pending", "confirmed"])
    ).count()

    payload = {
        "customers_count": customers_count,
        "today_appointments": today_appointments,
        "invoices_count": today_invoices_count,
        "low_stock_count": low_stock_count,
        "today_sales": float(today_sales),
        "today_expenses": today_expenses,
        "todayCancellationsCount": today_cancellations,
        "cancellationRate": round(cancellation_rate, 2),
        "has_open_shift": has_open_shift,
        "current_shift_id": current_shift_id,
        "present_employees_count": present_employees_count,
        "waiting_customers": waiting_customers,
    }
    report_cache.set(cache_key, payload, ttl_seconds=10)
    response.headers["ETag"] = report_cache.etag_for(payload)
    return payload


@router.get("/low-stock")
def low_stock(
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
    page: int = Query(1, ge=1, le=10_000, description="1-indexed page"),
    size: int = Query(25, ge=1, le=200, description="Items per page"),
    sort: Optional[str] = Query(None, description="Sort field. '-' prefix for DESC"),
    q: Optional[str] = Query(None, max_length=100, description="Search by product name"),
):
    ensure_page_access(current_user, "/cashier")
    """Paginated low-stock products (quantity <= min_quantity_alert).

    Phase 2 slice: bounded list + X-Total-Count + PageParams helper.
    Previously only a count was exposed (cashier-summary low_stock_count) —
    list fetches were unbounded in product code. This endpoint is
    backward compatible (additive) — no existing URL changes.
    Callers without pagination params get page 1 / size 25 (bounded, safe).
    """
    query = db.query(Product).filter(Product.quantity <= Product.min_quantity_alert)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(Product.name.ilike(like))

    params = PageParams(page=page, size=size, sort=sort)
    result = paginate(
        query,
        params,
        sort_columns={
            "name": Product.name,
            "quantity": Product.quantity,
            "created_at": Product.created_at,
            "id": Product.id,
        },
    )
    response.headers["X-Total-Count"] = str(result.total)
    response.headers["X-Page"] = str(result.page)
    response.headers["X-Page-Size"] = str(result.size)
    # Envelope keeps total/page/size/pages alongside items — backward compatible
    # with paginatedGet/frontend readers that check X-Total-Count first.
    return result.dict()


@router.get("/barber-summary")
def barber_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    if current_user.role != "barber" or not current_user.barber_id:
        return {
            "appointmentsCount": 0,
            "sessionsCount": 0,
            "completedSessionsCount": 0,
            "isCheckedIn": False,
        }

    appointments_count = (
        db.query(Appointment).filter(Appointment.barber_id == current_user.barber_id).count()
    )

    sessions_count = (
        db.query(ServiceSession).filter(ServiceSession.barber_id == current_user.barber_id).count()
    )
    completed_sessions_count = (
        db.query(ServiceSession)
        .filter(ServiceSession.barber_id == current_user.barber_id, ServiceSession.status == "completed")
        .count()
    )

    return {
        "appointmentsCount": appointments_count,
        "sessionsCount": sessions_count,
        "completedSessionsCount": completed_sessions_count,
        "isCheckedIn": True,
    }