"""Punch writes: manual register, correction and removal endpoints.
Mounted via barber_presence_core."""

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.clock import salon_now
from app.core.rate_limit import rate_limit
from app.db.session import get_db
from app.api.deps import require_cashier_manager_owner, require_owner_manager_or_accountant
from app.models.user import User
from app.schemas.attendance import CorrectPunchRequest
from app.services.activity_log_service import log_activity
from app.services.attendance_service import (
    apply_punch,
    correct_punch,
    get_employee_status as _get_employee_status,
    remove_punch,
)
from app.services.websocket import manager

router = APIRouter(prefix="/barber-presence", tags=["Attendance"])

@router.post("/register")
async def manual_register(
    employee_id: int = Query(...),
    status_type: str = Query(...),
    timestamp: str | None = Query(None),
    late_reason: str | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """تسجيل يدوي - المدير/المالك/الكاشير.

    The full state machine, late policy and penalty accounting live in
    `app.services.attendance_service.apply_punch` — shared with the fingerprint
    endpoint so both paths cannot drift.
    """
    if timestamp:
        try:
            dt = datetime.fromisoformat(timestamp)
        except ValueError:
            raise HTTPException(status_code=400, detail="تنسيق الوقت غير صحيح")
    else:
        dt = salon_now()

    result = apply_punch(
        db,
        employee_id=employee_id,
        status_type=status_type,
        dt=dt,
        late_reason=late_reason,
        source="manual",
    )

    # A hand-made punch (possibly back-dated via `timestamp`) is money-
    # adjacent: it can create a late penalty. It used to leave no trace of
    # WHO recorded it — the audit log now carries actor, employee, type
    # and the exact stamp that was written.
    actor = (
        getattr(current_user, "full_name", None)
        or getattr(current_user, "username", None)
        or current_user.id
    )
    log_activity(
        db,
        user_id=current_user.id,
        action="MANUAL_ATTENDANCE",
        entity_type="Attendance",
        entity_id=str(employee_id),
        description=(
            f"تسجيل {status_type} للموظف {result['employee_name']} يدوياً "
            f"بواسطة {actor} في {dt.isoformat()}"
        ),
    )

    # Broadcast attendance update via WebSocket
    try:
        updated_status = _get_employee_status(db, employee_id)
        await manager.broadcast({
            "event": "attendance_update",
            "employee_id": employee_id,
            "current_status": updated_status["current_status"],
            "total_worked_hours": updated_status["total_worked_hours"],
            "total_worked_minutes": updated_status["total_worked_minutes"],
            "is_late": updated_status["is_late"],
            "late_reason": updated_status["late_reason"],
            "last_log": updated_status["last_log"],
        })
    except Exception:
        pass  # Don't fail the request if WebSocket fails

    return result


@router.patch(
    "/logs/{log_id}/correct",
    dependencies=[
        Depends(rate_limit("attendance_correct", max_requests=30, window_seconds=60))
    ],
)
def correct_punch_endpoint(
    log_id: int,
    payload: CorrectPunchRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """تصحيح بصمة مسجلة — نوع/وقت/سبب تأخير، مع إعادة حساب التأخير والجزاء.

    Management-only (the same gate as penalty edits): a correction moves
    money. The engine validates the resulting day sequence and heals the
    linked auto-penalty; this endpoint writes the audit snapshot.
    """
    new_dt = None
    raw_ts = payload.timestamp
    if raw_ts:
        try:
            new_dt = datetime.fromisoformat(str(raw_ts))
        except ValueError:
            raise HTTPException(status_code=400, detail="تنسيق الوقت غير صحيح")

    result = correct_punch(
        db,
        log_id,
        new_status=payload.status_type or payload.status,
        new_dt=new_dt,
        late_reason=payload.late_reason,
        reason=payload.reason,
    )

    log_activity(
        db,
        user_id=current_user.id,
        action="CORRECT_ATTENDANCE",
        entity_type="Attendance",
        entity_id=str(log_id),
        description=(
            f"تصحيح بصمة #{log_id} للموظف {result['employee_name']}: "
            f"{result['before']['status']} {result['before']['at']} ← "
            f"{result['after']['status']} {result['after']['at']} | "
            f"الجزاء: {result['penalty']} | السبب: {result['reason']}"
        ),
    )

    return result


@router.delete(
    "/logs/{log_id}",
    dependencies=[
        Depends(rate_limit("attendance_remove", max_requests=30, window_seconds=60))
    ],
)
def remove_punch_endpoint(
    log_id: int,
    reason: str = Query(..., min_length=5),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """حذف بصمة نهائياً (لم تحدث) مع شفاء جزائها المرتبط وتسجيل السبب."""
    result = remove_punch(db, log_id, reason=reason)

    log_activity(
        db,
        user_id=current_user.id,
        action="REMOVE_ATTENDANCE",
        entity_type="Attendance",
        entity_id=str(log_id),
        description=(
            f"حذف بصمة #{log_id} للموظف {result['employee_name']}: "
            f"{result['before']['status']} {result['before']['at']} | "
            f"الجزاء: {result['penalty']} | السبب: {result['reason']}"
        ),
    )

    return result
