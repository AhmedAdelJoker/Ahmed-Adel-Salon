"""Employee domain operations shared by the HTTP endpoints.

These functions used to live inside ``endpoints/employees.py`` between the
route handlers, which made the archive rules impossible to exercise without
booting the whole router. They now sit behind a plain service boundary: the
router parses and authorizes, the service decides and writes (including the
atomic audit row, so the trail still commits with the change).
"""
from datetime import date as _date, datetime, timedelta
from decimal import Decimal
from typing import Optional

from fastapi import HTTPException, Request, status
from sqlalchemy import and_, case, func
from sqlalchemy.orm import Session

from app.core.audit import audit_log_atomic
from app.core.clock import salon_day_bounds_utc, salon_now, utc_now_naive, utc_to_salon_naive
from app.core.employee_rules import SERVICE_PROVIDER_JOB_TITLES, digits_only
from app.core.rbac import can_access
from app.models.employee import Employee
from app.models.employment_history import EmployeeCompensation, EmploymentContract
from app.models.employee_document import EmployeeDocument
from app.models.leave_request import LeaveRequest
from app.models.user import User
from app.schemas.employee import EmployeeArchiveRequest


def ensure_employee_mutable(
    db: Session,
    employee: Employee,
    current_user: User,
) -> None:
    if not employee.user_id:
        return
    linked_user = db.query(User).filter(User.id == employee.user_id).first()
    if linked_user and not can_access(linked_user.role, current_user.role):
        raise HTTPException(
            status_code=403,
            detail="لا يمكنك تعديل موظف مرتبط بدور أعلى من دورك",
        )


def ensure_identity_is_free(
    db: Session,
    *,
    phone: Optional[str] = None,
    national_id: Optional[str] = None,
    exclude_id: Optional[int] = None,
) -> None:
    """One person, one primary number and one national id.

    Two employees sharing a number means attendance and payouts land against
    the wrong person, and two rows sharing a national id is the duplicate a
    payroll audit finds months later. 409 rather than 400: the request is
    well-formed, it just conflicts with a record that already exists, and the
    message says exactly which one so the owner can go look.

    `phone` and `national_id` are expected already normalized by the schema
    (digits only, English numerals); they are normalized again here so a direct
    caller cannot skip it.
    """
    if phone:
        digits = digits_only(phone)
        query = db.query(Employee).filter(Employee.phone_primary == digits)
        if exclude_id is not None:
            query = query.filter(Employee.id != exclude_id)
        holder = query.first()
        if holder:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"رقم الجوال مسجل بالفعل للموظف: {holder.full_name}",
            )

    if national_id:
        digits = digits_only(national_id)
        query = db.query(Employee).filter(Employee.national_id == digits)
        if exclude_id is not None:
            query = query.filter(Employee.id != exclude_id)
        holder = query.first()
        if holder:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"رقم الهوية مسجل بالفعل للموظف: {holder.full_name}",
            )


def set_staff_login_enabled(db: Session, employee: Employee, *, enabled: bool) -> bool:
    """Open or close the staff login that travels with an employee row.

    Archiving used to leave it standing: the person had left the salon, their
    `users` row kept `is_active`, and every token they had already minted stayed
    usable. Rotation on the way out kills those sessions; restoring re-opens the
    account only because an owner asked for the person back by name.
    """
    if not employee.user_id:
        return False
    usr = db.query(User).filter(User.id == employee.user_id).first()
    if not usr:
        return False
    usr.is_active = enabled
    if not enabled:
        usr.token_version = int(usr.token_version or 0) + 1
    db.add(usr)
    return True


def archive_instant(effective_date: Optional[_date], hire_date: Optional[datetime]) -> datetime:
    """The instant to store as `archived_at` for an agreed last working day.

    Kept as the shop's own midnight expressed in UTC, which is what every other
    boundary in this codebase stores. A future date is rejected rather than
    stored: leaving is a fact about a day that has happened, and a `resigned`
    row with a future date silently hides the employee from today's schedule
    while the owner believes they still have a shift to cover.
    """
    if effective_date is None:
        return utc_now_naive()
    today = salon_now().date()
    if effective_date > today:
        raise HTTPException(
            status_code=400,
            detail="تاريخ آخر يوم عمل لا يمكن أن يكون في المستقبل",
        )
    if hire_date is not None:
        # Same convention as _history_start: the stored stamp is naive UTC, the
        # effective date is a business day — compare on the salon day of the hire.
        hire_day = utc_to_salon_naive(hire_date).date()
        if effective_date < hire_day:
            raise HTTPException(
                status_code=400,
                detail="تاريخ آخر يوم عمل لا يمكن أن يسبق تاريخ التعيين",
            )
    return salon_day_bounds_utc(effective_date)[0]


