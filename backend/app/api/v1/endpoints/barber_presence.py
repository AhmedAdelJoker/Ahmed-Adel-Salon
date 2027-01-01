"""Attendance (barber presence) API facade.

The implementation lives in focused sibling modules, following the
products split precedent:

* ``barber_presence_core``     — absence-today, month register, current
  board, manual register, punch correct/remove, analytics, working
  hours, history
* ``barber_presence_penalties`` — penalty list/manual create/PIN
  waive+edit and the absence-penalty backfill
* ``barber_presence_leaves``   — leave requests (list/create/decide)
* ``barber_presence_imports``  — biometric & Excel punch imports
* ``barber_presence_common``   — shared helpers (scope, work-days bulk
  loader, sheet parsing/import engine)

This module keeps the historical import path
(``from app.api.v1.endpoints.barber_presence import router``) so the
registration in ``api.py`` is unchanged. The punch engine itself stays
single-sourced in ``app.services.attendance_service``.
"""

from fastapi import APIRouter

from app.api.v1.endpoints.barber_presence_core import router as _core_router
from app.api.v1.endpoints.barber_presence_imports import router as _imports_router
from app.api.v1.endpoints.barber_presence_leaves import router as _leaves_router
from app.api.v1.endpoints.barber_presence_penalties import router as _penalties_router

router = APIRouter()
router.include_router(_core_router)
router.include_router(_penalties_router)
router.include_router(_leaves_router)
router.include_router(_imports_router)
