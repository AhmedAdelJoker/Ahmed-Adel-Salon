from datetime import date
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session, selectinload

<<<<<<< Updated upstream
from app.api.deps import require_owner_or_admin, require_owner_or_manager
=======
from app.api.deps import require_manage_employees, require_owner_or_admin, require_owner_manager_or_accountant
from app.core import payroll_idempotency as pidemp
>>>>>>> Stashed changes
from app.core.audit import audit_log
from app.core.clock import utc_now_naive
from app.db.session import get_db
from app.models.salary_discharge import SalaryDischarge, SalaryDischargeItem
from app.schemas.salary_discharge import (
    SalaryDischargeCreate,
    SalaryDischargeItemRead,
    SalaryDischargePayResult,
    SalaryDischargeRead,
)
from app.services import payroll_discharge_service as svc

router = APIRouter(prefix="/payroll/discharges", tags=["Payroll discharge"])

DISCHARGE_STATUSES = ("draft", "approved", "paid", "cancelled")


def _money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def _discharge_payload(discharge: SalaryDischarge) -> SalaryDischargeRead:
    return SalaryDischargeRead(
        id=discharge.id,
        month=discharge.month,
        year=discharge.year,
        status=discharge.status,
        notes=discharge.notes,
        approved_by=discharge.approver.username if discharge.approver else None,
        approved_at=discharge.approved_at,
        created_by=discharge.creator.username if discharge.creator else None,
        items=[
            SalaryDischargeItemRead(
                id=item.id,
                payroll_record_id=item.payroll_record_id,
                employee_id=item.employee_id,
                employee_name_snapshot=item.employee_name_snapshot,
                role_snapshot=item.role_snapshot,
                base_salary=_money(item.base_salary),
                commission_amount=_money(item.commission_amount),
                bonus_amount=_money(item.bonus_amount),
                deduction_amount=_money(item.deduction_amount),
                advance_amount=_money(item.advance_amount),
                net_salary=_money(item.net_salary),
                departure_day=item.departure_day,
                days_worked_in_month=item.days_worked_in_month,
                payroll_record_status=item.payroll_record.status if item.payroll_record else None,
                created_at=item.created_at,
            )
            for item in discharge.items
        ],
        total_net_salary=svc._item_total(discharge),
    )


def _require_month_elapsed(discharge: SalaryDischarge) -> None:
    """Salaries are approved after the month they cover has ended."""
    days_in_month = svc.days_in_month(discharge.year, discharge.month)
    month_end = date(discharge.year, discharge.month, days_in_month)
    if month_end >= utc_now_naive().date():
        raise HTTPException(
            status_code=400,
            detail="Approve the discharge after the month it covers has ended",
        )


@router.post("", response_model=SalaryDischargeRead, status_code=status.HTTP_201_CREATED)
def create_salary_discharge(
    payload: SalaryDischargeCreate,
    request: Request = None,
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user=Depends(require_owner_or_manager),
=======
    current_user=Depends(require_manage_employees),
>>>>>>> Stashed changes
):
    try:
        discharge = svc.build_discharge(db, payload.month, payload.year, payload.employee_ids, current_user.id)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))

    if payload.notes:
        discharge.notes = payload.notes
        db.commit()
    db.refresh(discharge)

    audit_log(
        db,
        request,
        current_user,
        action="create_salary_discharge",
        entity_type="salary_discharge",
        entity_id=discharge.id,
        description={
            "month": discharge.month,
            "year": discharge.year,
            "items": len(discharge.items),
            "total_net_salary": str(_discharge_payload(discharge).total_net_salary),
        },
    )
    return _discharge_payload(discharge)


@router.get("", response_model=List[SalaryDischargeRead])
def list_salary_discharges(
    db: Session = Depends(get_db),
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user=Depends(require_owner_or_manager),
):
    query = db.query(SalaryDischarge).options(selectinload(SalaryDischarge.items))
    if month is not None:
        query = query.filter(SalaryDischarge.month == month)
    if year is not None:
        query = query.filter(SalaryDischarge.year == year)
    if status_filter:
        if status_filter not in DISCHARGE_STATUSES:
            raise HTTPException(status_code=400, detail=f"Unknown discharge status: {status_filter}")
        query = query.filter(SalaryDischarge.status == status_filter)

    rows = query.order_by(SalaryDischarge.year.desc(), SalaryDischarge.month.desc()).offset(skip).limit(limit).all()
    return [_discharge_payload(row) for row in rows]