def _get_employee_or_404(db: Session, employee_id: int) -> Employee:
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")
    return employee


def archive_employee_record(
    db: Session,
    request: Optional[Request],
    current_user: User,
    employee_id: int,
    payload: EmployeeArchiveRequest,
) -> Employee:
    """Move an employee to the archive: they left the salon.

    Deliberately does **not** touch `show_in_pos` / `show_in_booking`. The old
    flow switched both off "so a return starts clean", but every operational
    surface already filters on `status == 'active'` and `is_active`, so the wipe
    hid nothing extra -- and restore never switched them back, so an employee
    who came back was invisible at the till and on the booking site until
    someone found the two switches again. The switches stay what the owner set
    them, because they describe a role, not an employment period.

    The row is never deleted: payroll, invoices and attendance history all
    point at it, and the archive is the record of who worked here.
    """
    employee = _get_employee_or_404(db, employee_id)
    ensure_employee_mutable(db, employee, current_user)

    if employee.status == "resigned":
        raise HTTPException(status_code=400, detail="الموظف مؤرشف بالفعل")

    archived_at = archive_instant(payload.effective_date, employee.hire_date)
    reason = (payload.reason or "").strip()[:500] or None

    employee.status = "resigned"
    employee.is_active = False
    employee.archived_at = archived_at
    employee.archive_reason = reason
    employee.archived_by_user_id = current_user.id
    login_closed = set_staff_login_enabled(db, employee, enabled=False)

    # Atomic audit: the trail commits with the archive, never after it.
    audit_log_atomic(
        db, request, current_user,
        action="archive_employee",
        entity_type="employee",
        entity_id=employee_id,
        description={
            "archived_on": archived_at.isoformat(),
            "reason": reason,
            "login_closed": login_closed,
            "visibility_preserved": {
                "show_in_pos": bool(employee.show_in_pos),
                "show_in_booking": bool(employee.show_in_booking),
            },
        },
    )
    db.commit()
    db.refresh(employee)
    return employee


def restore_employee_record(
    db: Session,
    request: Optional[Request],
    current_user: User,
    employee_id: int,
) -> Employee:
    """Bring an archived employee back to the team.

    Only the employment decision is reversed. The visibility switches are left
    exactly as the owner set them before the person left -- which is the whole
    point of not wiping them on the way out -- and the login re-opens with the
    account it belonged to.
    """
    # HRA-03 (confirmed policy): restore always sets the employee back to
    # `active`, even if they were `suspended` before being archived. Archiving
    # means the person left the salon, so the employment period -- and any
    # suspension that belonged to it -- ended there; the prior status is
    # deliberately not stored or carried across the archive. If they should
    # still be suspended after returning, management suspends them again from
    # the employee screen.
    employee = _get_employee_or_404(db, employee_id)
    ensure_employee_mutable(db, employee, current_user)

    if employee.status != "resigned":
        raise HTTPException(status_code=400, detail="الموظف ليس في الأرشيف")

    restored_from = {
        "archived_on": employee.archived_at.isoformat() if employee.archived_at else None,
        "reason": employee.archive_reason,
    }

    employee.status = "active"
    employee.is_active = True
    employee.archived_at = None
    employee.archive_reason = None
    employee.archived_by_user_id = None
    login_opened = set_staff_login_enabled(db, employee, enabled=True)

    audit_log_atomic(
        db, request, current_user,
        action="restore_employee",
        entity_type="employee",
        entity_id=employee_id,
        description={
            "restored_from": restored_from,
            "login_reopened": login_opened,
            "visibility": {
                "show_in_pos": bool(employee.show_in_pos),
                "show_in_booking": bool(employee.show_in_booking),
            },
        },
    )
    db.commit()
    db.refresh(employee)
    return employee


