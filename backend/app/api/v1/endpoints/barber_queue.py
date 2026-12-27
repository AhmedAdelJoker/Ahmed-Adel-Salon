"""Barber queue surface: today's queue, status transitions, calendar,
schedule, appointment detail and the service timer pause/resume.

Mounted by the barber facade (``barber.py``).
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
    _money,
    _SORTABLE_QUEUE_COLUMNS,
    _assert_appointment_access,
    KNOWN_APPOINTMENT_STATUSES,
    STATUS_ALIASES,
    _BARBER_TRANSITIONS,
    _SUPERVISOR_ROLES,
)
router = APIRouter()
logger = logging.getLogger(__name__)

@router.get("/queue")
def get_barber_queue(
    response: Response = None,
    skip: int = Query(0, ge=0, description="Records to skip"),
    limit: int = Query(200, ge=1, le=500, description="Max records per section"),
    page: Optional[int] = Query(None, ge=1, description="Optional 1-indexed page"),
    page_size: Optional[int] = Query(None, ge=1, le=500, description="Optional page size"),
    sort: Optional[str] = Query(None, description="Sort field. '-' prefix for DESC"),
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """
    Get the barber's specific queue (waiting and completed).

    Phase 2 slice: bounded + paginated + X-Total-Count headers.
    Previously hard-capped at 200 with no count headers — kept 200 as
    default so callers without params see identical behavior (backward compat).
    N+1 already fixed via joinedload(customer/services) for each section.
    """
    barber_id = current_user.barber_id or current_user.employee_id
    if not barber_id:
        return {"waiting": [], "completed": []}

    today = salon_now().date()

    # Base queries (eager-load customer + services — N+1 fixed)
    waiting_q = db.query(Appointment).options(
        joinedload(Appointment.customer),
        selectinload(Appointment.services),
    ).filter(
        Appointment.barber_id == barber_id,
        Appointment.status.in_(["waiting", "in_progress", "pending"]),
        Appointment.appointment_date == today
    )
    completed_q = db.query(Appointment).options(
        joinedload(Appointment.customer),
        selectinload(Appointment.services),
    ).filter(
        Appointment.barber_id == barber_id,
        Appointment.status.in_(["completed", "ready_for_payment"]),
        Appointment.appointment_date == today
    )

    # Phase 2: normalize page/page_size -> skip/limit
    eff_skip = skip
    eff_limit = limit
    if page is not None and page_size is not None:
        eff_skip = (page - 1) * page_size
        eff_limit = page_size

    # Counts for headers (before offset/limit)
    waiting_total = waiting_q.count()
    completed_total = completed_q.count()

    if response is not None:
        response.headers["X-Total-Count"] = str(waiting_total + completed_total)
        response.headers["X-Waiting-Count"] = str(waiting_total)
        response.headers["X-Completed-Count"] = str(completed_total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)

    def _serialize_queue_apt(apt: Appointment) -> dict:
        cust = getattr(apt, "customer", None)
        services = getattr(apt, "services", None) or []
        customer_name = (
            f"{cust.first_name} {(cust.last_name or '')}".strip()
            if cust and getattr(cust, "first_name", None)
            else "عميل نقدي"
        )
        service_name = ", ".join(
            s.service_name_snapshot for s in services if getattr(s, "service_name_snapshot", None)
        ) or "خدمة"
        start_time = (
            apt.appointment_time.strftime("%H:%M")
            if getattr(apt, "appointment_time", None)
            else ""
        )
        return {
            "id": apt.id,
            "customer_id": apt.customer_id,
            "customer_name": customer_name,
            "customer_phone": getattr(cust, "phone", "") if cust else "",
            "service_name": service_name,
            "appointment_date": str(apt.appointment_date) if getattr(apt, "appointment_date", None) else None,
            # `start_time`, not `appointment_time`.
            #
            # The frontend `QueueRow` interface declares `start_time` and the
            # row renders `item.start_time`, but this endpoint returned
            # `appointment_time` — so every queue row displayed `--:--` and the
            # barber could not see when any waiting customer was booked for.
            #
            # `/calendar`, `/schedule` and `/appointments/{id}` all already
            # returned `start_time`, which is what makes this a typo rather than
            # a deliberate shape difference. Both keys are emitted now: the new
            # one so the UI works, the old one so any caller still reading it
            # keeps working.
            "start_time": start_time,
            "appointment_time": start_time,
            "status": apt.status,
            "total_amount": _money(getattr(apt, "total_estimated_price", 0) or 0),
            "notes": apt.notes or "",
            "barber_id": apt.barber_id,
            "booking_source": getattr(apt, "booking_source", "shop"),
        }

    # Optional sort override (defaults to appointment_time asc).
    #
    # `sort` was resolved with `getattr(Appointment, sort_field, None)`, which
    # accepts *any* attribute of the class, not just columns -- `?sort=metadata`
    # and `?sort=__table__` reached `MetaData.desc()` and returned 500. Reflect
    # over a fixed allowlist instead.
    if sort:
        sort_field = sort.lstrip("-")
        desc = sort.startswith("-")
        col = _SORTABLE_QUEUE_COLUMNS.get(sort_field)
        if col is not None:
            waiting_q = waiting_q.order_by(col.desc() if desc else col.asc())
            completed_q = completed_q.order_by(col.desc() if desc else col.asc())
            waiting_rows = waiting_q.offset(eff_skip).limit(eff_limit).all()
            completed_rows = completed_q.offset(eff_skip).limit(eff_limit).all()
            return {
                "waiting": [_serialize_queue_apt(r) for r in waiting_rows],
                "completed": [_serialize_queue_apt(r) for r in completed_rows],
                "waiting_total": waiting_total,
                "completed_total": completed_total,
                "total": waiting_total + completed_total,
            }

    waiting_rows = waiting_q.order_by(Appointment.appointment_time.asc()).offset(eff_skip).limit(eff_limit).all()
    completed_rows = completed_q.order_by(Appointment.appointment_time.asc()).offset(eff_skip).limit(eff_limit).all()

    return {
        "waiting": [_serialize_queue_apt(r) for r in waiting_rows],
        "completed": [_serialize_queue_apt(r) for r in completed_rows],
        "waiting_total": waiting_total,
        "completed_total": completed_total,
        "total": waiting_total + completed_total,
    }




@router.post("/update-status/{appointment_id}")
async def update_service_status(
    appointment_id: int,
    status: str = Query(..., description="Target status"),
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Move an appointment to a new status.

    ## What this accepts now

    * An unknown value is a **422**, not a 200. Writing an arbitrary string into
      a status the rest of the app filters on silently removed the appointment
      from every queue.
    * A barber may only make the transitions in `_BARBER_TRANSITIONS`; anything
      else is a **409**. Un-completing a paid appointment, for instance, would
      un-count finished work.
    * Managers keep full access within `KNOWN_APPOINTMENT_STATUSES`, because
      they are the correction path for a stuck appointment.
    """
    appointment = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="Appointment not found")

    _assert_appointment_access(appointment, current_user)

    requested = (status or "").strip()
    new_status = STATUS_ALIASES.get(requested, requested)

    if new_status not in KNOWN_APPOINTMENT_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=(
                f"حالة غير معروفة: '{requested}'. "
                f"المسموح: {', '.join(sorted(KNOWN_APPOINTMENT_STATUSES))}"
            ),
        )

    # A session with no active service line cannot be paid: the POS would load
    # an empty cart. Refuse the transition here (the queue also repairs legacy
    # rows) so an empty "ready for payment" card can never be created again.
    if new_status == "ready_for_payment":
        has_active_service = (
            db.query(AppointmentService.id)
            .filter(
                AppointmentService.appointment_id == appointment.id,
                or_(
                    AppointmentService.is_active.is_(True),
                    AppointmentService.is_active.is_(None),
                ),
            )
            .first()
        )
        if has_active_service is None:
            raise HTTPException(
                status_code=409,
                detail=(
                    "لا يمكن إرسال جلسة بدون خدمات إلى الدفع — "
                    "أضف الخدمات أو أعد الجلسة إلى الاستقبال أو ألغها"
                ),
            )

    current = (appointment.status or "").strip()

    # A no-op is a success, not a conflict: the queue's optimistic refresh can
    # replay the transition the barber already made.
    if new_status == current:
        return {"status": "success", "new_status": current, "unchanged": True}

    is_supervisor = getattr(current_user, "role", None) in _SUPERVISOR_ROLES
    if not is_supervisor:
        allowed = _BARBER_TRANSITIONS.get(current, frozenset())
        if new_status not in allowed:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"لا يمكن الانتقال من '{current}' إلى '{new_status}'. "
                    f"المسموح: {', '.join(sorted(allowed)) or 'لا شيء'}"
                ),
            )

    # Shared transition matrix (same rules as the appointments endpoints):
    # aborting a service under way is a manager decision even on this board.
    if transition_permission_denied(
        getattr(current_user, "role", None), current, new_status
    ):
        raise HTTPException(
            status_code=403,
            detail="ليس لديك صلاحية لتنفيذ هذا الانتقال — يتطلب صلاحية مدير",
        )

    # Stamp the moment work actually began, so the workstation timer can be
    # rebuilt after a refresh. Only on the first transition into service: a
    # replay or a supervisor correction must not reset the clock on a job that
    # is already under way.
    if new_status == "in_progress" and current != "in_progress" and appointment.started_at is None:
        # UTC, not salon local. Every other timestamp in this schema is UTC
        # (SQLite writes CURRENT_TIMESTAMP that way), and a column that disagrees
        # with its neighbours is a three-hour trap for any future query that
        # compares the two. The workstation converts to the barber's clock when
        # it renders the timer, which is the right place for that conversion.
        appointment.started_at = utc_now_naive()

    appointment.status = new_status
    bump_appointment_version(appointment)
    db.add(appointment)
    db.commit()

    # Broadcast, so the queue updates the moment it changes rather than on the
    # next poll.
    #
    # The equivalent write in `appointments.py` and `invoices.py` broadcasts,
    # but this endpoint did not -- so the status a barber changes, which is the
    # single most common status change in the shop, was invisible to every
    # websocket listener: the cashier's board sat on a stale row and the barber's
    # own queue only moved when the 30s timer happened to fire.
    #
    # `barber_id` is included so a listener can ignore appointments belonging to
    # somebody else rather than refetching on every event in the shop.
    try:
        await manager.broadcast({
            "event": "appointment_status_changed",
            "appointment_id": appointment.id,
            "status": new_status,
            "old_status": current,
            "barber_id": appointment.barber_id,
        })
    except Exception:  # noqa: BLE001 - a failed broadcast must not fail the write
        logger.warning("status broadcast failed for appointment %s", appointment.id)

    return {"status": "success", "new_status": new_status, "previous_status": current}




