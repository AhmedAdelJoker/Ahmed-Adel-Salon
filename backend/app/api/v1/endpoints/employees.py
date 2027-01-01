from datetime import date as _date, datetime, timedelta
from fastapi.middleware.cors import CORSMiddleware
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile, status
from sqlalchemy import case, func
from sqlalchemy.orm import Session, joinedload
from typing import List, Optional
import csv
import io
import os
import uuid
import shutil

from app.db.session import get_db
from app.api.deps import require_manage_employees, require_any_staff, require_view_employees
from app.core.booking_status import holds_barber_time
from app.core.clock import salon_day_bounds_utc, salon_now, utc_to_salon_naive
from app.models.appointment import Appointment
from app.models.employee import Employee
from app.models.onboarding import EmployeeOnboardingStep
from app.models.employment_history import EmployeeCompensation, EmploymentContract
from app.models.activity_log import ActivityLog
from app.models.service import Service
from app.models.user import User
from app.schemas.employee import (
    EmployeeArchiveRequest,
    EmployeeCreate,
    OnboardingStepUpdate,
    EmployeeStats,
    EmployeeUpdate,
    EmployeeRead,
    EmployeeListItem,
    EmployeePOSItem,
)
from app.utils.media import process_image_content, get_upload_path
from app.core.employee_rules import is_service_provider_job_title
from app.core.security import get_password_hash, validate_password_strength
from app.core.rbac import can_access
from app.core.roles import UserRole, normalize_role
from app.core.upload_security import delete_replaced_upload, validate_image
from app.core.audit import audit_log, audit_log_atomic
from app.services.hr.employee_service import (
    archive_employee_record,
    compute_roster_stats,
    ensure_employee_mutable,
    ensure_identity_is_free,
    apply_roster_filters,
    purge_employee_record,
    record_compensation_if_changed,
    record_contract_if_changed,
    record_initial_history,
    restore_employee_record,
)
from app.services.hr.onboarding_service import (
    ensure_onboarding_checklist,
    set_onboarding_step_status,
)

router = APIRouter(prefix="/employees", tags=["Employees"])

ALLOWED_USER_ROLE_VALUES = {role.value for role in UserRole}


def _assignable_role(
    requested_role: str | None,
    current_user: User,
    default_role: str = "cashier",
) -> str:
    normalized = normalize_role(requested_role or default_role)
    if normalized not in ALLOWED_USER_ROLE_VALUES:
        raise HTTPException(status_code=400, detail="الدور غير صالح")
    if not can_access(normalized, current_user.role):
        raise HTTPException(
            status_code=403,
            detail="لا يمكنك تعيين دور أعلى من دورك",
        )
    return normalized


def _bump_token_version(user: User) -> None:
    user.token_version = int(user.token_version or 0) + 1


@router.post("/upload-image")
async def upload_employee_image(
    file: UploadFile = File(...),
    current_user: User = Depends(require_manage_employees),
):
    # Phase 3: validate MIME/size/filename before processing
    content = await validate_image(file, max_size=5 * 1024 * 1024)
    upload_dir = get_upload_path("profiles")
    filename = process_image_content(content, file.filename, upload_dir)
    return {"url": f"/uploads/profiles/{filename}"}

@router.get("/departments")
def list_departments(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
):
    """Distinct departments present on the roster, for the filter dropdown."""
    rows = (
        db.query(Employee.department)
        .filter(Employee.department.isnot(None), Employee.department != "")
        .distinct()
        .order_by(Employee.department.asc())
        .all()
    )
    return [row[0] for row in rows]


