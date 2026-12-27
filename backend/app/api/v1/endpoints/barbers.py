from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File
from sqlalchemy.orm import Session, joinedload
from pydantic import BaseModel, ConfigDict
from decimal import Decimal
from typing import Optional

from app.db.session import get_db
from app.api.deps import (
    require_any_staff,
    require_barber_or_manager,
)
from app.core.employee_rules import SERVICE_PROVIDER_JOB_TITLES
from app.core.upload_security import delete_replaced_upload, validate_image
from app.models.user import User
from app.models.employee import Employee
from app.schemas.employee import EmployeeStaffPicker
from app.utils.media import process_image_content, get_upload_path

router = APIRouter(prefix="/barbers", tags=["Barbers"])

# Assistants accompany a barber and are kept visible in staff pickers, but
# never count as service providers (they cannot be booked or chosen as the
# performer of a paid service).
STAFF_PICKER_JOB_TITLES = (*SERVICE_PROVIDER_JOB_TITLES, "barber_assistant")

class BarberProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    bio: Optional[str] = None
    commission_rate: Optional[float] = None
    avatar_url: Optional[str] = None


# Roles allowed to set payroll-editable fields on an employee record.
_SUPERVISOR_ROLES = frozenset({"manager", "admin", "owner"})

# What a barber may edit on their OWN record. `commission_rate` is absent on
# purpose: it is a payroll input, so it stays behind manage-employees. A barber
# who could set their own rate would inflate the commission rows, the earnings
# summary and their payslip at once -- the sellotape fix is the mapping below,
# not a hidden UI field.
_BARBER_SELF_EDIT_FIELDS = frozenset(
    {"full_name", "phone", "address", "bio", "avatar_url"}
)

# Columns a barber-self edit maps to. Kept separate from the supervisor
# mapping so the two paths cannot be silently merged by a future edit.
_BARBER_SELF_MAPPING = {
    "full_name": "full_name",
    "phone": "phone_primary",
    "address": "detailed_address",
    "bio": "bio_ar",
    "avatar_url": "profile_image_url",
}

_SUPERVISOR_MAPPING = {
    "full_name": "full_name",
    "phone": "phone_primary",
    "address": "detailed_address",
    "bio": "bio_ar",
    "commission_rate": "commission_rate",
    "avatar_url": "profile_image_url",
}

_COMMISSION_RATE_MAX = Decimal("100")


class BarberProfileRead(BaseModel):
    """Contact-level profile for `GET /barbers/{id}`.

    `EmployeeRead` is a payroll record -- base_salary, bank_account,
    national_id. This route admits every staff role, so a non-supervisor
    caller receives this reduced shape instead. Same reasoning as
    `EmployeeStaffPicker` on the list route, applied to the detail route.
    """

    id: int
    full_name: str
    display_name: Optional[str] = None
    phone_primary: Optional[str] = None
    email: Optional[str] = None
    bio_ar: Optional[str] = None
    detailed_address: Optional[str] = None
    profile_image_url: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class BarberSelfProfileRead(BarberProfileRead):
    """A barber's own row: the profile page shows the commission rate.

    Read-only on the client and write-locked on the server -- the fact of the
    rate is theirs to see, the number is the shop's to set.
    """

    commission_rate: Optional[Decimal] = None

