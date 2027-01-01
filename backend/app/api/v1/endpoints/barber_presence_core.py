"""Attendance core facade — board reads, punch writes, analytics/settings.

Implementation lives in focused sibling modules (the same facade pattern
as ``barber_presence.py`` and ``products.py``):

* ``barber_presence_board``     — absence-today, current board, employee
  detail, month register, earliest-date, history
* ``barber_presence_register``  — manual register, punch correct/remove
* ``barber_presence_analytics`` — analytics aggregates + working-hours
  and late-policy settings endpoints

This module keeps the historical import path
(``barber_presence.py`` includes this router); route order is preserved
(board reads first, then writes, then analytics/settings).
"""

from fastapi import APIRouter

from app.api.v1.endpoints.barber_presence_analytics import router as _analytics_router
from app.api.v1.endpoints.barber_presence_board import router as _board_router
from app.api.v1.endpoints.barber_presence_register import router as _register_router

router = APIRouter()
router.include_router(_board_router)
router.include_router(_register_router)
router.include_router(_analytics_router)