def purge_employee_record(
    db: Session,
    request: Optional[Request],
    current_user: User,
    employee_id: int,
) -> None:
    """Hard-delete a row that never accumulated history.

    The archive is the way out of the roster; a hard delete is not. This
    still exists for rows that never accumulated history, but the ORM
    cascades would silently erase the attendance/penalty record on success
    — and blow up as a 500 on the payroll/invoice foreign keys. Refuse with
    409 instead of either outcome.
    """
    employee = _get_employee_or_404(db, employee_id)
    ensure_employee_mutable(db, employee, current_user)

    from app.models.employee_presence_log import AttendancePenalty, EmployeePresenceLog
    from app.models.payroll_record import PayrollRecord

    has_history = (
        db.query(PayrollRecord.id)
        .filter(PayrollRecord.employee_id == employee_id)
        .first()
        or db.query(EmployeePresenceLog.id)
        .filter(EmployeePresenceLog.employee_id == employee_id)
        .first()
        or db.query(AttendancePenalty.id)
        .filter(AttendancePenalty.employee_id == employee_id)
        .first()
    )
    if has_history:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="لا يمكن حذف موظف له سجل تاريخي (رواتب أو حضور أو جزاءات) — استخدم الأرشفة",
        )

    # Snapshot before delete — after `db.delete()` the ORM state is expunged.
    snapshot = {
        "full_name": employee.full_name,
        "job_title": employee.job_title,
        "phone": employee.phone_primary,
    }
    db.delete(employee)
    audit_log_atomic(
        db, request, current_user,
        action="delete_employee",
        entity_type="employee",
        entity_id=employee_id,
        description={"deleted": snapshot},
    )
    db.commit()


def _history_start(employee: Employee) -> _date:
    hire = employee.hire_date
    if hire is None:
        return salon_now().date()
    if isinstance(hire, datetime):
        # The column stores naive UTC (server_default=func.now()), while the
        # history rows are keyed by BUSINESS day and record_compensation_if_changed
        # compares against salon_now().date(). Taking the raw stamp's date opens
        # the package on the UTC day — for a hire at 00:30 salon time (22:30 UTC
        # the previous day) the "same-day" correction window silently breaks and
        # a raise appends a second package instead of correcting today's.
        return utc_to_salon_naive(hire).date()
    return hire


def _money_equal(left, right) -> bool:
    return Decimal(str(left or 0)) == Decimal(str(right or 0))


def record_initial_history(db: Session, employee: Employee, actor_id: Optional[int]) -> None:
    """Open the contract + compensation rows for a brand-new employee.

    Called inside the create transaction, after the employee row has an id.
    The current-value columns stay the operational truth; these rows are
    their effective-dated history from day one.
    """
    start = _history_start(employee)
    db.add(
        EmploymentContract(
            employee_id=employee.id,
            contract_type=employee.employment_type or "full_time",
            start_date=start,
            end_date=employee.contract_end_date,
            status="ended" if employee.status == "resigned" else "active",
            created_by_id=actor_id,
        )
    )
    db.add(
        EmployeeCompensation(
            employee_id=employee.id,
            effective_from=start,
            base_salary=employee.base_salary or 0,
            commission_rate=employee.commission_rate or 0,
            fixed_bonus=employee.fixed_bonus or 0,
            approved_by_id=actor_id,
        )
    )


def record_compensation_if_changed(
    db: Session,
    employee: Employee,
    actor_id: Optional[int],
    previous: tuple,
) -> None:
    """Close the previous compensation row and open a new one, on real change.

    A same-day correction replaces today's row instead of closing it with an
    `effective_to` before its own `effective_from` (which the check
    constraint would reject) — two packages on one day were one package
    typed twice.
    """
    current = (employee.base_salary, employee.commission_rate, employee.fixed_bonus)
    if all(_money_equal(c, p) for c, p in zip(current, previous)):
        return
    today = salon_now().date()
    prev = (
        db.query(EmployeeCompensation)
        .filter(EmployeeCompensation.employee_id == employee.id)
        .order_by(EmployeeCompensation.effective_from.desc(), EmployeeCompensation.id.desc())
        .first()
    )
    if prev is not None:
        if prev.effective_from < today:
            prev.effective_to = today - timedelta(days=1)
        else:
            db.delete(prev)
            db.flush()
    db.add(
        EmployeeCompensation(
            employee_id=employee.id,
            effective_from=today,
            base_salary=employee.base_salary or 0,
            commission_rate=employee.commission_rate or 0,
            fixed_bonus=employee.fixed_bonus or 0,
            approved_by_id=actor_id,
        )
    )


def record_contract_if_changed(
    db: Session,
    employee: Employee,
    actor_id: Optional[int],
    previous: tuple,
) -> None:
    """Supersede the active contract row when type or end date changed."""
    current = (employee.employment_type, employee.contract_end_date)
    if current == previous:
        return
    prev = (
        db.query(EmploymentContract)
        .filter(
            EmploymentContract.employee_id == employee.id,
            EmploymentContract.status == "active",
        )
        .order_by(EmploymentContract.start_date.desc(), EmploymentContract.id.desc())
        .first()
    )
    if prev is not None:
        prev.status = "superseded"
    db.add(
        EmploymentContract(
            employee_id=employee.id,
            contract_type=employee.employment_type or "full_time",
            start_date=salon_now().date(),
            end_date=employee.contract_end_date,
            status="active",
            created_by_id=actor_id,
        )
    )