@router.get("", response_model=List[EmployeeListItem])
def list_employees(
    response: Response,
    db: Session = Depends(get_db),
    # Read-only roster: accountant's attendance/payroll/reports pages render
    # base_salary, so they need the list; HR writes stay manage-employees-only.
    current_user: User = Depends(require_view_employees),
    job_title: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    # The team list wants "everyone except the people who left", and a single
    # `status` value cannot say that. Filtering `resigned` out client-side while
    # paging server-side means a page of 50 rows arrives with some of them
    # dropped and the count above it disagrees with the list below it.
    exclude_status: Optional[str] = Query(None, alias="excludeStatus"),
    q: Optional[str] = Query(None),
    department: Optional[str] = Query(None),
    contract_end_within_days: Optional[int] = Query(None, ge=1, le=365, alias="contractEndWithinDays"),
    document_state: Optional[str] = Query(None, alias="documentState"),
    limit: int = Query(2000, ge=1, le=2000),
    offset: int = Query(0, ge=0),
    page: Optional[int] = Query(None, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=2000),
):
    query = db.query(Employee).options(joinedload(Employee.assistant_of), joinedload(Employee.services))
    
    # Free-text over name/phone/national id. Mirrors /employees/archive so the
    # two rosters answer the same "who is this number?" question; the
    # add-employee form uses it to catch a phone or a national id that is
    # already on file before saving.
    query = apply_roster_filters(
        query,
        db,
        job_title=job_title,
        status=status,
        exclude_status=exclude_status,
        q=q,
        department=department,
        contract_end_within_days=contract_end_within_days,
        document_state=document_state,
    )
    
    eff_offset = offset
    eff_limit = limit
    if page is not None and page_size is not None:
        eff_offset = (page - 1) * page_size
        eff_limit = page_size

    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)

    employees = (
        query.order_by(Employee.display_order.asc(), Employee.id.desc())
        .offset(eff_offset)
        .limit(eff_limit)
        .all()
    )
    
    # Map assistant_of name and service_ids
    for emp in employees:
        if emp.assistant_of:
            emp.assistant_of_name = emp.assistant_of.full_name
        emp.service_ids = [s.id for s in emp.services]
            
    return employees

@router.get("/archive", response_model=List[EmployeeListItem])
def list_archived_employees(
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
    q: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    reason: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(1000, ge=1, le=2000),
):
    """List archived employees (resigned only). Owner and Manager can view.

    A suspended employee is NOT archived: the salon keeps them in the team
    list with a "suspended" badge, one tap away from coming back. Suspended
    is an administrative state, not a leave — approved leave lives in
    `leave_requests`. The archive is for people who
    left (`resigned`).

    Most recent departure first. Rows that left before the archive kept a date
    sort after every dated one rather than posing as the newest leaver, and the
    total goes out as `X-Total-Count` so the page can page without pulling a
    thousand rows to find out how many there are.
    """
    archived_statuses = ["resigned"]
    query = db.query(Employee).options(
        joinedload(Employee.assistant_of), joinedload(Employee.services)
    ).filter(Employee.status.in_(archived_statuses))

    if status and status in archived_statuses:
        query = query.filter(Employee.status == status)
    if reason:
        query = query.filter(Employee.archive_reason == reason)
    if q:
        like = f"%{q}%"
        query = query.filter(
            (Employee.full_name.ilike(like))
            | (Employee.phone_primary.ilike(like))
            | (Employee.archive_reason.ilike(like))
        )

    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)

    employees = (
        query.order_by(
            case((Employee.archived_at.is_(None), 1), else_=0).asc(),
            Employee.archived_at.desc(),
            Employee.id.desc(),
        )
        .offset(skip)
        .limit(limit)
        .all()
    )

    for emp in employees:
        if emp.assistant_of:
            emp.assistant_of_name = emp.assistant_of.full_name
        emp.service_ids = [s.id for s in emp.services]
        # The day they left, in the shop's own calendar. `archived_at` is a UTC
        # instant -- Cairo midnight is 21:00 or 22:00 UTC the day before -- and a
        # browser asked to print one prints *its* day, so a raw timestamp lands
        # a day early for a reader in another zone. The page shows a date, so it
        # gets the shop's date.
        emp.archived_on = (
            utc_to_salon_naive(emp.archived_at).date() if emp.archived_at else None
        )

    return employees


@router.get("/stats", response_model=EmployeeStats)
def employee_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
):
    """Roster counts for the whole team (see services.hr.employee_service)."""
    return EmployeeStats(**compute_roster_stats(db))


