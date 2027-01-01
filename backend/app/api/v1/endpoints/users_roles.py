from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.api.deps import ensure_page_access, require_roles
from app.models.user import User
from app.schemas.user_role import UserCreate, UserRead, UserRoleUpdate, UserActiveUpdate, UserUpdate
from app.core.security import get_password_hash
from app.core.roles import UserRole, normalize_role
from app.core.rbac import can_access
from app.services.activity_log_service import log_activity

require_manage_users = require_roles("owner", "admin")


def _ensure_users_page_access(current_user: User = Depends(require_manage_users)) -> User:
    """Explicit per-page revocation wins over the role gate (mirrors the FE).

    Applied at router level so every user-management operation — reads and
    writes alike — honors a revocation of the settings/security surface.
    """
    ensure_page_access(current_user, "/owner/settings", "/owner/security-access")
    return current_user


def _audit_user(db: Session, current_user: User, action: str, target: User, detail: str) -> None:
    """Audit a user-management mutation in the caller's transaction.

    ``commit=False`` is deliberate: the audit row and the mutation land
    together or not at all. Field *names* only are recorded — never password
    material or permission values.
    """
    log_activity(
        db,
        user_id=current_user.id,
        action=action,
        entity_type="User",
        entity_id=str(target.id),
        description=f"{detail} (المستخدم: {target.username})",
        commit=False,
    )


def _ensure_not_last_active_owner(
    db: Session, user: User, *, will_remain_active_owner: bool
) -> None:
    """Refuse demoting/deactivating/deleting the last active owner.

    The hierarchy guard allows equal-level edits (owner -> owner), so without
    this two owners could demote each other in turn and lock the salon out of
    account administration entirely.
    """
    if will_remain_active_owner:
        return
    if normalize_role(user.role) != UserRole.OWNER.value or not user.is_active:
        return
    others = (
        db.query(User.id)
        .filter(
            User.role == UserRole.OWNER.value,
            User.is_active.is_(True),
            User.id != user.id,
        )
        .count()
    )
    if others == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="لا يمكن إزالة آخر مالك نشط من النظام",
        )

router = APIRouter(
    prefix="/users",
    tags=["Users Roles Management"],
    dependencies=[Depends(_ensure_users_page_access)],
)
ALLOWED_ROLES = {
    UserRole.OWNER.value,
    UserRole.ADMIN.value,
    UserRole.MANAGER.value,
    UserRole.CASHIER.value,
    UserRole.BARBER.value,
    UserRole.ACCOUNTANT.value,
}

@router.get("", response_model=list[UserRead])
def list_users(
    response: Response,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_users),
):
    query = db.query(User).order_by(User.id.desc())
    response.headers["X-Total-Count"] = str(query.count())
    users = query.offset(skip).limit(limit).all()
    for user in users:
        if user.employee:
            if not user.profile_image_url:
                user.profile_image_url = user.employee.profile_image_url
            user.job_title = user.employee.job_title
    return users

@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(payload: UserCreate, db: Session = Depends(get_db), current_user: User = Depends(require_manage_users)):
    normalized_role = normalize_role(payload.role)
    if normalized_role not in ALLOWED_ROLES:
        raise HTTPException(status_code=400, detail="الدور غير صالح")
    if not can_access(normalized_role, current_user.role):
        raise HTTPException(status_code=403, detail="لا يمكنك إنشاء مستخدم بدور أعلى من دورك")
    
    user = User(
        username=payload.username,
        hashed_password=get_password_hash(payload.password),
        full_name=payload.full_name,
        email=payload.email,
        role=normalized_role,
        is_active=payload.is_active,
        permissions=payload.permissions,
    )
    db.add(user)
    try:
        db.flush()
        _audit_user(db, current_user, "CREATE_USER", user, f"إنشاء مستخدم بدور {normalized_role}")
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="اسم المستخدم مستخدم بالفعل")
    db.refresh(user)
    return user

@router.get("/{user_id}", response_model=UserRead)
def get_user(user_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_manage_users)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="المستخدم غير موجود")
    if user.employee:
        if not user.profile_image_url:
            user.profile_image_url = user.employee.profile_image_url
        user.job_title = user.employee.job_title
    return user