def apply_roster_filters(
    query,
    db: Session,
    *,
    job_title=None,
    status=None,
    exclude_status=None,
    q=None,
    department=None,
    contract_end_within_days=None,
    document_state=None,
):
    """The roster filters shared by `GET /employees` and `GET /employees/export`.

    `document_state` is "missing" (no document rows at all) or "expired"
    (at least one document past its expiry) — the two compliance questions
    the HR board filters by. Contract-soon mirrors the contracts-expiring
    endpoint: titled employees whose agreed end date falls in the window,
    leavers excluded.
    """
    if job_title:
        query = query.filter(Employee.job_title == job_title)
    if status:
        query = query.filter(Employee.status == status)
    if exclude_status:
        query = query.filter(Employee.status != exclude_status)
    if q:
        like = f"%{q}%"
        query = query.filter(
            (Employee.full_name.ilike(like))
            | (Employee.phone_primary.ilike(like))
            | (Employee.national_id.ilike(like))
        )
    if department:
        query = query.filter(func.lower(Employee.department) == department.strip().lower())
    if contract_end_within_days:
        today = salon_now().date()
        query = query.filter(
            Employee.contract_end_date.isnot(None),
            Employee.contract_end_date >= today,
            Employee.contract_end_date <= today + timedelta(days=contract_end_within_days),
            Employee.status != "resigned",
        )
    if document_state == "missing":
        has_any = (
            db.query(EmployeeDocument.id)
            .filter(EmployeeDocument.employee_id == Employee.id)
            .exists()
        )
        query = query.filter(~has_any)
    elif document_state == "expired":
        has_expired = (
            db.query(EmployeeDocument.id)
            .filter(
                EmployeeDocument.employee_id == Employee.id,
                EmployeeDocument.expiry_date.isnot(None),
                EmployeeDocument.expiry_date < utc_now_naive(),
            )
            .exists()
        )
        query = query.filter(has_expired)
    return query


def compute_roster_stats(db: Session) -> dict:
    """Roster counts for the whole team, as one pass over `employees`.

    The HR board computed "total staff" from the 50 rows it was showing, so
    the headline moved when the owner turned the page. One conditional-sum
    query over the whole table keeps the board and the pagination agreeing,
    and replaces the previous one-count-per-number fan-out.

    `suspended` is an administrative state and is never counted as leave.
    "On leave today" is derived from its own tables: approved leave requests
    covering the salon's today, unioned with today's time-off rows, counted
    once per person even when both rows exist.
    """
    today = salon_now().date()
    threshold = today + timedelta(days=30)
    service_providers = list(SERVICE_PROVIDER_JOB_TITLES)

    def _flag(*conditions):
        return func.sum(case((and_(*conditions), 1), else_=0))

    row = db.query(
        func.count(Employee.id),
        _flag(Employee.status == "active"),
        _flag(Employee.status == "suspended"),
        _flag(Employee.status == "resigned"),
        _flag(Employee.job_title.in_(service_providers), Employee.status == "active"),
        _flag(Employee.job_title == "barber_assistant", Employee.status == "active"),
        _flag(
            Employee.status == "active",
            Employee.contract_end_date.isnot(None),
            Employee.contract_end_date >= today,
            Employee.contract_end_date <= threshold,
        ),
    ).one()

    # Approved leave requests are the only leave source (the legacy
    # employee_time_off table was drained into them and dropped).
    on_leave_ids = {
        r[0]
        for r in db.query(LeaveRequest.employee_id).filter(
            LeaveRequest.status == "approved",
            LeaveRequest.start_date <= today,
            LeaveRequest.end_date >= today,
        ).all()
    }

    documents_expired = (
        db.query(func.count(EmployeeDocument.id))
        .join(Employee, EmployeeDocument.employee_id == Employee.id)
        .filter(
            EmployeeDocument.expiry_date.isnot(None),
            EmployeeDocument.expiry_date < utc_now_naive(),
            Employee.status != "resigned",
        )
        .scalar()
        or 0
    )

    def _int(value) -> int:
        return int(value or 0)

    return {
        "total": _int(row[0]),
        "active": _int(row[1]),
        "suspended": _int(row[2]),
        "resigned": _int(row[3]),
        "barbers": _int(row[4]),
        "assistants": _int(row[5]),
        "on_leave_today": len(on_leave_ids),
        "contracts_expiring_30": _int(row[6]),
        "documents_expired": _int(documents_expired),
    }
