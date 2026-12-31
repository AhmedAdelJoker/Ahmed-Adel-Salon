from fastapi.middleware.cors import CORSMiddleware
from fastapi import APIRouter, Depends, HTTPException, Response, status, Query
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func, and_, or_
from typing import List, Optional

from app.core.clock import salon_now, utc_now_naive
from app.services import payroll_service
from app.services.expense_governance import OPEN_EDIT_STATUSES, ensure_month_open
from app.services.payroll_realtime import publish_payroll_event

from app.db.session import get_db
<<<<<<< Updated upstream
from app.api.deps import require_owner_or_manager
=======
from app.api.deps import require_manage_employees, require_owner_manager_or_accountant
>>>>>>> Stashed changes
from app.models.user import User
from app.models.employee import Employee
from app.models.salary_advance import SalaryAdvance
from app.schemas.salary_advance import (
    SalaryAdvanceCreate, SalaryAdvanceRead, SalaryAdvanceUpdate
)

router = APIRouter(prefix="/salary-advances", tags=["Salary Advances"])

@router.get("", response_model=List[SalaryAdvanceRead])
def list_salary_advances(
    response: Response = None,
    db: Session = Depends(get_db),
    employee_id: Optional[int] = None,
    is_deducted: Optional[bool] = None,
    skip: int = Query(0, ge=0),
    # Bounded like every other list here (was an open .all()); the payroll
    # panel reads well under this, and X-Total-Count says when there is more.
    limit: int = Query(500, ge=1, le=500),
    current_user: User = Depends(require_owner_or_manager)
):
    query = db.query(SalaryAdvance).options(joinedload(SalaryAdvance.employee))
    
    if employee_id:
        query = query.filter(SalaryAdvance.employee_id == employee_id)
    if is_deducted is not None:
        query = query.filter(SalaryAdvance.is_deducted == is_deducted)

    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        
    results = query.order_by(SalaryAdvance.advance_date.desc()).offset(skip).limit(limit).all()
    
    # Map employee name for read schema
    for res in results:
        res.employee_name = res.employee.full_name if res.employee else "Unknown"
        
    return results

from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest

@router.post("", response_model=SalaryAdvanceRead, status_code=status.HTTP_201_CREATED)
def create_salary_advance(
    payload: SalaryAdvanceCreate,
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user: User = Depends(require_owner_or_manager)
=======
    current_user: User = Depends(require_manage_employees)
>>>>>>> Stashed changes
):
    # Verify employee exists
    employee = db.query(Employee).filter(Employee.id == payload.employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    advance_date = payload.advance_date or utc_now_naive()
    advance_day = (payload.advance_date or salon_now()).date()
    ensure_month_open(db, advance_day, "إضافة سلفة ومصروفها")
    # A salary advance dated inside a locked payroll period would change a
    # sealed payslip's deduction without touching the payslip itself.
    try:
        payroll_service.ensure_payroll_period_open(db, advance_day.year, advance_day.month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
        
    db_obj = SalaryAdvance(
        **payload.model_dump(),
        created_by_id=current_user.id
    )
    db.add(db_obj)
    db.flush()
    
    expense = Expense(
        title=f"سلفة موظف: {employee.full_name}",
        description=f"سلفة نقدية. {payload.description or ''}",
        amount=float(payload.amount),
        category="سلف",
        payment_method="cash",
        expense_date=advance_date,
        business_date=advance_day,
        status="approved",
        reference_type="salary_advance",
        reference_id=db_obj.id,
        created_by_user_id=current_user.id,
    )
    db.add(expense)
    db.flush()

    from app.crud.core_business import create_cash_transaction
    try:
        create_cash_transaction(
            db,
            direction="out",
            amount=float(payload.amount),
            transaction_type="salary_advance",
            payment_method="cash",
            notes=f"صرف سلفة: {employee.full_name}",
            user_id=current_user.id,
            reference_type="salary_advance",
            reference_id=db_obj.id,
            reference_no=f"ADV-{db_obj.id}",
            employee_id=employee.id,
            commit=False,
        )
    except ValueError as e:
        # Overdraft — the whole request fails atomically with a clear 400.
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

    db.commit()
    db.refresh(db_obj)

    publish_payroll_event(
        "payroll_advance_created",
        year=advance_day.year,
        month=advance_day.month,
        record_id=db_obj.id,
        actor_id=current_user.id,
    )
    db_obj.employee_name = employee.full_name
    return db_obj

@router.delete("/{advance_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_salary_advance(
    advance_id: int,
    db: Session = Depends(get_db),
<<<<<<< Updated upstream
    current_user: User = Depends(require_owner_or_manager)
=======
    current_user: User = Depends(require_manage_employees)
>>>>>>> Stashed changes
):
    # Lock the advance while its linked expense and cash reversal are rewritten;
    # two concurrent deletes must not both create a reversal.
    from app.core.locking import lock_one

    db_obj = lock_one(db, SalaryAdvance, advance_id)
    if not db_obj:
        raise HTTPException(status_code=404, detail="السلفة غير موجودة")
        
    if db_obj.is_deducted:
        raise HTTPException(
            status_code=400,
            detail="لا يمكن حذف سلفة تم خصمها بالفعل من الراتب"
        )

    advance_day = db_obj.advance_date
    if advance_day is not None:
        try:
            payroll_service.ensure_payroll_period_open(db, advance_day.year, advance_day.month)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    linked_expense = (
        db.query(Expense)
        .filter(
            Expense.reference_type == "salary_advance",
            Expense.reference_id == db_obj.id,
        )
        .first()
    )
    if linked_expense:
        ensure_month_open(
            db,
            linked_expense.business_date or linked_expense.expense_date or linked_expense.created_at,
            "حذف مصروف سلفة",
        )
        pending_edit = (
            db.query(ExpenseEditRequest)
            .filter(
                ExpenseEditRequest.expense_id == linked_expense.id,
                ExpenseEditRequest.status.in_(OPEN_EDIT_STATUSES),
            )
            .first()
        )
        if pending_edit:
            raise HTTPException(status_code=409, detail="يوجد طلب تعديل قيد المراجعة لمصروف السلفة")
        db.delete(linked_expense)

    from app.crud.core_business import (
        create_cash_transaction,
        find_existing_cash_transaction,
    )
    original_transaction = find_existing_cash_transaction(
        db,
        reference_type="salary_advance",
        reference_id=db_obj.id,
        transaction_type="salary_advance",
    )
    if original_transaction:
        create_cash_transaction(
            db,
            direction="in",
            amount=float(original_transaction.amount),
            transaction_type="salary_advance_reversal",
            payment_method=original_transaction.payment_method or "cash",
            notes=f"عكس سلفة رقم {db_obj.id}",
            user_id=current_user.id,
            reference_type="salary_advance",
            reference_id=db_obj.id,
            reference_no=f"ADV-REV-{db_obj.id}",
            employee_id=db_obj.employee_id,
            commit=False,
        )

    db.delete(db_obj)
    db.commit()
    if advance_day is not None:
        publish_payroll_event(
            "payroll_advance_deleted",
            year=advance_day.year,
            month=advance_day.month,
            record_id=advance_id,
            actor_id=current_user.id,
        )
    return None