@router.patch("/{user_id}", response_model=UserRead)
def partial_update_user(user_id: int, payload: dict, db: Session = Depends(get_db), current_user: User = Depends(require_manage_users)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="المستخدم غير موجود")

    # Hierarchy guard, matching PUT and PATCH /role: without it an `admin`
    # (level 90) could rename, re-mail or deactivate an `owner` (level 100)
    # through this endpoint while every other route correctly refuses.
    if not can_access(user.role, current_user.role):
        raise HTTPException(status_code=403, detail="لا يمكنك تعديل مستخدم بدور أعلى من دورك")

    if payload.get("is_active") is False:
        _ensure_not_last_active_owner(db, user, will_remain_active_owner=False)

    # Only allow specific fields to be updated
    allowed_fields = ["full_name", "email", "profile_image_url", "barber_id", "is_active"]
    changed_fields = [field for field in payload if field in allowed_fields]
    for field, value in payload.items():
        if field in allowed_fields:
            setattr(user, field, value)

    # barber_id references employees.id; an unvalidated value turns the next
    # flush into a 500 (or a silent dangling pointer where FKs are off).
    if "barber_id" in payload and payload["barber_id"] is not None:
        from app.models.employee import Employee

        exists = db.query(Employee.id).filter(Employee.id == payload["barber_id"]).first()
        if not exists:
            raise HTTPException(status_code=400, detail="الحلاق المحدد غير موجود")

    if changed_fields:
        _audit_user(
            db, current_user, "UPDATE_USER", user,
            f"تعديل جزئي: {', '.join(changed_fields)}",
        )
    db.commit()
    db.refresh(user)
    if user.employee:
        if not user.profile_image_url:
            user.profile_image_url = user.employee.profile_image_url
        user.job_title = user.employee.job_title
    return user


@router.put("/{user_id}", response_model=UserRead)
def update_user(user_id: int, payload: UserUpdate, db: Session = Depends(get_db), current_user: User = Depends(require_manage_users)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="المستخدم غير موجود")

    normalized_role = normalize_role(payload.role)
    if normalized_role not in ALLOWED_ROLES:
        raise HTTPException(status_code=400, detail="الدور غير صالح")
    if not can_access(normalized_role, current_user.role):
        raise HTTPException(status_code=403, detail="لا يمكنك تعيين دور أعلى من دورك")
    if not can_access(user.role, current_user.role):
        raise HTTPException(status_code=403, detail="لا يمكنك تعديل مستخدم بدور أعلى من دورك")

    _ensure_not_last_active_owner(
        db,
        user,
        will_remain_active_owner=(
            normalized_role == UserRole.OWNER.value and bool(payload.is_active)
        ),
    )
    _audit_detail_parts: list[str] = []
    if normalize_role(user.role) != normalized_role:
        _audit_detail_parts.append(f"الدور {normalize_role(user.role)} ← {normalized_role}")
    if bool(user.is_active) != bool(payload.is_active):
        _audit_detail_parts.append("الحالة: مفعّل" if payload.is_active else "الحالة: معطّل")
    if payload.password:
        _audit_detail_parts.append("إعادة تعيين كلمة المرور")
    if payload.permissions is not None:
        _audit_detail_parts.append("تعديل الصلاحيات المخصصة")

    # The edit form sends username as a first-class field, so honour it.
    # JWTs carry `sub=username`, so existing sessions of this user keep
    # working only until the username lookup changes — a rename is
    # effectively a session-terminating event for the affected account.
    new_username = payload.username.strip()
    if new_username != user.username:
        if db.query(User.id).filter(User.username == new_username, User.id != user.id).first():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="اسم المستخدم مستخدم بالفعل")
        _audit_detail_parts.append("تغيير اسم المستخدم (ينهي جلساته)")
        user.username = new_username

    user.full_name = payload.full_name
    user.email = payload.email
    if normalized_role != user.role:
        user.role = normalized_role
        user.token_version = int(user.token_version or 0) + 1
    user.is_active = payload.is_active

    # Absent key = no change; explicit {} = reset to role defaults. The
    # permissions dialog always sends the full override map it edited.
    if payload.permissions is not None:
        user.permissions = payload.permissions


    if payload.password:
        user.hashed_password = get_password_hash(payload.password)
        user.token_version = int(user.token_version or 0) + 1

    if _audit_detail_parts:
        _audit_user(db, current_user, "UPDATE_USER", user, "؛ ".join(_audit_detail_parts))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="اسم المستخدم مستخدم بالفعل")
    db.refresh(user)
    return user

