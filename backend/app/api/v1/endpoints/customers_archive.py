"""Archived customer listing, restoration and permanent deletion."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from sqlalchemy.sql import func

from app.api.deps import require_owner, require_owner_or_manager
from app.core.audit import audit_log
from app.db.session import get_db
from app.models.activity_log import ActivityLog
from app.models.customer import Customer
from app.models.member_account import MemberAccount
from app.models.user import User
from app.schemas.customer import CustomerArchiveRead, CustomerRead
from app.services.customer_archive_service import (
    find_active_phone_conflict,
    normalized_customer_phone,
    restore_phone_conflict_message,
)

router = APIRouter(prefix="/customers", tags=["Customers"])


@router.get("/archive", response_model=list[CustomerArchiveRead])
def list_archived_customers(
    response: Response,
    q: Optional[str] = Query(None, max_length=100),
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    """List soft-deleted (archived) customers with search + pagination.

    Mirrors the active list: `q` searches name/phone/email and the filtered
    total comes back in `X-Total-Count`, so the archive UI can paginate
    instead of silently stopping at the first page.
    """
    query = db.query(Customer).filter(Customer.is_deleted == True)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Customer.first_name.ilike(like),
                Customer.last_name.ilike(like),
                Customer.phone.ilike(like),
                Customer.second_phone.ilike(like),
                Customer.email.ilike(like),
            )
        )
    total = query.with_entities(func.count()).order_by(None).scalar() or 0
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
    return (
        query.options(joinedload(Customer.deleted_by))
        .order_by(Customer.deleted_at.desc().nullslast())
        .offset(offset)
        .limit(limit)
        .all()
    )


@router.post("/{customer_id}/restore", response_model=CustomerRead)
def restore_customer(
    customer_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Restore a soft-deleted customer. Owner only."""
    customer = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")
    
    if not customer.is_deleted:
        raise HTTPException(status_code=400, detail="العميل نشط بالفعل وليس في الأرشيف")

    # An archived row may keep a phone that has since been registered to a
    # newer active customer. Restoring it then violates the partial unique
    # index on phone_norm; report the owner of the number instead of a 500.
    restore_phone = customer.phone
    conflict = find_active_phone_conflict(
        db,
        phone=restore_phone,
        normalized_phone=normalized_customer_phone(customer),
        exclude_ids={customer.customer_id},
    )
    if conflict is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=restore_phone_conflict_message(customer, conflict),
        )

    customer.is_deleted = False
    customer.deleted_at = None
    customer.deleted_by_user_id = None
    customer.archive_reason = None

    # Restoring is an explicit owner decision, so the public login comes back too.
    account = db.query(MemberAccount).filter(
        MemberAccount.customer_id == customer_id
    ).first()
    if account is not None and not account.is_active:
        account.is_active = True
        account.token_version = int(account.token_version or 0) + 1
        db.add(account)
        db.add(
            ActivityLog(
                user_id=current_user.id,
                action="activate_member_account",
                entity_type="member_account",
                entity_id=customer.customer_id,
                description=f"إعادة تفعيل حساب العميل العام رقم {customer.customer_id} بعد الاستعادة",
            )
        )

    # Log restoration
    log = ActivityLog(
        user_id=current_user.id,
        action="restore",
        entity_type="customer",
        entity_id=customer.customer_id,
        description=f"استعادة العميل من الأرشيف: {customer.first_name} {customer.last_name} (رقم: {customer.phone})"
    )
    db.add(log)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "لا يمكن استعادة العميل — رقم الهاتف "
                f"({restore_phone}) مسجل بالفعل لعميل نشط آخر."
            ),
        )
    db.refresh(customer)
    return customer


@router.delete("/{customer_id}/permanent", status_code=status.HTTP_204_NO_CONTENT)
def permanent_delete_customer(
    customer_id: int,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Permanently delete a customer (GDPR compliance). Owner only.
    Note: This will fail if customer has related invoices/appointments due to FK constraints.
    """
    customer = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")

    # Snapshot before delete — after `db.delete()` the ORM state is expunged,
    # so this is the last chance to record what was destroyed.
    snapshot = {
        "name": f"{customer.first_name} {customer.last_name}".strip(),
        "phone": customer.phone,
    }

    # Log permanent deletion before deleting
    log = ActivityLog(
        user_id=current_user.id,
        action="permanent_delete",
        entity_type="customer",
        entity_id=customer.customer_id,
        description=f"حذف نهائي للعميل: {customer.first_name} {customer.last_name} (رقم: {customer.phone})"
    )
    db.add(log)

    db.delete(customer)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "لا يمكن الحذف النهائي — العميل لديه سجلات مرتبطة "
                "(فواتير، مواعيد، سجلات حضور، إلخ). "
                "احتفظ به في الأرشيف أو احذف السجلات المرتبطة أولاً."
            ),
        )
    audit_log(
        db, request, current_user,
        action="permanent_delete_customer",
        entity_type="customer",
        entity_id=customer_id,
        description={"destroyed": snapshot},
    )
    return None
