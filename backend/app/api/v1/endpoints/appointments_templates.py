"""Saved appointment templates router.

Registered before the CRUD router so `/appointments/templates` is matched
before `/{appointment_id}`.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_any_staff, require_cashier_manager_owner_write
from app.db.session import get_db
from app.models.user import User
from app.schemas.appointment import AppointmentTemplateList
from app.services.appointments.templates import list_templates, replace_templates

router = APIRouter(prefix="/appointments", tags=["Appointments"])


@router.get("/templates", response_model=AppointmentTemplateList)
def get_appointment_templates(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    return list_templates(db)


@router.put("/templates", response_model=AppointmentTemplateList)
def put_appointment_templates(
    payload: AppointmentTemplateList,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    return replace_templates(db, payload, current_user)