@router.get("/calendar")
def get_barber_calendar(
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
    month: str = None,
) -> Any:
    """
    Get barber's appointments for calendar view.
    """
    barber_id = current_user.barber_id or current_user.employee_id
    if not barber_id:
        return {"appointments": []}

    from datetime import datetime, timedelta

    if month:
        year, month_num = map(int, month.split("-"))
        start_date = date(year, month_num, 1)
        if month_num == 12:
            end_date = date(year + 1, 1, 1) - timedelta(days=1)
        else:
            end_date = date(year, month_num + 1, 1) - timedelta(days=1)
    else:
        today = salon_now().date()
        start_date = date(today.year, today.month, 1)
        if today.month == 12:
            end_date = date(today.year + 1, 1, 1) - timedelta(days=1)
        else:
            end_date = date(today.year, today.month + 1, 1) - timedelta(days=1)

    appointments = db.query(Appointment).options(
        joinedload(Appointment.customer),
        selectinload(Appointment.services),
    ).filter(
        Appointment.barber_id == barber_id,
        Appointment.appointment_date >= start_date,
        Appointment.appointment_date <= end_date,
    ).order_by(Appointment.appointment_date.asc()).limit(1000).all()

    def _customer_name(apt) -> str:
        return (
            getattr(apt, "customer_name", None)
            or (apt.customer.first_name + " " + (apt.customer.last_name or "")).strip() if getattr(apt, "customer", None) else None
            or (apt.customer.name if getattr(getattr(apt, "customer", None), "name", None) else None)
            or "عميل نقدي"
        )

    def _service_name(apt) -> str:
        direct = getattr(apt, "service_name", None)
        if direct:
            return direct
        services = getattr(apt, "services", None) or []
        names = [getattr(s, "service_name_snapshot", "") for s in services if getattr(s, "service_name_snapshot", "")]
        if names:
            return ", ".join(names)
        single = getattr(apt, "service", None)
        if single is not None and getattr(single, "name", None):
            return single.name
        return "خدمة"

    return {
        "appointments": [
            {
                "id": apt.id,
                "customer_name": _customer_name(apt),
                "service_name": _service_name(apt),
                "appointment_date": str(apt.appointment_date),
                "start_time": getattr(apt, "start_time", None) or (apt.appointment_time.strftime("%H:%M") if getattr(apt, "appointment_time", None) else "09:00"),
                "status": apt.status,
                "total_amount": float(getattr(apt, "total_amount", None) or getattr(apt, "total_estimated_price", None) or 0),
                "notes": apt.notes or "",
            }
            for apt in appointments
        ]
    }