# Staff picker, not a payroll surface: any staff member may call this, so the
# salary and personal phone of every colleague must not ride along.
# EmployeeStaffPicker excludes them at the field level; owners and managers
# read the full roster from GET /employees behind the manage-employees gate.
@router.get("", response_model=list[EmployeeStaffPicker])
def list_barbers(
    limit: int = Query(100, ge=1, le=2000),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    """
    Staff pickers for the internal schedule: every service-providing title
    (barber, colorist, esthetician) plus assistants. The legacy
    `ILIKE '%barber%'` matched barbers and assistants but hid the colour and
    skin specialists from scheduling surfaces entirely.
    """
    barbers = db.query(Employee).options(joinedload(Employee.services)).filter(
        Employee.job_title.in_(list(STAFF_PICKER_JOB_TITLES)),
        Employee.is_active == True
    ).order_by(Employee.display_order.asc()).offset(offset).limit(limit).all()
    
    # Map service_ids for the frontend filtering
    for b in barbers:
        b.service_ids = [s.id for s in b.services]
        
    return barbers

@router.get("/{barber_id}")
def get_barber(
    barber_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    """
    Employee detail, shaped by who is asking.

    This used to answer with the full `EmployeeRead` for every staff role:
    `require_any_staff` admits cashiers and accountants too, so any of them
    could read any colleague's base_salary, bank_account and national_id by
    looping the id. The list route had already solved this with
    `EmployeeStaffPicker`; the detail route was the remaining hole.

    - owner/manager/admin: the full record (they run payroll/HR).
    - a barber: their own row only, with the commission rate they must see
      on their profile page (display-only; the PUT below refuses it).
    - everyone else: the contact-level `BarberProfileRead`.
    """
    barber = db.query(Employee).options(joinedload(Employee.services)).filter(Employee.id == barber_id).first()
    if not barber:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    role = getattr(current_user, "role", None)
    resolved = current_user.barber_id or current_user.employee_id
    if role in _SUPERVISOR_ROLES:
        return barber

    if role == "barber":
        if resolved != barber_id:
            # Same ownership rule the PUT enforces: a barber reads exactly
            # their own record.
            raise HTTPException(status_code=403, detail="غير مصرح لك بعرض هذا الملف")
        return BarberSelfProfileRead.model_validate(barber)

    return BarberProfileRead.model_validate(barber)

@router.put("/{barber_id}")
def update_barber_profile(
    barber_id: int,
    payload: BarberProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_barber_or_manager),
):
    """
    Update an employee's contact profile.

    A barber may edit their own row, but never its payroll inputs: the old
    mapping applied every payload field to the employee, so a barber could
    set their own `commission_rate` and print commission that no supervisor
    approved. Payroll fields are now supervisor-only, and a supervisor's
    rate is range-checked instead of being trusted to the UI.
    """
    barber = db.query(Employee).filter(Employee.id == barber_id).first()
    if not barber:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    role = getattr(current_user, "role", None)
    if role == "barber":
        resolved = current_user.barber_id or current_user.employee_id
        if resolved != barber_id:
            raise HTTPException(status_code=403, detail="غير مصرح لك بتعديل هذا الملف")
        if payload.commission_rate is not None:
            raise HTTPException(
                status_code=403,
                detail="معدل العمولة يُحدد من إدارة الموارد البشرية فقط",
            )
        mapping = _BARBER_SELF_MAPPING
    else:
        mapping = _SUPERVISOR_MAPPING
        if payload.commission_rate is not None:
            try:
                rate = Decimal(str(payload.commission_rate))
            except Exception:
                rate = None
            if rate is None or not (Decimal("0") <= rate <= _COMMISSION_RATE_MAX):
                raise HTTPException(
                    status_code=422,
                    detail="معدل العمولة يجب أن يكون بين 0 و 100",
                )

    previous_image_url = barber.profile_image_url
    for field, col in mapping.items():
        value = getattr(payload, field, None)
        if value is not None and hasattr(barber, col):
            setattr(barber, col, value)
    db.commit()
    db.refresh(barber)

    if role == "barber":
        # Do not hand a barber back their own payroll record as a "success".
        return BarberSelfProfileRead.model_validate(barber)

    # Same replaced-photo cleanup as the upload and HR-update routes: only
    # when the avatar actually changed and nothing else references the file.
    if previous_image_url and previous_image_url != barber.profile_image_url:
        still_referenced = (
            db.query(User)
            .filter(User.profile_image_url == previous_image_url)
            .first()
            is not None
            or db.query(Employee)
            .filter(
                Employee.profile_image_url == previous_image_url,
                Employee.id != barber.id,
            )
            .first()
            is not None
        )
        if not still_referenced:
            delete_replaced_upload(
                previous_image_url, barber.profile_image_url or ""
            )

    return barber


@router.post("/upload-image")
async def upload_barber_image(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_barber_or_manager),
):
    """
    Store a barber's photo and point the barber's row at it.

    This used to be a stub that accepted no file at all and answered with
    `/uploads/profiles/default.png` — a path nothing ever writes and nothing
    serves, so any caller that trusted it rendered a broken image. It now does
    what the caller asked, and like `employees/upload-image` it returns a
    relative path under `/uploads/profiles`, which is mounted statically.
    """
    content = await validate_image(file, max_size=5 * 1024 * 1024)
    upload_dir = get_upload_path("profiles")
    filename = process_image_content(content, file.filename, upload_dir)
    url = f"/uploads/profiles/{filename}"

    # A manager may upload a photo for any barber; a barber only their own, and
    # `require_barber_or_manager` already admits staff above a barber.
    target_id = (
        current_user.barber_id
        if current_user.role == "barber"
        else None
    )
    if target_id is not None:
        barber = db.query(Employee).filter(Employee.id == target_id).first()
        if barber is not None:
            replaced_url = barber.profile_image_url
            barber.profile_image_url = url
            db.add(barber)
            db.commit()

            # Same cleanup as the personal avatar route, with one guard the
            # personal route does not need: the linked user row may still
            # reference the old file (this endpoint only writes the employee
            # row), and deleting a referenced avatar would break it.
            still_referenced = (
                db.query(User)
                .filter(User.profile_image_url == replaced_url)
                .first()
                is not None
            )
            if not still_referenced:
                delete_replaced_upload(replaced_url, url)

    return {"url": url}
