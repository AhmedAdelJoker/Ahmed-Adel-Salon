"""Barber notification settings (the six switches).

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
    NotificationSettingsPayload,
    _merged_notifications,
)
router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/notification-settings")
def read_notification_settings(
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """The caller's saved switches (defaults when nothing was ever saved).

    Read-only: unlike the PUT it never creates a Preference row, so merely
    opening the profile page does not write to the database. The master flag
    is derived from the merged switches exactly as the PUT derives it, so
    read and write can never disagree about `enabled`.
    """
    from app.models.preference import Preference

    pref = db.query(Preference).filter(Preference.user_id == current_user.id).first()
    merged = _merged_notifications(pref.notification_preferences if pref else None)
    return {"notifications": merged, "enabled": any(merged.values())}




@router.put("/notification-settings")
def save_notification_settings(
    payload: NotificationSettingsPayload,
    db: Session = Depends(deps.get_db),
    current_user: Any = Depends(deps.require_barber_or_manager),
) -> Any:
    """Save notification preferences for the barber.

    ## What was broken

    `NotificationSettingsPayload` declared a required `notifications: dict`, but
    the client PUTs the object **flat**:

        api.put("/barber/notification-settings", notifications)
        // -> {"new_appointment": false, "appointment_reminder": false, ...}

    Pydantic rejected it with `422 Field required`, so the barber could not
    save a single notification setting, ever. Verified live against a running
    instance.

    ## What is stored

    Both the granular switches (in the new `notification_preferences` JSON
    column) and the master flag, which is now *derived*: the shop may only
    notify a barber if at least one event channel is on. Writing a master flag
    independently is how the two drifted apart.
    """
    from app.models.preference import Preference

    # Accept either shape: a flat object of switches, or the documented
    # `{"notifications": {...}}` envelope. Both are in the wild — the flat one
    # is what the current client sends.
    raw = dict(payload.notifications or {})
    if not raw:
        # A flat body leaves `notifications` empty and lands in `model_extra`,
        # so the switches are read from there instead.
        raw = payload.flat

    pref = db.query(Preference).filter(Preference.user_id == current_user.id).first()
    if not pref:
        pref = Preference(user_id=current_user.id)
        db.add(pref)

    merged = _merged_notifications(raw)

    pref.notification_preferences = merged
    # Derived, not stored independently: one master flag that must agree with
    # the channels underneath it.
    pref.notifications_enabled = any(merged.values())

    db.commit()
    return {
        "message": "تم حفظ الإعدادات",
        "notifications": merged,
        "enabled": pref.notifications_enabled,
    }