@router.get("/{discharge_id}", response_model=SalaryDischargeRead)
def get_salary_discharge(
    discharge_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(require_owner_or_manager),
):
    from sqlalchemy.orm import selectinload

    discharge = db.query(SalaryDischarge).options(selectinload(SalaryDischarge.items)).filter(SalaryDischarge.id == discharge_id).first()
    if not discharge:
        raise HTTPException(status_code=404, detail="Discharge not found")
    return _discharge_payload(discharge)


@router.post("/{discharge_id}/approve", response_model=SalaryDischargeRead)
def approve_salary_discharge(
    discharge_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user=Depends(require_owner_or_manager),
=======
    current_user=Depends(require_manage_employees),
>>>>>>> Stashed changes
):
    discharge = db.query(SalaryDischarge).filter(SalaryDischarge.id == discharge_id).first()
    if not discharge:
        raise HTTPException(status_code=404, detail="Discharge not found")
    _require_month_elapsed(discharge)

    try:
        svc.approve_discharge(db, discharge, approver=current_user)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))

    audit_log(
        db,
        request,
        current_user,
        action="approve_salary_discharge",
        entity_type="salary_discharge",
        entity_id=discharge.id,
        description={"status": discharge.status, "items": len(discharge.items)},
    )
    return _discharge_payload(discharge)


@router.post("/{discharge_id}/pay", response_model=SalaryDischargePayResult)
def pay_salary_discharge(
    discharge_id: int,
    payment_method: Optional[str] = None,
    idempotency_key: Optional[str] = Query(None),
    request: Request = None,
    db: Session = Depends(get_db),
    # Paying a whole month's discharge moves the same money as bulk payroll
    # pay, which is owner/admin only. The looser manager gate here let an
    # accountant build, approve and pay a month unaided.
    current_user=Depends(require_owner_or_admin),
):
    discharge = db.query(SalaryDischarge).filter(SalaryDischarge.id == discharge_id).first()
    if not discharge:
        raise HTTPException(status_code=404, detail="Discharge not found")

    key = pidemp.normalize_key(
        idempotency_key or (request.headers.get("Idempotency-Key") if request else None)
    )
    fp = None
    if key:
        fp = pidemp.fingerprint("pay_salary_discharge", {
            "discharge_id": discharge_id,
            "payment_method": str(payment_method or "cash").strip().lower(),
            # Immutable approved-sheet total (outcome["total_amount"] shrinks
            # when some records were already paid by another path).
            "total_amount": str(svc._item_total(discharge)),
        })
        replay = pidemp.find_replay(db, user_id=current_user.id, key=key, action="pay_salary_discharge", fp=fp)
        if replay is not None:
            return replay

    try:
        outcome = svc.pay_discharge(db, discharge, payment_method=payment_method, user=current_user)
    except ValueError as exc:
        replay = pidemp.try_replay_after_failure(
            db, user_id=current_user.id, key=key, action="pay_salary_discharge", fp=fp
        )
        if replay is not None:
            return replay
        raise HTTPException(status_code=400, detail=str(exc))
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        raise HTTPException(status_code=500, detail=str(exc))

    response = jsonable_encoder(SalaryDischargePayResult(**outcome), by_alias=True)
    audit_log(
        db,
        request,
        current_user,
        action="pay_salary_discharge",
        entity_type="salary_discharge",
        entity_id=discharge.id,
        description={**outcome, **pidemp.audit_fields(key=key, fp=fp, response=response)},
    )
    return response


@router.post("/{discharge_id}/cancel", response_model=SalaryDischargeRead)
def cancel_salary_discharge(
    discharge_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user=Depends(require_owner_or_manager),
=======
    current_user=Depends(require_manage_employees),
>>>>>>> Stashed changes
):
    discharge = db.query(SalaryDischarge).filter(SalaryDischarge.id == discharge_id).first()
    if not discharge:
        raise HTTPException(status_code=404, detail="Discharge not found")

    try:
        svc.cancel_discharge(db, discharge)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))

    audit_log(
        db,
        request,
        current_user,
        action="cancel_salary_discharge",
        entity_type="salary_discharge",
        entity_id=discharge.id,
        description={"status": discharge.status},
    )
    return _discharge_payload(discharge)