@router.patch("/{user_id}/role", response_model=UserRead)
def update_user_role(user_id: int, payload: UserRoleUpdate, db: Session = Depends(get_db), current_user: User = Depends(require_manage_users)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="المستخدم غير موجود")
    normalized_role = normalize_role(payload.role)
    if normalized_role not in ALLOWED_ROLES:
        raise HTTPException(status_code=400, detail="الدور غير صالح")
    if not can_access(normalized_role, current_user.role):
        raise HTTPException(status_code=403, detail="لا يمكنك تعيين دور أعلى من دورك")
    if not can_access(user.role, current_user.role):
        raise HTTPException(status_code=403, detail="لا يمكنك تعديل مستخدم بدور أعلى من دورك")
    _ensure_not_last_active_owner(
        db,
        user,
        will_remain_active_owner=(
            normalized_role == UserRole.OWNER.value and bool(user.is_active)
        ),
    )
    _old_role = normalize_role(user.role)
    if normalized_role != UserRole.BARBER.value:
        user.barber_id = None
    if normalized_role != user.role:
        user.role = normalized_role
        user.token_version = int(user.token_version or 0) + 1
    if normalize_role(user.role) != _old_role:
        _audit_user(
            db, current_user, "UPDATE_USER_ROLE", user,
            f"تغيير الدور {_old_role} ← {normalized_role}",
        )
    db.commit()
    db.refresh(user)
    return user

@router.patch("/{user_id}/active", response_model=UserRead)
def update_user_active(user_id: int, payload: UserActiveUpdate, db: Session = Depends(get_db), current_user: User = Depends(require_manage_users)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="المستخدم غير موجود")
    if not can_access(user.role, current_user.role):
        raise HTTPException(status_code=403, detail="لا يمكنك تعديل مستخدم بدور أعلى من دورك")
    _ensure_not_last_active_owner(
        db, user, will_remain_active_owner=bool(payload.is_active)
    )
    _was_active = bool(user.is_active)
    user.is_active = payload.is_active
    if _was_active != bool(payload.is_active):
        _audit_user(
            db,
            current_user,
            "ACTIVATE_USER" if payload.is_active else "DEACTIVATE_USER",
            user,
            "تفعيل الحساب" if payload.is_active else "تعطيل الحساب",
        )
    db.commit()
    db.refresh(user)
    return user


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: int, response: Response, db: Session = Depends(get_db), current_user: User = Depends(require_manage_users)):
    if current_user.id == user_id:
        raise HTTPException(status_code=400, detail="لا يمكن حذف حسابك الحالي")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="المستخدم غير موجود")
    if not can_access(user.role, current_user.role):
        raise HTTPException(status_code=403, detail="لا يمكنك حذف مستخدم بدور أعلى من دورك")
    _ensure_not_last_active_owner(db, user, will_remain_active_owner=False)

    if user.employee:
        user.employee.user_id = None
    _target_id = user.id
    try:
        _audit_user(db, current_user, "DELETE_USER", user, "حذف مستخدم")
        db.delete(user)
        db.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    except IntegrityError:
        # Related rows (invoices, appointments, ...) reference this account,
        # so a hard delete is impossible. The honest outcome is a documented
        # deactivation -- surfaced as 200 + body so the client can say
        # "deactivated" instead of pretending the user was erased.
        db.rollback()
        user = db.query(User).filter(User.id == _target_id).first()
        user.is_active = False
        _audit_user(db, current_user, "DEACTIVATE_USER", user, "تعطيل بدل الحذف (قيود علاقات)")
        db.commit()
        response.status_code = status.HTTP_200_OK
        return {"deactivated": True, "user_id": user.id}