@router.get("/contracts-expiring")
def list_expiring_contracts(
    days: int = Query(30, ge=1, le=365),
    limit: int = Query(200, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
):
    """Active employees whose contract ends within the next `days`.

    `contract_end_date` has been stored since the column landed but nothing
    surfaced it — renewals were discovered when payroll silently stopped or
    a temporary employee vanished from the schedule. Names and dates only:
    no salary fields leave this endpoint.
    """
    today = salon_now().date()
    threshold = today + timedelta(days=days)
    rows = (
        db.query(Employee)
        .filter(
            Employee.contract_end_date.isnot(None),
            Employee.contract_end_date >= today,
            Employee.contract_end_date <= threshold,
            Employee.status == "active",
        )
        .order_by(Employee.contract_end_date.asc(), Employee.id.asc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": employee.id,
            "full_name": employee.full_name,
            "job_title": employee.job_title,
            "contract_end_date": str(employee.contract_end_date),
            "days_remaining": (employee.contract_end_date - today).days,
        }
        for employee in rows
    ]


# The panel is a glance, not a report: the 25 most recent hires are what fits
# above the fold on the HR page, and a salon rarely hires more than that in a
# month. Bounded so the query and the page both stay cheap.
_ONBOARDING_SUMMARY_LIMIT = 25


@router.get("/onboarding-summary")
def onboarding_summary(
    within_days: int = Query(30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
):
    """Onboarding progress for recent hires — the HR page's "new starters" panel.

    One row per *active* employee hired within the last `within_days` days,
    newest hire first, capped at the `_ONBOARDING_SUMMARY_LIMIT` most recent.
    Each row carries the checklist counters (`steps_done` / `steps_total`)
    plus the still-pending steps in both languages, so the panel can say
    "Omar: 4 of 6 done, health certificate missing" without opening a single
    profile. Same view gate as the roster and the archive: the accountant may
    watch onboarding progress; only managers may move a step.

    Registered before the `/{employee_id}` routes on purpose. FastAPI matches
    in registration order, and `GET /{employee_id}` — though its parameter is
    int-typed — matches this literal path at the routing level and only fails
    later as a 422, so a route declared after it would be unreachable.

    Two deliberate exclusions/inclusions:

    * Employees with NULL `hire_date` are excluded — without a hire date
      nobody can say they are recent, and the column's `server_default` means
      such rows are data accidents, not people.
    * Employees with zero checklist rows are INCLUDED with zeroes. The
      checklist is created lazily (on profile open or at hire), so a legacy
      row or a hire whose profile was never opened still has none; the panel
      must show them as "0 of 0" (which it renders as "checklist not
      started") rather than hide exactly the people who need attention.
    """
    today = salon_now().date()
    # hire_date stores naive UTC, so the cutoff must be the naive-UTC instant of
    # local midnight — combining a LOCAL midnight with the UTC column would shift
    # the window boundary by the salon offset (see salon_day_bounds_utc).
    cutoff = salon_day_bounds_utc(today - timedelta(days=within_days))[0]
    employees = (
        db.query(Employee)
        .filter(
            Employee.status == "active",
            Employee.hire_date.isnot(None),
            Employee.hire_date >= cutoff,
        )
        .order_by(Employee.hire_date.desc(), Employee.id.desc())
        .limit(_ONBOARDING_SUMMARY_LIMIT)
        .all()
    )
    if not employees:
        return []

    # One fetch for every checklist row of the capped roster, aggregated here:
    # a per-employee query would be 25 round-trips behind a panel that loads
    # with the HR page.
    steps_by_employee: dict[int, list[EmployeeOnboardingStep]] = {}
    rows = (
        db.query(EmployeeOnboardingStep)
        .filter(EmployeeOnboardingStep.employee_id.in_([emp.id for emp in employees]))
        .order_by(
            EmployeeOnboardingStep.employee_id.asc(),
            EmployeeOnboardingStep.position.asc(),
            EmployeeOnboardingStep.id.asc(),
        )
        .all()
    )
    for row in rows:
        steps_by_employee.setdefault(row.employee_id, []).append(row)

    summary = []
    for emp in employees:
        steps = steps_by_employee.get(emp.id, [])
        summary.append(
            {
                "employee_id": emp.id,
                "full_name": emp.full_name or emp.display_name or "",
                "hire_date": utc_to_salon_naive(emp.hire_date).date().isoformat() if emp.hire_date else None,
                "steps_done": sum(1 for step in steps if step.status == "done"),
                "steps_total": len(steps),
                "pending_steps": [
                    {
                        "id": step.id,
                        "step_key": step.step_key,
                        "position": step.position,
                        "title_ar": step.title_ar,
                        "title_en": step.title_en,
                    }
                    for step in steps
                    if step.status == "pending"
                ],
            }
        )
    return summary


@router.get("/{employee_id}/activity")
def employee_activity(
    employee_id: int,
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
):
    """The audit trail for one person, newest first.

    Reads the same `activity_logs` rows the archive/restore/delete paths
    write atomically with the change (`audit_log_atomic`), so the profile
    timeline can never disagree with the trail. Dates and actor only — the
    raw description stays in the audit screens, not in a form the owner
    reads every day.
    """
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    rows = (
        db.query(ActivityLog)
        .options(joinedload(ActivityLog.user))
        .filter(
            ActivityLog.entity_type == "employee",
            ActivityLog.entity_id == employee_id,
        )
        .order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": row.id,
            "action": row.action,
            "actor": row.user.full_name if row.user else None,
            "at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in rows
    ]


@router.get("/export")
def export_employees(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
    job_title: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    exclude_status: Optional[str] = Query(None, alias="excludeStatus"),
    q: Optional[str] = Query(None),
    ids: Optional[str] = Query(None),
    department: Optional[str] = Query(None),
    contract_end_within_days: Optional[int] = Query(None, ge=1, le=365, alias="contractEndWithinDays"),
    document_state: Optional[str] = Query(None, alias="documentState"),
):
    """The roster as CSV, honouring the same filters as the list.

    Manage-permission on purpose: the file carries salary columns. The BOM
    keeps Arabic headers readable when the salon opens it in Excel, which is
    where this file will actually live.
    """
    query = db.query(Employee)
    if ids:
        selected = [int(x) for x in ids.split(",") if x.strip().isdigit()][:5000]
        if selected:
            query = query.filter(Employee.id.in_(selected))
    query = apply_roster_filters(
        query,
        db,
        job_title=job_title,
        status=status,
        exclude_status=exclude_status,
        q=q,
        department=department,
        contract_end_within_days=contract_end_within_days,
        document_state=document_state,
    )

    rows = (
        query.order_by(Employee.display_order.asc(), Employee.id.desc())
        .limit(5000)
        .all()
    )

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "الاسم",
            "المسمى الوظيفي",
            "الجوال",
            "الحالة",
            "نوع التعيين",
            "تاريخ التعيين",
            "انتهاء العقد",
            "الراتب الأساسي",
            "العمولة (%)",
            "حوافز ثابتة",
            "طريقة الصرف",
        ]
    )
    for employee in rows:
        writer.writerow(
            [
                employee.full_name,
                employee.job_title or "",
                employee.phone_primary or "",
                employee.status or "",
                employee.employment_type or "",
                utc_to_salon_naive(employee.hire_date).date().isoformat() if employee.hire_date else "",
                employee.contract_end_date.isoformat() if employee.contract_end_date else "",
                str(employee.base_salary or 0),
                str(employee.commission_rate or 0),
                str(employee.fixed_bonus or 0),
                employee.payment_method or "",
            ]
        )

    filename = f"employees-{salon_now().date().isoformat()}.csv"
    return Response(
        content="\ufeff" + buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{employee_id}/contracts")
def employee_contracts(
    employee_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
):
    """Agreed contract periods for one person, newest first."""
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    rows = (
        db.query(EmploymentContract)
        .filter(EmploymentContract.employee_id == employee_id)
        .order_by(EmploymentContract.start_date.desc(), EmploymentContract.id.desc())
        .all()
    )
    return [
        {
            "id": row.id,
            "contractType": row.contract_type,
            "startDate": row.start_date.isoformat(),
            "endDate": row.end_date.isoformat() if row.end_date else None,
            "status": row.status,
            "createdById": row.created_by_id,
        }
        for row in rows
    ]


@router.get("/{employee_id}/compensations")
def employee_compensations(
    employee_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    """Agreed pay packages for one person, newest first. Salaries stay gated."""
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    rows = (
        db.query(EmployeeCompensation)
        .filter(EmployeeCompensation.employee_id == employee_id)
        .order_by(EmployeeCompensation.effective_from.desc(), EmployeeCompensation.id.desc())
        .all()
    )
    return [
        {
            "id": row.id,
            "effectiveFrom": row.effective_from.isoformat(),
            "effectiveTo": row.effective_to.isoformat() if row.effective_to else None,
            "baseSalary": str(row.base_salary),
            "commissionRate": str(row.commission_rate),
            "fixedBonus": str(row.fixed_bonus),
            "approvedById": row.approved_by_id,
        }
        for row in rows
    ]


def _onboarding_row(row: EmployeeOnboardingStep) -> dict:
    return {
        "id": row.id,
        "stepKey": row.step_key,
        "titleAr": row.title_ar,
        "titleEn": row.title_en,
        "position": row.position,
        "status": row.status,
        "completedAt": row.completed_at.isoformat() if row.completed_at else None,
        "completedById": row.completed_by_id,
    }


@router.get("/{employee_id}/onboarding")
def employee_onboarding(
    employee_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
):
    """The hire's onboarding checklist (created lazily on first read)."""
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    rows = ensure_onboarding_checklist(db, employee)
    db.commit()
    return [_onboarding_row(row) for row in rows]


@router.put("/{employee_id}/onboarding/{step_id}")
def update_employee_onboarding_step(
    employee_id: int,
    step_id: int,
    payload: OnboardingStepUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    """Mark one onboarding step done / pending / skipped."""
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    step = (
        db.query(EmployeeOnboardingStep)
        .filter(
            EmployeeOnboardingStep.id == step_id,
            EmployeeOnboardingStep.employee_id == employee_id,
        )
        .first()
    )
    if not step:
        raise HTTPException(status_code=404, detail="خطوة الإعداد غير موجودة")

    return _onboarding_row(set_onboarding_step_status(db, step, payload.status, current_user))


@router.get("/{employee_id}/archive-impact")
def employee_archive_impact(
    employee_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
):
    """What archiving this person would touch, before anyone decides to do it.

    The archive is the one HR action that can strand a customer: a leaver with
    bookings still holding their chair does not disappear just because the row
    moved. The count is read here so the dialog can say it out loud *before*
    the owner presses archive, rather than after someone calls to ask where
    their appointment went.
    """
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    day = salon_now().date()
    future_appointments = (
        db.query(func.count(Appointment.id))
        .filter(
            Appointment.barber_id == employee_id,
            Appointment.appointment_date >= day,
            holds_barber_time(),
        )
        .scalar()
        or 0
    )

    linked_role = None
    if employee.user_id:
        usr = db.query(User).filter(User.id == employee.user_id).first()
        if usr:
            linked_role = usr.role

    return {
        "id": employee.id,
        "fullName": employee.full_name,
        "status": employee.status,
        "futureAppointments": future_appointments,
        "hasLoginAccount": bool(employee.user_id),
        "linkedUserRole": linked_role,
        "showInPos": bool(employee.show_in_pos),
        "showInBooking": bool(employee.show_in_booking),
        "archivedAt": employee.archived_at,
        "archiveReason": employee.archive_reason,
    }


def _slim_active_staff(db: Session, limit: int, *, pos_visible_only: bool) -> list:
    """Active staff rows for operational surfaces, payroll-free.

    Shared by ``GET /employees/pos`` (till: honors the owner-controlled
    ``show_in_pos`` toggle) and ``GET /employees/active`` (bookings board:
    every assignable staff member, incl. staff hidden from the public
    online-booking site).
    """
    filters = [Employee.is_active == True, Employee.status == "active"]  # noqa: E712
    if pos_visible_only:
        filters.append(Employee.show_in_pos == True)  # noqa: E712

    employees = (
        db.query(Employee)
        .options(joinedload(Employee.services))
        .filter(*filters)
        .order_by(Employee.display_order.asc(), Employee.id.desc())
        .limit(limit)
        .all()
    )

    for emp in employees:
        emp.service_ids = [s.id for s in emp.services]

    return employees


@router.get("/pos", response_model=List[EmployeePOSItem])
def list_pos_employees(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
    limit: int = Query(500, ge=1, le=2000),
):
    """Active staff for the POS terminal.

    The till must load for cashiers and barbers, but ``GET /employees`` carries
    payroll data (base_salary, commission_rate) and stays manage-employees-only.
    This returns identity + service links only, honoring the owner-controlled
    ``show_in_pos`` toggle ("الظهور في نقطة البيع") from the HR form.
    """
    return _slim_active_staff(db, limit, pos_visible_only=True)


@router.get("/active", response_model=List[EmployeePOSItem])
def list_active_employees(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
    limit: int = Query(500, ge=1, le=2000),
):
    """All currently working staff, for the internal bookings board.

    Deliberately no ``show_in_pos``/``show_in_booking`` filter: those toggles
    govern customer-facing surfaces (till, public online booking), while the
    board is where front desk assigns walk-ins — hiding a barber there because
    they are switched off for online booking would block walk-in assignment.
    """
    return _slim_active_staff(db, limit, pos_visible_only=False)


@router.get("/{employee_id}", response_model=EmployeeRead)
def get_employee(
    employee_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_view_employees),
):
    employee = db.query(Employee).options(
        joinedload(Employee.assistant_of), 
        joinedload(Employee.services)
    ).filter(Employee.id == employee_id).first()
    
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")
    
    if employee.assistant_of:
        employee.assistant_of_name = employee.assistant_of.full_name
        
    return employee

@router.post("/{employee_id}/services")
def set_employee_services(
    employee_id: int,
    service_ids: List[int],
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    ensure_employee_mutable(db, employee, current_user)
    
    services = db.query(Service).filter(Service.id.in_(service_ids)).all()
    employee.services = services
    db.commit()
    return {"status": "success"}

@router.post("", response_model=EmployeeRead, status_code=status.HTTP_201_CREATED)
def create_employee(
    payload: EmployeeCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    # Check if assistant_of_barber_id exists if provided
    if payload.assistant_of_barber_id:
        parent = db.query(Employee).filter(Employee.id == payload.assistant_of_barber_id).first()
        if not parent:
            raise HTTPException(status_code=400, detail="الحلاق المسؤول غير موجود")

    data = payload.model_dump(
        exclude={"username", "password", "role", "service_ids"},
        exclude_unset=False,
    )

    # The booking switch is owner intent *within* a classification: a manager,
    # accountant or assistant never reaches the public site even if the switch
    # was left on through a mis-click. The classification is server-side so a
    # direct API call cannot bypass it either.
    data["show_in_booking"] = bool(data.get("show_in_booking")) and is_service_provider_job_title(
        data.get("job_title")
    )

    # Request-shape validation first (pure, no DB): a weak password must be
    # reported as 400 even when the payload also conflicts with an existing
    # row — otherwise the 409 masks the user's actual mistake.
    username = (payload.username or "").strip() or None
    password = payload.password
    assigned_role = None
    if payload.has_login_account:
        if not username:
            raise HTTPException(status_code=400, detail="اسم المستخدم مطلوب لحساب الدخول")
        if not password:
            raise HTTPException(status_code=400, detail="كلمة المرور مطلوبة لحساب الدخول")
        try:
            password = validate_password_strength(password)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        default_role = (
            "barber" if is_service_provider_job_title(data.get("job_title")) else "cashier"
        )
        assigned_role = _assignable_role(payload.role, current_user, default_role)

    # Identity conflicts next, before a login user is created or any row is
    # touched: a 409 must leave nothing half-written behind it.
    ensure_identity_is_free(
        db,
        phone=data.get("phone_primary"),
        national_id=data.get("national_id"),
    )

    linked_user_id = None
    if payload.has_login_account:
        existing = db.query(User).filter(User.username == username).first()
        if existing:
            raise HTTPException(status_code=400, detail="اسم المستخدم موجود مسبقاً")
        new_user = User(
            username=username,
            hashed_password=get_password_hash(password),
            full_name=data.get("full_name"),
            role=assigned_role,
        )
        db.add(new_user)
        db.flush()
        linked_user_id = new_user.id
        data["user_id"] = linked_user_id

    employee = Employee(**{k: v for k, v in data.items() if hasattr(Employee, k)})
    db.add(employee)
    db.flush()
    # Link user -> employee if created
    if linked_user_id:
        usr = db.query(User).filter(User.id == linked_user_id).first()
        if usr:
            usr.barber_id = employee.id
    # Handle services if provided inline
    svc_ids = payload.service_ids or payload.model_dump().get("serviceIds")
    # also check raw serviceIds from alias
    if svc_ids:
        try:
            services = db.query(Service).filter(Service.id.in_(svc_ids)).all()
            employee.services = services
        except Exception:
            pass
    record_initial_history(db, employee, current_user.id)
    ensure_onboarding_checklist(db, employee)
    db.commit()
    db.refresh(employee)
    return employee

@router.put("/{employee_id}", response_model=EmployeeRead)
def update_employee(
    employee_id: int,
    payload: EmployeeUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")
    ensure_employee_mutable(db, employee, current_user)

    raw = payload.model_dump(exclude_unset=True)
    # Extract login-related fields before generic update
    username = raw.pop("username", None)
    password = raw.pop("password", None)
    role_val = raw.pop("role", None)
    svc_ids = raw.pop("service_ids", None)
    # also pop camel alias if present
    raw.pop("serviceIds", None)

    update_data = raw

    # Leaving is an event with a date, a reason and a person who decided, and
    # `POST /employees/{id}/archive` is the only path that records all three.
    # Letting a plain field write flip `resigned` would keep producing archive
    # rows with no departure date -- the exact blank this migration added the
    # columns to fill.
    if update_data.get("status") == "resigned":
        raise HTTPException(
            status_code=400,
            detail="الأرشفة تتم من إجراء أرشفة الموظف حتى يسجل تاريخ الخروج والسبب ومن قرر",
        )

    # An update must not be the side door around the create path's uniqueness —
    # and a number may collide with someone *other* than the row being edited,
    # hence the exclusion.
    ensure_identity_is_free(
        db,
        phone=update_data.get("phone_primary"),
        national_id=update_data.get("national_id"),
        exclude_id=employee.id,
    )
    
    # Check assistant_of_barber_id
    if "assistant_of_barber_id" in update_data and update_data["assistant_of_barber_id"]:
        parent = db.query(Employee).filter(Employee.id == update_data["assistant_of_barber_id"]).first()
        if not parent:
            raise HTTPException(status_code=400, detail="الحلاق المسؤول غير موجود")

    # Snapshot the effective-dated fields before the generic write, so the
    # history rows below only appear when the terms actually changed.
    previous_compensation = (
        employee.base_salary,
        employee.commission_rate,
        employee.fixed_bonus,
    )
    previous_contract = (employee.employment_type, employee.contract_end_date)
    previous_image_url = employee.profile_image_url

    for field, value in update_data.items():
        if hasattr(employee, field):
            setattr(employee, field, value)

    # Same classification as create: whatever the payload said, a non-service
    # title can not stay visible for online booking — this also self-heals rows
    # saved before the rule existed.
    employee.show_in_booking = bool(employee.show_in_booking) and is_service_provider_job_title(
        employee.job_title
    )

    has_login = update_data.get("has_login_account", employee.has_login_account)
    if has_login:
        if employee.user_id:
            usr = db.query(User).filter(User.id == employee.user_id).first()
            if usr:
                if not can_access(usr.role, current_user.role):
                    raise HTTPException(
                        status_code=403,
                        detail="لا يمكنك تعديل مستخدم بدور أعلى من دورك",
                    )
                if username:
                    username = username.strip()
                    if not username:
                        raise HTTPException(status_code=400, detail="اسم المستخدم مطلوب")
                    exists = db.query(User).filter(
                        User.username == username,
                        User.id != usr.id,
                    ).first()
                    if exists:
                        raise HTTPException(
                            status_code=400,
                            detail="اسم المستخدم موجود مسبقاً",
                        )
                    usr.username = username
                if password:
                    try:
                        password = validate_password_strength(password)
                    except ValueError as exc:
                        raise HTTPException(status_code=400, detail=str(exc))
                    usr.hashed_password = get_password_hash(password)
                    _bump_token_version(usr)
                if role_val:
                    assigned_role = _assignable_role(role_val, current_user)
                    if assigned_role != normalize_role(usr.role):
                        usr.role = assigned_role
                        _bump_token_version(usr)
                usr.full_name = employee.full_name
                usr.barber_id = employee.id
        else:
            if not username or not password:
                raise HTTPException(
                    status_code=400,
                    detail="اسم المستخدم وكلمة المرور مطلوبان لإنشاء حساب الدخول",
                )
            username = username.strip()
            try:
                password = validate_password_strength(password)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))
            default_role = (
                "barber"
                if is_service_provider_job_title(employee.job_title)
                else "cashier"
            )
            assigned_role = _assignable_role(role_val, current_user, default_role)
            exists = db.query(User).filter(User.username == username).first()
            if exists:
                raise HTTPException(
                    status_code=400,
                    detail="اسم المستخدم موجود مسبقاً",
                )
            new_user = User(
                username=username,
                hashed_password=get_password_hash(password),
                full_name=employee.full_name,
                role=assigned_role,
                barber_id=employee.id,
            )
            db.add(new_user)
            db.flush()
            employee.user_id = new_user.id

    # Handle services linking if provided
    if svc_ids is not None:
        try:
            services = db.query(Service).filter(Service.id.in_(svc_ids)).all()
            employee.services = services
        except Exception:
            pass

    record_compensation_if_changed(db, employee, current_user.id, previous_compensation)
    record_contract_if_changed(db, employee, current_user.id, previous_contract)
    db.commit()
    db.refresh(employee)

    # The upload endpoint only stores the file; this transition is where the
    # old photo actually becomes unreferenced. Delete it unless a user row
    # or another employee still points at the same file.
    if previous_image_url and previous_image_url != employee.profile_image_url:
        still_referenced = (
            db.query(User)
            .filter(User.profile_image_url == previous_image_url)
            .first()
            is not None
            or db.query(Employee)
            .filter(
                Employee.profile_image_url == previous_image_url,
                Employee.id != employee.id,
            )
            .first()
            is not None
        )
        if not still_referenced:
            delete_replaced_upload(
                previous_image_url, employee.profile_image_url or ""
            )

    return employee

@router.post("/{employee_id}/archive", response_model=EmployeeRead)
def archive_employee(
    employee_id: int,
    payload: EmployeeArchiveRequest = EmployeeArchiveRequest(),
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    """Archive an employee (see services.hr.employee_service)."""
    return archive_employee_record(db, request, current_user, employee_id, payload)


@router.post("/{employee_id}/restore", response_model=EmployeeRead)
def restore_employee(
    employee_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    """Restore an archived employee (see services.hr.employee_service)."""
    return restore_employee_record(db, request, current_user, employee_id)


@router.delete("/{employee_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_employee(
    employee_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_employees),
):
    purge_employee_record(db, request, current_user, employee_id)
    return None