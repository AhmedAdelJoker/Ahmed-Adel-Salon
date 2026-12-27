"""Bulk appointment actions router (multi-select on the board).

Registered before the CRUD router so `/appointments/bulk-action` is matched
before `/{appointment_id}`. The rules live in
`app.services.appointments.bulk_actions`.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_any_staff
from app.db.session import get_db
from app.models.user import User
from app.schemas.appointment import (
    AppointmentBulkActionRequest,
    AppointmentBulkActionResponse,
)
from app.services.appointments.bulk_actions import run_bulk_action

router = APIRouter(prefix="/appointments", tags=["Appointments"])


@router.post("/bulk-action", response_model=AppointmentBulkActionResponse)
def bulk_action(
    payload: AppointmentBulkActionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    return run_bulk_action(db, payload, current_user)
