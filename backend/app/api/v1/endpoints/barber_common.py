"""Shared helpers for the barber routers.

Split out of the former monolithic
``barber.py`` along with the endpoint groups; see ``barber.py`` (the facade)
for the map.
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
logger = logging.getLogger(__name__)


def _day_start(day: date):
    """UTC instant of a salon calendar day's start (stored clock)."""
    return salon_day_bounds_utc(day)[0]




# ── Money ──────────────────────────────────────────────────────────────────
#
# Every monetary column in this project is `Numeric(10, 2)`, which SQLAlchemy
# hands back as a `Decimal`. Multiplying a `Decimal` by a `float` raises
# `TypeError` — both operand dunders return `NotImplemented`.
#
# That is not hypothetical: `earnings-summary` computed `Decimal * float` and
# returned HTTP 500 for every barber who had made a sale that day, while
# silently passing for one with no sales (the `or 0` fallback swapped the
# Decimal for an int). Commission is therefore calculated in `Decimal`
# throughout, and only converted to `float` at the JSON boundary.
#
# The helpers below exist so no endpoint has to remember that.

MONEY_EXP = Decimal("0.01")




def _dec(value: Any) -> Decimal:
    """Coerce anything (Decimal, float, int, str, None) to a Decimal.

    `float` is routed through `str` on purpose: `Decimal(0.1)` carries the
    binary error of the float it was built from, whereas `Decimal("0.1")` does
    not. At money scale that difference is real.
    """
    if isinstance(value, Decimal):
        return value
    if value is None:
        return Decimal("0")
    try:
        return Decimal(str(value))
    except Exception:
        return Decimal("0")




def _money(value: Any) -> float:
    """Quantise to 2dp and return a JSON-safe float.

    Quantising here rather than at the call site is what stops a figure like
    `33.33333333` reaching the barber's screen.
    """
    return float(_dec(value).quantize(MONEY_EXP, rounding=ROUND_HALF_UP))




def _rate_decimal(barber: Employee | None) -> Decimal:
    """The barber's commission rate as a Decimal fraction, e.g. `0.15`.

    A **0% rate is a real setting** -- a barber on straight salary earns no
    commission -- so it has to survive. The old `getattr(barber,
    "commission_rate", None) or 15` could not tell "no rate configured" apart
    from "configured as zero": `Decimal("0")` is falsy in Python, so a barber
    explicitly set to 0% was silently paid 15%. That inflated both the earnings
    summary and the commission rows. Default only when the column is NULL.
    """
    rate = getattr(barber, "commission_rate", None)
    percent = _dec(rate) if rate is not None else Decimal("15")
    return percent / Decimal("100")




def _commission(sales: Any, rate: Decimal) -> Decimal:
    return _dec(sales) * rate




def _period_bounds(reference: date, period: str) -> tuple[date, date]:
    """Return the inclusive `[start, end)` window for a named period.

    ## Why this exists

    The old code filtered with `func.date(created_at) >= start` and **no upper
    bound**, then built three periods by varying only the lower bound:

        today  = _sales(today)                 # >= today
        week   = _sales(today - 6 days)        # >= 6 days ago
        month  = _sales(today.replace(day=1))  # >= 1st of month

    So `week` was a superset of `today` and `month` a superset of `week` by
    construction — three cumulative-to-date numbers presented as three distinct
    periods, and "week" would silently absorb any invoice dated in the future.
    Each period now gets a real closed window.
    """
    if period == "today":
        return reference, reference + timedelta(days=1)
    if period == "week":
        # Rolling 7 days, ending today inclusive.
        return reference - timedelta(days=6), reference + timedelta(days=1)
    if period == "month":
        start = reference.replace(day=1)
        return start, reference + timedelta(days=1)
    if period == "year":
        start = reference.replace(month=1, day=1)
        return start, reference + timedelta(days=1)
    # Unknown period: treat as the rolling week rather than silently meaning
    # "everything ever", which is what an unmatched `else` used to do.
    return reference - timedelta(days=6), reference + timedelta(days=1)




# Which canonical payment method lands in which of the three buckets the
# frontend already charts. `normalize_payment_method` collapses the aliases
# (`card` -> `bank_card`, `wallet` -> `vodafone_cash`, `transfer` -> `instapay`),
# so matching on the normalised names covers both spellings.
_PAYMENT_BUCKETS = {
    "cash": "cash",
    "vodafone_cash": "transfer",
    "instapay": "transfer",
    "bank_card": "card",
}






class WorkingHoursPayload(BaseModel):
    working_hours: List[dict]




class TipPayload(BaseModel):
    amount: float




class NotificationSettingsPayload(BaseModel):
    """The barber's notification switches.

    Accepts **both** wire shapes, because the deployed client sends the flat one:

        {"new_appointment": false, "tips": true}          # what the client sends
        {"notifications": {"new_appointment": false}}    # the documented one

    `notifications` used to be a required field, which made the flat shape a
    hard `422` — the settings page could not save at all. It is optional here,
    and the handler falls back to the flat keys.
    """

    notifications: Optional[dict] = None

    # Captures the flat keys without re-declaring all six, so a new switch does
    # not need a schema change on both sides at once.
    model_config = ConfigDict(extra="allow")

    @property
    def flat(self) -> dict:
        """Every key that is not the envelope, lowercased."""
        return {
            k.lower(): v
            for k, v in (self.model_extra or {}).items()
            if k.lower() != "notifications"
        }




