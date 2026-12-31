from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

<<<<<<< Updated upstream
from app.api.deps import require_owner_or_manager
=======
from app.api.deps import require_manage_employees, require_owner_manager_or_accountant
>>>>>>> Stashed changes
from app.db.session import get_db
from app.models.report_schedule import ReportSchedule
from app.models.user import User
from app.schemas.report_schedule import (
    VALID_CHANNELS,
    VALID_FREQUENCIES,
    VALID_REPORT_TYPES,
    ReportScheduleCreate,
    ReportScheduleRead,
    ReportScheduleUpdate,
)
from app.services.scheduled_reports import compute_next_run, run_due_schedules, run_schedule
from app.core.clock import utc_now_naive

router = APIRouter(prefix="/report-schedules", tags=["Report Schedules"])


def _validate(payload_frequency=None, payload_channel=None, payload_report_type=None) -> None:
    if payload_frequency is not None and payload_frequency not in VALID_FREQUENCIES:
        raise HTTPException(status_code=422, detail=f"frequency must be one of {VALID_FREQUENCIES}")
    if payload_channel is not None and payload_channel not in VALID_CHANNELS:
        raise HTTPException(status_code=422, detail=f"channel must be one of {VALID_CHANNELS}")
    if payload_report_type is not None and payload_report_type not in VALID_REPORT_TYPES:
        raise HTTPException(status_code=422, detail=f"report_type must be one of {VALID_REPORT_TYPES}")


def _dump_export_params(value) -> str | None:
    if value is None:
        return None
    import json

    return json.dumps(value)


@router.get("", response_model=list[ReportScheduleRead])
def list_schedules(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    return db.query(ReportSchedule).order_by(ReportSchedule.id.desc()).all()


@router.post("", response_model=ReportScheduleRead)
def create_schedule(
    payload: ReportScheduleCreate,
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user: User = Depends(require_owner_or_manager),
=======
    current_user: User = Depends(require_manage_employees),
>>>>>>> Stashed changes
):
    _validate(payload.frequency, payload.channel, payload.report_type)
    now = utc_now_naive()
    row = ReportSchedule(
        name=payload.name or "التقرير المالي الدوري",
        frequency=payload.frequency,
        channel=payload.channel,
        target_phone=payload.target_phone,
        is_active=payload.is_active,
        report_type=payload.report_type,
        export_params=_dump_export_params(payload.export_params),
        next_run_at=compute_next_run(payload.frequency, now),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.put("/{schedule_id}", response_model=ReportScheduleRead)
def update_schedule(
    schedule_id: int,
    payload: ReportScheduleUpdate,
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user: User = Depends(require_owner_or_manager),
=======
    current_user: User = Depends(require_manage_employees),
>>>>>>> Stashed changes
):
    row = db.query(ReportSchedule).filter(ReportSchedule.id == schedule_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Report schedule not found")
    _validate(payload.frequency, payload.channel, payload.report_type)
    data = payload.model_dump(exclude_none=True)
    if "export_params" in data:
        data["export_params"] = _dump_export_params(data["export_params"])
    frequency_changed = "frequency" in data and data["frequency"] != row.frequency
    for field_name, value in data.items():
        if hasattr(row, field_name):
            setattr(row, field_name, value)
    if frequency_changed:
        row.next_run_at = compute_next_run(row.frequency, utc_now_naive())
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.delete("/{schedule_id}", status_code=204)
def delete_schedule(
    schedule_id: int,
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user: User = Depends(require_owner_or_manager),
=======
    current_user: User = Depends(require_manage_employees),
>>>>>>> Stashed changes
):
    row = db.query(ReportSchedule).filter(ReportSchedule.id == schedule_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Report schedule not found")
    db.delete(row)
    db.commit()
    return None


@router.post("/{schedule_id}/run-now")
def run_schedule_now(
    schedule_id: int,
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user: User = Depends(require_owner_or_manager),
=======
    current_user: User = Depends(require_manage_employees),
>>>>>>> Stashed changes
):
    row = db.query(ReportSchedule).filter(ReportSchedule.id == schedule_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Report schedule not found")
    return run_schedule(db, row)


@router.post("/run-due")
def trigger_due_schedules(
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user: User = Depends(require_owner_or_manager),
=======
    current_user: User = Depends(require_manage_employees),
>>>>>>> Stashed changes
):
    """Manually trigger all due schedules (the APScheduler job calls this logic automatically)."""
    return {"results": run_due_schedules(db)}
