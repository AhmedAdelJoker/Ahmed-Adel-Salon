from fastapi import APIRouter, Depends, HTTPException, status, File, UploadFile
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.db.session import get_db
from app.api.deps_auth import get_current_active_user
from app.models.user import User
from app.schemas.profile import ProfileRead, ProfileUpdate
from app.core.upload_security import delete_replaced_upload, validate_image
from app.utils.media import process_image_content, get_upload_path

router = APIRouter(prefix="/profile", tags=["Profile"])


@router.get("", response_model=ProfileRead)
def read_profile(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    # Fallback to employee profile image if user one is not set
    profile_image_url = current_user.profile_image_url
    if not profile_image_url and current_user.employee:
        profile_image_url = current_user.employee.profile_image_url

    employee = current_user.employee
    return {
        "id": current_user.id,
        "username": current_user.username,
        "full_name": current_user.full_name,
        "email": current_user.email,
        "role": current_user.role,
        "is_active": current_user.is_active,
        "created_at": current_user.created_at,
        "display_name": current_user.display_name,
        "bio_ar": current_user.bio_ar,
        "address": employee.detailed_address if employee else None,
        # Read-only display for staff with a linked employee row. A NULL
        # commission rate stays NULL: 0% is a real setting and must not be
        # coerced into a default here.
        "commission_rate": (
            float(employee.commission_rate)
            if employee and employee.commission_rate is not None
            else None
        ),
        "profile_image_url": profile_image_url,
        "barber_id": current_user.employee_id,
        # Same contract as GET /auth/me: never leave this to the schema
        # default, or an enabled account reads as disabled.
        "totp_enabled": bool(current_user.totp_enabled),
    }


@router.post("/avatar", response_model=ProfileRead)
async def upload_avatar(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    # Phase 3: validate MIME/size/filename before processing. validate_image
    # streams the body in bounded chunks and aborts past the cap, so an
    # oversized upload is rejected while reading — not after buffering.
    content = await validate_image(file, max_size=5 * 1024 * 1024)
    upload_dir = get_upload_path("profiles")
    filename = process_image_content(content, file.filename, upload_dir)

    # Save path in DB (relative URL)
    relative_path = f"/uploads/profiles/{filename}"
    replaced_urls = [current_user.profile_image_url]

    # If user is linked to an employee, update employee image too for synchronization
    if current_user.employee:
        replaced_urls.append(current_user.employee.profile_image_url)
        current_user.employee.profile_image_url = relative_path
        db.add(current_user.employee)

    current_user.profile_image_url = relative_path
    db.add(current_user)
    db.commit()
    db.refresh(current_user)

    for replaced_url in replaced_urls:
        delete_replaced_upload(replaced_url, relative_path)

    return read_profile(db=db, current_user=current_user)


@router.put("", response_model=ProfileRead)
def update_profile(
    payload: ProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Apply a profile edit.

    An absent key means "leave it alone"; a key that was actually sent — even
    as `""` or `null` — means "set it to that", so clearing an optional field
    clears it instead of silently resurrecting the old value. Every one of
    these fields is optional on the form, and `null` is what the frontend
    already sends for the two it knew about.
    """
    touched = payload.model_fields_set

    if "full_name" in touched:
        current_user.full_name = payload.full_name

    if "email" in touched:
        # The users.email column has no unique constraint today, so the
        # IntegrityError branch below never fires for duplicates. Check
        # explicitly so the 409 the form already understands is real; the
        # branch stays for deployments that add the DB-level constraint.
        if payload.email:
            duplicate = (
                db.query(User)
                .filter(User.email == payload.email, User.id != current_user.id)
                .first()
            )
            if duplicate:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="البريد الإلكتروني مستخدم بالفعل",
                )
        current_user.email = payload.email

    # Update employee details if linked
    if current_user.employee:
        if "display_name" in touched:
            current_user.employee.display_name = payload.display_name
        if "bio_ar" in touched:
            current_user.employee.bio_ar = payload.bio_ar
        # The barber's own address. Absorbs what the former /barber/profile
        # page wrote through `PUT /barbers/{id}` (detailed_address), so the
        # merged settings surface keeps the field the barber already had.
        if "address" in touched:
            current_user.employee.detailed_address = payload.address
        db.add(current_user.employee)

    db.add(current_user)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="البريد الإلكتروني مستخدم بالفعل",
        )

    db.refresh(current_user)
    return read_profile(db=db, current_user=current_user)


# Password changes live exclusively at POST /auth/change-password
# (password_service.change_password: strength policy, token invalidation and
# audit on failure and success). The former unaudited duplicate route that
# lived here was removed so there is one behaviour to reason about.