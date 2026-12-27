"""Barber self-service API facade.

The implementation lives in focused sibling modules, following the
barber_presence precedent:

* ``barber_money``        — stats, earnings summary, commissions, charts, tips
* ``barber_queue``        — today's queue, status transitions, calendar,
  schedule, appointment detail, timer pause/resume
* ``barber_clients_api``  — my clients (list/create/update) and working hours
* ``barber_notifications``— the six notification switches
* ``barber_common``       — shared helpers (money rounding, period windows,
  payloads, the status-transition tables)

This module keeps the historical import path
(``from app.api.v1.endpoints.barber import router``) so the registration in
``api.py`` is unchanged, and re-exports ``_commission`` / ``_rate_decimal``
because ``test_barber_dashboard`` imports them from here.
"""

import logging

from fastapi import APIRouter

from app.api.v1.endpoints.barber_clients_api import router as _clients_router
from app.api.v1.endpoints.barber_common import _commission, _rate_decimal  # noqa: F401
from app.api.v1.endpoints.barber_money import router as _money_router
from app.api.v1.endpoints.barber_notifications import router as _notifications_router
from app.api.v1.endpoints.barber_queue import router as _queue_router

router = APIRouter()
logger = logging.getLogger(__name__)
router.include_router(_money_router)
router.include_router(_queue_router)
router.include_router(_clients_router)
router.include_router(_notifications_router)

__all__ = ["router", "_commission", "_rate_decimal"]
