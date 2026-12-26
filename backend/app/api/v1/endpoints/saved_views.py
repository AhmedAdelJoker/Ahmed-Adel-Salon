from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_roles
from app.models.saved_view import SavedView
from app.models.user import User
from app.schemas.saved_view import (
    VALID_KINDS,
    SavedViewCreate,
    SavedViewRead,
    SavedViewUpdate,
    validate_saved_view_payload,
)

router = APIRouter(prefix="/saved-views", tags=["Saved Views"])

_AUTHENTICATED_ROLES = require_roles("admin", "manager", "owner", "accountant", "cashier", "barber")
_KIND_ROLES = {
    "reports": {"admin", "manager", "owner", "accountant"},
    "dashboards": {"admin", "manager", "owner", "accountant"},
    "expenses": {"admin", "manager", "owner", "accountant", "cashier"},
    "payroll": {"admin", "manager", "owner", "accountant"},
    # Front-desk kinds follow the corresponding page access in the router
    # registry (invoices/customers: front desk + accountant read; bookings
    # and the schedule timeline: operations, barber included).
    "invoices": {"admin", "manager", "owner", "accountant", "cashier"},
    "bookings": {"admin", "manager", "owner", "cashier", "barber"},
    # The customers page is open to accountants too (route FRONT_DESK_ACC).
    "customers": {"admin", "manager", "owner", "cashier", "accountant"},
    # The archive mirrors GET /customers/archive.
    "customers_archive": {"admin", "manager", "owner", "accountant"},
    "appointments": {"admin", "manager", "owner", "cashier", "barber"},
    # The HR roster page is owner/manager only (route registry).
    "hr_roster": {"admin", "manager", "owner"},
    # The approval center is management + accountant (route registry).
    "approvals": {"admin", "manager", "owner", "accountant"},
    # The attendance page is a management surface (leave approvals include
    # accountants; cashiers register punches but do not own these views).
    "attendance": {"admin", "manager", "owner", "accountant"},
    # Financial reports: same finance roles as the summary endpoint.
    "financial_report": {"admin", "manager", "owner", "accountant"},
    # Cashbox: same width as the cashbox read endpoints plus accountant.
    "cashbox": {"admin", "manager", "owner", "accountant", "cashier"},
    # Drawer settlement page (route FINANCE_MGMT): management + accountant.
    "cashbox_settlement": {"admin", "manager", "owner", "accountant"},
}


def _validate_kind(kind: str | None) -> None:
    if kind is not None and kind not in VALID_KINDS:
        raise HTTPException(status_code=422, detail=f"kind must be one of {VALID_KINDS}")


def _ensure_kind_role(kind: str, user: User) -> None:
    role = str(getattr(user, "role", "") or "").strip().lower()
    if role not in _KIND_ROLES.get(kind, set()):
        raise HTTPException(status_code=403, detail="لا تملك صلاحية للقيام بهذا الإجراء")


def _own_view(db: Session, view_id: int, user_id: int) -> SavedView:
    row = (
        db.query(SavedView)
        .filter(SavedView.id == view_id, SavedView.user_id == user_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Saved view not found")
    return row


@router.get("", response_model=list[SavedViewRead])
def list_saved_views(
    kind: str = Query("reports"),
    db: Session = Depends(get_db),
    current_user: User = Depends(_AUTHENTICATED_ROLES),
):
    _validate_kind(kind)
    _ensure_kind_role(kind, current_user)
    return (
        db.query(SavedView)
        .filter(SavedView.user_id == current_user.id, SavedView.kind == kind)
        .order_by(SavedView.updated_at.desc(), SavedView.id.desc())
        .all()
    )


@router.post("", response_model=SavedViewRead, status_code=201)
def create_saved_view(
    payload: SavedViewCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(_AUTHENTICATED_ROLES),
):
    _validate_kind(payload.kind)
    _ensure_kind_role(payload.kind, current_user)
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="name is required")
    try:
        validate_saved_view_payload(payload.kind, payload.payload or {})
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    row = SavedView(
        user_id=current_user.id,
        kind=payload.kind,
        name=name,
        payload=payload.payload or {},
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A saved view with this name already exists")
    db.refresh(row)
    return row


@router.put("/{view_id}", response_model=SavedViewRead)
def update_saved_view(
    view_id: int,
    payload: SavedViewUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(_AUTHENTICATED_ROLES),
):
    row = _own_view(db, view_id, current_user.id)
    _ensure_kind_role(row.kind, current_user)
    if payload.name is not None:
        name = payload.name.strip()
        if not name:
            raise HTTPException(status_code=422, detail="name is required")
        row.name = name
    if payload.payload is not None:
        try:
            validate_saved_view_payload(row.kind, payload.payload)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
        row.payload = payload.payload
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A saved view with this name already exists")
    db.refresh(row)
    return row


@router.delete("/{view_id}", status_code=204)
def delete_saved_view(
    view_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(_AUTHENTICATED_ROLES),
):
    row = _own_view(db, view_id, current_user.id)
    _ensure_kind_role(row.kind, current_user)
    db.delete(row)
    db.commit()
    return None
