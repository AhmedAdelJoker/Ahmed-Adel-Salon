from fastapi import Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.api.deps_auth import get_current_active_user
from app.models.pos_shift import PosShift
from app.models.user import User
from app.core.roles import is_role_allowed


def require_roles(*allowed_roles):
    def dependency(current_user: User = Depends(get_current_active_user)):
        if not is_role_allowed(current_user.role, *allowed_roles):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="لا تملك صلاحية للقيام بهذا الإجراء",
            )
        return current_user

    # Name the closure after what it actually enforces.
    #
    # Every gate here is a function object returned by this factory, so they all
    # share the inner name `dependency` and are indistinguishable by
    # introspection. That is not cosmetic: `scripts/audit_authorization.py`
    # walks the route dependency graph to find endpoints with no role check, and
    # it reported 155 unguarded mutations -- including
    # `DELETE /customers/archive/bulk-permanent`, which does have
    # `require_owner` and always did. Any future audit, doc generator, or review
    # tool hits the same wall, because the information is genuinely absent
    # rather than merely hard to reach.
    dependency.__name__ = f"require_roles[{'|'.join(allowed_roles)}]"
    dependency.__qualname__ = dependency.__name__
    return dependency


require_owner = require_roles("admin", "owner")
require_owner_manager_or_accountant = require_roles("admin", "owner", "manager", "accountant")
require_owner_or_admin = require_roles("owner", "admin")
require_manage_employees = require_roles("admin", "owner", "manager")
# Read-only roster access: the accountant runs payroll/attendance reports that
# render base_salary, so they need GET /employees (and archive/detail), while
# HR writes (create/update/delete) stay manage-employees-only.
require_view_employees = require_roles("admin", "owner", "manager", "accountant")
require_manage_appointments = require_roles("admin", "owner", "manager")
require_manage_catalog = require_roles("admin", "owner", "manager")
require_archive_manager = require_roles("admin", "owner", "manager")
# Invoice read vs write split: the accountant is read-only for invoices.
# They may list/open/export invoices (GET handlers use the *_read gate) but
# must not create invoices, draft-write, finalise or send documents
# (POST/PUT/DELETE handlers use the *_write gate). The original combined
# name is retained for other endpoints (e.g. cashbox/POS reads) so their
# gates do not change; new invoice handlers should pick read or write.
require_cashier_manager_owner_read = require_roles("cashier", "manager", "admin", "owner", "accountant")
require_cashier_manager_owner_write = require_roles("cashier", "manager", "admin", "owner")
require_cashier_manager_owner = require_cashier_manager_owner_read
# Approving a monthly vault statement is an accounting act: managers run the
# salon day-to-day, but accountants remain read/audit only (they can view the
# report, not freeze it).
require_cashbox_approver = require_roles("admin", "owner", "manager")
require_shift_operator = require_roles("cashier", "manager", "admin", "owner")
require_any_staff = require_roles("cashier", "barber", "manager", "admin", "owner", "accountant")
require_barber_only = require_roles("barber")
require_barber_or_manager = require_roles("barber", "admin", "owner", "manager")

# Financial decision gates (separation of duties): the accountant is
# read/audit only, and payroll decisions (audit/cancel) stay with the owners.
# Discounts and invoice adjustments are day-to-day management decisions.
require_payroll_decider = require_roles("admin", "owner")
require_discount_approver = require_roles("admin", "owner", "manager")

WORKING_HOURS_EDITOR_ROLES = ("admin", "owner", "manager")
require_working_hours_editor = require_roles(*WORKING_HOURS_EDITOR_ROLES)

# Salon settings writes (identity, tax, loyalty, landing content, publish
# snapshot payloads). Accountants are read/audit only here: they may GET the
# settings (any-staff) and own the financial-rules surface, but must not be
# able to reshape tax rates, discounts or the public site through this door.
# Managers are admitted by the gate but restricted to working-hours payloads
# inline in the handler, matching the surface the frontend actually shows them.
require_business_settings_writer = require_roles("admin", "owner", "manager")


def ensure_page_access(current_user: User, *page_paths: str) -> None:
    """Enforce per-user page revocations on the API, mirroring the frontend.

    Semantics match `hasRoleAccess` in the web app: an explicit
    `permissions[page] is False` revokes access even when the role gate would
    admit the user; an explicit `True` never *grants* beyond the role gate
    (handlers keep their role dependencies). Absent keys inherit the role.
    """
    permissions = getattr(current_user, "permissions", None)
    if not isinstance(permissions, dict):
        return
    for page_path in page_paths:
        if permissions.get(page_path) is False:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="هذه الصفحة غير مفعّلة لحسابك",
            )


def ensure_working_hours_editor(current_user: User) -> None:
    """Guard for endpoints whose role gate is wider than the hours policy.

    ``require_owner_manager_or_accountant`` also admits accountants, who must not reshape
    the salon-wide schedule, so any handler that accepts a ``working_hours``
    payload has to call this explicitly.
    """
    if not is_role_allowed(current_user.role, *WORKING_HOURS_EDITOR_ROLES):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="تعديل ساعات عمل الصالون متاح للمالك والمدير فقط",
        )


def get_current_active_shift(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    own_shift = (
        db.query(PosShift)
        .filter(PosShift.user_id == current_user.id, PosShift.status == "open")
        .order_by(PosShift.id.desc())
        .first()
    )
    if own_shift:
        return own_shift

    if current_user.role in {"admin", "owner", "manager"}:
        fallback_shift = (
            db.query(PosShift)
            .filter(PosShift.status == "open")
            .order_by(PosShift.id.desc())
            .first()
        )
        if fallback_shift:
            return fallback_shift

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="لا توجد وردية مفتوحة حالياً. افتح وردية نقطة البيع أولاً.",
    )


def get_current_active_superuser(
    current_user: User = Depends(get_current_active_user),
):
    if current_user.role not in {"admin", "owner"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="ليس لديك صلاحية للوصول إلى هذا المورد",
        )
    return current_user
