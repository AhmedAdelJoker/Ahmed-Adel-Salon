"""Appointment analytics router.

Registered before the CRUD router so `/appointments/analytics` is matched
before `/{appointment_id}`. Aggregation lives in
`app.services.appointments.analytics`.
"""
from datetime import date

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_any_staff
from app.db.session import get_db
from app.models.user import User
from app.schemas.appointment import AppointmentAnalytics
from app.services.appointments.analytics import get_appointment_analytics

router = APIRouter(prefix="/appointments", tags=["Appointments"])


@router.get("/analytics", response_model=AppointmentAnalytics)
def appointment_analytics(
    date_filter: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    barber_id = None
    if current_user.role == "barber":
        barber_id = getattr(current_user, "barber_id", None) or getattr(
            current_user, "employee_id", None
        )
        if not barber_id:
            return AppointmentAnalytics()
    return get_appointment_analytics(
        db, date_filter, start_date, end_date, barber_id=barber_id
    )