# The six switches `NotificationsTab` renders, with the defaults the profile
# page starts from. Anything outside this set is ignored on save, so a stray
# field cannot turn "no notifications" into a truthy master flag.
_DEFAULT_NOTIFICATIONS = {
    "new_appointment": True,
    "appointment_reminder": True,
    "appointment_cancelled": True,
    "shift_reminder": True,
    "tips": True,
    "marketing": False,
}




class ClientPayload(BaseModel):
    name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    notes: Optional[str] = None




# Columns the queue may be sorted by. An allowlist, not `getattr`, because the
# sort key is client-supplied and a class attribute that is not a column (say
# `metadata`) raises as soon as `.desc()` is called on it.
_SORTABLE_QUEUE_COLUMNS = {
    "appointment_time": Appointment.appointment_time,
    "appointment_date": Appointment.appointment_date,
    "status": Appointment.status,
    "created_at": Appointment.created_at,
    "total_estimated_price": Appointment.total_estimated_price,
}




def _resolve_barber_id(current_user) -> Optional[int]:
    return current_user.barber_id or current_user.employee_id




def _get_barber(db: Session, current_user) -> int:
    """Resolve the current user's employee id (kept db arg for call-site compat)."""
    barber_id = _resolve_barber_id(current_user)
    if not barber_id:
        raise HTTPException(status_code=404, detail="Barber profile not found")
    return barber_id




def _assert_appointment_access(appointment: Appointment, current_user) -> None:
    if current_user.role == "barber":
        barber_id = _resolve_barber_id(current_user)
        if barber_id != appointment.barber_id:
            raise HTTPException(status_code=403, detail="ليس لديك صلاحية لهذا الحجز")



# ── Appointment status ─────────────────────────────────────────────────────
#
# `Appointment.status` is a free-text column, so nothing stopped a caller
# writing any string into it. `POST /update-status/{id}?status=banana` returned
# 200 and stored "banana", after which the appointment disappeared from every
# queue, the schedule and the dashboard — the barber's work vanished with no
# error anywhere.
#
# Two guards now apply: the value must be a status the rest of the app knows,
# and a barber may only make the transitions their own workflow allows.

# Every status the rest of the codebase writes or filters on. Sourced from
# the appointment status flow (pending/confirmed/waiting/in_progress/
# ready_for_payment), `booking_pos_bridge` (in-service), `appointments`
# (cancelled, done) and `member_public` (completed).
KNOWN_APPOINTMENT_STATUSES = frozenset({
    "pending",
    "confirmed",
    "waiting",
    "in-service",
    "in_progress",
    "ready_for_payment",
    "completed",
    "cancelled",
    "no_show",
    "done",
})



# Aliases the UI may send that mean the canonical value above.
STATUS_ALIASES = {
    # The barber taps "finish"; the shop moves it to the POS queue as
    # "ready_for_payment". Preserved from the original implementation.
    "completed": "ready_for_payment",
    "started": "in_progress",
    "in-service": "in_progress",
    "in_service": "in_progress",
    "done": "completed",
    "cancel": "cancelled",
}



# What a barber may move an appointment *from*, per role in the queue.
#
# Managers are deliberately absent: they own the shop and can correct a status
# by hand, which is the escape hatch for a stuck appointment. Restricting them
# too would mean a barber could wedge an appointment that only a DBA could free.
_BARBER_TRANSITIONS: dict[str, frozenset] = {
    "pending": frozenset({"in_progress", "waiting", "confirmed", "cancelled", "no_show"}),
    "confirmed": frozenset({"in_progress", "waiting", "cancelled", "no_show"}),
    "waiting": frozenset({"in_progress", "confirmed", "cancelled", "no_show"}),
    "in_progress": frozenset({"ready_for_payment", "cancelled"}),
    # Terminal. `completed` here means "paid and closed" — reopening it would
    # un-count finished work and quietly inflate the dashboard's totals.
    "ready_for_payment": frozenset(),
    "completed": frozenset(),
    "done": frozenset(),
    "cancelled": frozenset(),
    "no_show": frozenset(),
}



# Roles allowed to set any known status, not just the barber workflow.
_SUPERVISOR_ROLES = frozenset({"manager", "admin", "owner"})




def _merged_notifications(raw: dict | None) -> dict:
    """Defaults under stored switches, restricted to the known six keys.

    Unknown keys are dropped on purpose: a stray field must never flip the
    derived master flag, and a stored payload from a newer client must not
    break this reader.
    """
    merged = _DEFAULT_NOTIFICATIONS.copy()
    if raw:
        merged.update({k: bool(v) for k, v in raw.items() if k in merged})
    return merged




def _tip_total(db: Session, employee_id: int, start: date, end: date) -> Decimal:
    """Sum of recorded tips for one barber in the closed window [start, end)."""
    return _dec(
        db.query(func.sum(AppointmentTip.amount))
        .filter(
            AppointmentTip.employee_id == employee_id,
            AppointmentTip.created_at >= _day_start(start),
            AppointmentTip.created_at < _day_start(end),
        )
        .scalar()
    )