@router.get("/schedule")
def get_barber_schedule(
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
    date: str = None,
) -> Any:
    """The barber's schedule for a given date, or today when omitted.

    ## The shadowing bug this had

    The query parameter is called `date`, which shadows the `datetime.date`
    class imported at the top of this module. The fallback branch read:

        if date:
            target_date = datetime.strptime(date, "%Y-%m-%d").date()
        else:
            target_date = salon_now().date()      # <-- `date` is None here

    So the "or today" branch that the docstring promises called `.today()` on
    `None`, raising `TypeError` and returning **HTTP 500** for every caller that
    omitted the parameter — which the signature explicitly allows
    (`date: str = None`). The admin UI happens to always send a date, so the
    crash was latent rather than visible.

    `today()` is now called on the module-level alias, which the shadow cannot
    reach.
    """
    barber_id = current_user.barber_id or current_user.employee_id
    if not barber_id:
        return {"appointments": [], "working_hours": None}

    from datetime import datetime as _dt

    if date:
        try:
            target_date = _dt.strptime(date, "%Y-%m-%d").date()
        except ValueError:
            # A malformed date is the caller's mistake, not a server fault:
            # answer 422 rather than 500.
            raise HTTPException(
                status_code=422, detail="تاريخ غير صالح، المتوقع YYYY-MM-DD"
            )
    else:
        # `salon_now()` reads the salon's timezone, not the server's. The bare
        # `date.today()` this replaces put the whole schedule on the wrong day
        # between midnight and 03:00 Cairo time when the host is on UTC.
        target_date = salon_now().date()

    appointments = db.query(Appointment).options(
        joinedload(Appointment.customer),
        selectinload(Appointment.services),
    ).filter(
        Appointment.barber_id == barber_id,
        Appointment.appointment_date == target_date,
    ).order_by(Appointment.appointment_time.asc()).limit(200).all()

    # Get working hours
    from app.models.business_settings import BusinessSettings
    from app.core.working_hours import day_key, normalize_working_hours
    settings = db.query(BusinessSettings).first()
    day_name = day_key(target_date)
    working_hours = None
    if settings and settings.working_hours:
        working_hours = normalize_working_hours(settings.working_hours).get(day_name)

    return {
        "date": str(target_date),
        "day_name": day_name,
        "working_hours": working_hours,
        "appointments": [
            {
                "id": apt.id,
                "customer_name": (f"{apt.customer.first_name} {(apt.customer.last_name or '')}".strip() if apt.customer else "عميل نقدي"),
                "customer_phone": apt.customer.phone if apt.customer else "",
                "service_name": ", ".join(s.service_name_snapshot for s in (apt.services or []) if getattr(s, "service_name_snapshot", None)) or "خدمة",
                "start_time": apt.appointment_time.strftime("%H:%M") if apt.appointment_time else "09:00",
                "end_time": "",
                "status": apt.status,
                "total_amount": _money(apt.total_estimated_price),
                "notes": apt.notes or "",
                "is_walk_in": apt.booking_source == "walk_in",
            }
            for apt in appointments
        ]
    }




