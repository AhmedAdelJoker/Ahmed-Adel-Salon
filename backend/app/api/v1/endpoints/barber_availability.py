from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.api.deps import require_owner_manager_or_accountant
from app.models.user import User
from app.models.employee import Employee
from app.models.employee_working_hour import EmployeeWorkingHour
from app.schemas.availability import (
    BarberWorkingHourCreate,
    BarberWorkingHourRead,
)

router = APIRouter(prefix="/barber-availability", tags=["Barber Availability"])


def _ensure_employee(db: Session, employee_id: int) -> None:
    """Reject requests for non-existent employees."""
    if not db.query(Employee).filter(Employee.id == employee_id).first():
        raise HTTPException(status_code=404, detail="الحلاق غير موجود")


@router.get("/{barber_id}/working-hours", response_model=list[BarberWorkingHourRead])
def list_working_hours(
    barber_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    # Phase 2: single Employee lookup. The old `Barber` fallback is gone — it
    # was an alias of Employee, so it could never find a row the first query
    # had missed. It only cost an extra round-trip on every 404.
    _ensure_employee(db, barber_id)
    return (
        db.query(EmployeeWorkingHour)
        .filter(EmployeeWorkingHour.employee_id == barber_id)
        .order_by(EmployeeWorkingHour.day_of_week.asc())
        .all()
    )


@router.post(
    "/working-hours",
    response_model=BarberWorkingHourRead,
    status_code=status.HTTP_201_CREATED,
)
def create_working_hour(
    payload: BarberWorkingHourCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    _ensure_employee(db, payload.barber_id)
    data = payload.model_dump()
    # Map legacy field to the unified schema
    data["employee_id"] = data.pop("barber_id")
    # Upsert: one row per employee per weekday (unique index). Re-posting a
    # day updates its hours instead of failing on the constraint.
    existing = (
        db.query(EmployeeWorkingHour)
        .filter(
            EmployeeWorkingHour.employee_id == data["employee_id"],
            EmployeeWorkingHour.day_of_week == data["day_of_week"],
        )
        .first()
    )
    if existing:
        existing.start_time = data["start_time"]
        existing.end_time = data["end_time"]
        existing.is_active = data.get("is_active", True)
        db.commit()
        db.refresh(existing)
        return existing
    row = EmployeeWorkingHour(**data)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


# Reading legacy time-offs here was retired with the legacy leave surface:
# managers
# now record days off as approved leave requests (POST /barber-presence/leaves
# with a manager decision), which the attendance and scheduler engines read.
# The GET above stays so historical legacy rows remain visible until drained.
