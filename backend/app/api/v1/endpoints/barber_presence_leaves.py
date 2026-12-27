"""Leave request endpoints. Mounted by the barber_presence facade."""

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.api.deps import require_any_staff, require_owner_manager_or_accountant
from app.api.v1.endpoints.barber_presence_common import (
    LEAVE_MANAGE_ROLES,
    _employee_id_for_user,
    _require_employee_scope,
)
from app.models.employee import Employee
from app.models.leave_request import LeaveRequest
from app.schemas.attendance import CreateLeaveRequest, LeaveStatusUpdateRequest
from app.models.user import User
from app.services.activity_log_service import log_activity

router = APIRouter(prefix="/barber-presence", tags=["Attendance"])

@router.get("/leaves")
def get_leaves(
    status: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    query = db.query(LeaveRequest).options(joinedload(LeaveRequest.employee))
    if current_user.role == "barber":
        query = query.filter(
            LeaveRequest.employee_id == _employee_id_for_user(current_user)
        )
    elif current_user.role not in LEAVE_MANAGE_ROLES:
        raise HTTPException(status_code=403, detail="ليس لديك صلاحية لعرض الإجازات")
    if status:
        query = query.filter(LeaveRequest.status == status)
    leaves = query.order_by(LeaveRequest.created_at.desc()).all()
    return [
        {
            "id": leave.id,
            "employee_id": leave.employee_id,
            "employee_name": leave.employee.full_name if leave.employee else "موظف غير معروف",
            "type": leave.type,
            "start_date": str(leave.start_date),
            "end_date": str(leave.end_date),
            "reason": leave.reason,
            "status": leave.status,
            "created_at": str(leave.created_at),
        }
        for leave in leaves
    ]


@router.post("/leaves")
def create_leave(
    payload: CreateLeaveRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    # NOTE: validate up front — missing fields used to 500 on NOT NULL constraints.
    if not payload.employee_id or not payload.start_date or not payload.end_date:
        raise HTTPException(
            status_code=400,
            detail="يجب إدخال الموظف وتاريخي البداية والنهاية",
        )
    _require_employee_scope(current_user, int(payload.employee_id))
    # NOTE: Date columns need real date objects — raw strings 500 on sqlite.
    try:
        start_date = payload.start_date if isinstance(payload.start_date, date) else date.fromisoformat(str(payload.start_date))
        end_date = payload.end_date if isinstance(payload.end_date, date) else date.fromisoformat(str(payload.end_date))
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=400,
            detail="التاريخان يجب أن يكونا بصيغة YYYY-MM-DD",
        )
    # The guards the rest of the system assumes: a leave cannot end before it
    # starts, the type is one of the known kinds, the employee exists, and
    # two open requests for the same person cannot cover the same days
    # (an overlap used to be accepted silently and double-counted in
    # absence detection).
    leave_type = payload.type or "vacation"
    if leave_type not in ("vacation", "sick", "other"):
        raise HTTPException(status_code=400, detail="نوع الإجازة غير صحيح")
    if end_date < start_date:
        raise HTTPException(
            status_code=400, detail="تاريخ نهاية الإجازة لا يمكن أن يكون قبل تاريخ البداية"
        )
    employee = db.query(Employee).filter(Employee.id == payload.employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")
    overlap = (
        db.query(LeaveRequest.id)
        .filter(
            LeaveRequest.employee_id == payload.employee_id,
            LeaveRequest.status.in_(["pending", "approved"]),
            LeaveRequest.start_date <= end_date,
            LeaveRequest.end_date >= start_date,
        )
        .first()
    )
    if overlap:
        raise HTTPException(
            status_code=409, detail="توجد إجازة متداخلة لهذا الموظف في نفس الفترة"
        )
    leave = LeaveRequest(
        employee_id=payload.employee_id,
        type=leave_type,
        start_date=start_date,
        end_date=end_date,
        reason=payload.reason,
        status="pending",
    )
    db.add(leave)
    db.commit()
    db.refresh(leave)
    return {
        "id": leave.id,
        "employee_id": leave.employee_id,
        "type": leave.type,
        "start_date": str(leave.start_date),
        "end_date": str(leave.end_date),
        "reason": leave.reason,
        "status": leave.status,
    }


@router.patch("/leaves/{leave_id}")
def update_leave_status(
    leave_id: int,
    payload: LeaveStatusUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    leave = db.query(LeaveRequest).filter(LeaveRequest.id == leave_id).first()
    if not leave:
        raise HTTPException(status_code=404, detail="الطلب غير موجود")
    # A decision, not a free-form field write: the status vocabulary is
    # closed, and once a request is decided it stays decided — flipping
    # approved back to pending (or to any string) used to be accepted with
    # no trace in the activity log.
    new_status = payload.status if payload.status is not None else leave.status
    if new_status not in ("pending", "approved", "rejected"):
        raise HTTPException(status_code=422, detail="حالة الطلب غير صحيحة")
    if new_status == leave.status:
        return {"id": leave.id, "status": leave.status, "message": "تم تحديث الطلب"}
    if leave.status != "pending":
        raise HTTPException(status_code=409, detail="تم حسم الطلب بالفعل ولا يمكن تغيير قراره")
    previous_status = leave.status
    leave.status = new_status
    db.commit()
    db.refresh(leave)
    log_activity(
        db,
        user_id=current_user.id,
        action="LEAVE_STATUS",
        entity_type="LeaveRequest",
        entity_id=str(leave.id),
        description=f"تغيير حالة إجازة الموظف #{leave.employee_id} من {previous_status} إلى {new_status}",
    )
    return {"id": leave.id, "status": leave.status, "message": "تم تحديث الطلب"}