@router.get("/appointments/{appointment_id}")
def get_appointment_by_id(
    appointment_id: int,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """
    Get appointment details by ID for the barber's workstation.
    """
    barber_id = current_user.barber_id or current_user.employee_id
    if not barber_id:
        raise HTTPException(status_code=403, detail="Not authorized")

    appointment = db.query(Appointment).options(
        joinedload(Appointment.customer),
        selectinload(Appointment.services),
    ).filter(
        Appointment.id == appointment_id,
        Appointment.barber_id == barber_id
    ).first()

    if not appointment:
        raise HTTPException(status_code=404, detail="Appointment not found")

    return {
        "id": appointment.id,
        "customer_name": (f"{appointment.customer.first_name} {(appointment.customer.last_name or '')}".strip() if appointment.customer else "عميل نقدي"),
        "customer_phone": appointment.customer.phone if appointment.customer else "",
        "service_name": ", ".join(s.service_name_snapshot for s in (appointment.services or []) if getattr(s, "service_name_snapshot", None)) or "خدمة",
        "appointment_date": str(appointment.appointment_date),
        "start_time": appointment.appointment_time.strftime("%H:%M") if appointment.appointment_time else "",
        "end_time": "",
        "status": appointment.status,
        "total_amount": float(appointment.total_estimated_price or 0),
        "notes": appointment.notes or "",
        "is_walk_in": appointment.booking_source == "walk_in",
        # Previously hardcoded `None`, so the workstation's elapsed timer was
        # rebuilt as zero on every reload and a barber who refreshed mid-cut lost
        # track of the running time. Real value now, `None` only when the
        # service genuinely has not started.
        "started_at": appointment.started_at.isoformat() if appointment.started_at else None,
        # The pause state, for the same reason (BWS-05): the pause button used to
        # be a local-only flag, so a reload re-derived the elapsed time from
        # `started_at` alone and the pause was forgotten. The workstation reads
        # these two together with `started_at`; `timer_paused_at` set means the
        # clock is frozen, and `timer_paused_ms` is the paused time already
        # banked from earlier pause/resume cycles.
        "timer_paused_at": appointment.timer_paused_at.isoformat()
        if appointment.timer_paused_at
        else None,
        "timer_paused_ms": int(appointment.timer_paused_ms or 0),
        "total_estimated_duration_minutes": appointment.total_estimated_duration_minutes or 0,
    }




# ── Service timer: pause / resume ───────────────────────────────────────────
#
# The pause button used to set a React state variable and stop a local
# `setInterval`. Nothing on the server knew about it, so any reload (or the
# queue refetch) rebuilt the elapsed time from `started_at` alone: the pause
# was forgotten, and the barber was shown a timer that had silently swallowed
# every minute they had stepped away (BWS-05).
#
# The pause is now server state, read back by `GET /appointments/{id}`:
#
#   timer_paused_at  set while paused, NULL while running
#   timer_paused_ms  accumulated paused milliseconds
#
# Two columns rather than one because a service can be paused more than once:
# the *instant* of the current pause has to be distinct from the *duration*
# already banked from previous ones.

@router.post("/appointments/{appointment_id}/timer/pause")
def pause_service_timer(
    appointment_id: int,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Freeze the workstation's service timer for this appointment.

    409 when there is nothing to freeze: either the service never started
    (`started_at IS NULL`, so the timer was never running) or it is already
    paused. Both are a client that acted twice — a double tap on a phone in a
    busy shop is not exceptional — and neither may be answered with a second
    `timer_paused_at`, because that would move the freeze instant forward and
    under-count the pause.
    """
    appointment = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="الموعد غير موجود")
    _assert_appointment_access(appointment, current_user)

    if appointment.started_at is None:
        raise HTTPException(
            status_code=409,
            detail="لا يمكن إيقاف المؤقت قبل بدء الخدمة",
        )
    if appointment.timer_paused_at is not None:
        raise HTTPException(
            status_code=409,
            detail="المؤقت متوقف بالفعل",
        )

    appointment.timer_paused_at = utc_now_naive()
    bump_appointment_version(appointment)
    db.add(appointment)
    db.commit()

    return {
        "status": "success",
        "timer_paused_at": appointment.timer_paused_at.isoformat(),
        "timer_paused_ms": int(appointment.timer_paused_ms or 0),
    }




@router.post("/appointments/{appointment_id}/timer/resume")
def resume_service_timer(
    appointment_id: int,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Restart the timer and bank the paused stretch into `timer_paused_ms`.

    409 when the timer was not paused: resuming a running timer would add a
    zero-length pause, and — worse — would clear a `timer_paused_at` that was
    never set, so the error is the honest answer rather than a silent no-op
    that makes the client think something happened.
    """
    appointment = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="الموعد غير موجود")
    _assert_appointment_access(appointment, current_user)

    paused_at = appointment.timer_paused_at
    if paused_at is None:
        raise HTTPException(
            status_code=409,
            detail="المؤقت يعمل بالفعل",
        )

    # Naive UTC on both sides: `started_at` and `timer_paused_at` are written by
    # `utc_now_naive()`. `as_utc_naive` normalises what the engine hands back —
    # SQLite gives naive, PostgreSQL gives aware for a `timestamptz` — so the
    # subtraction below is a duration rather than a TypeError.
    now = utc_now_naive()
    elapsed_ms = int((now - as_utc_naive(paused_at)).total_seconds() * 1000)
    # Floor, and never negative: a clock stepped backwards (NTP correction, a VM
    # resumed from a snapshot) must not subtract time from a barber's day.
    if elapsed_ms < 0:
        elapsed_ms = 0

    appointment.timer_paused_ms = int(appointment.timer_paused_ms or 0) + elapsed_ms
    appointment.timer_paused_at = None
    bump_appointment_version(appointment)
    db.add(appointment)
    db.commit()

    return {
        "status": "success",
        "timer_paused_at": None,
        "timer_paused_ms": int(appointment.timer_paused_ms or 0),
    }
