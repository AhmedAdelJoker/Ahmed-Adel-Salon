"""Backward-compatible + canonical bulk customer operations."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.sql import func

from app.api.deps import ensure_page_access, require_archive_manager, require_owner, require_shift_operator
from app.core.audit import audit_log_atomic
from app.db.session import get_db
from app.models.activity_log import ActivityLog
from app.models.customer import Customer
from app.models.member_account import MemberAccount
from app.models.user import User
from app.schemas.customer import CustomerRead
from app.services.customer_archive_service import (
    PHONE_PLACEHOLDER,
    RELATED_COUNT_SOURCES,
    counts_by_customer,
    customer_full_name,
    find_active_phone_conflict,
    normalized_customer_phone,
    restore_phone_conflict_message,
)

router = APIRouter(prefix="/customers", tags=["Customers"])


class BulkArchivePayload(BaseModel):
    # Spec body is {"ids": [...]}; `customer_ids` is accepted as an alias so
    # callers following the bulk-restore / bulk-permanent spelling also work.
    ids: Optional[list[int]] = None
    customer_ids: Optional[list[int]] = None
    # Why the batch is being archived: stored on every row and in the audit
    # trail. The single-delete path always required a reason; bulk did not,
    # which is how "bulk archive" ended up as the only explanation ever kept.
    reason: str = Field(min_length=3, max_length=500)


@router.post("/bulk/archive", operation_id="bulk_archive_customers_canonical")
@router.post("/bulk-archive")
def bulk_archive_customers(
    payload: BulkArchivePayload,
    request: Request = None,
    db: Session = Depends(get_db),
    # require_archive_manager is owner/admin/manager — the same gate as the
    # single restore and the archive read's write side. Cashier/accountant/
    # barber are excluded (the UI's bulk-restore button now matches this gate).
    current_user: User = Depends(require_archive_manager),
):
    """Bulk soft-archive customers, mirroring the single DELETE exactly:
    is_deleted/deleted_at/deleted_by/archive_reason="bulk archive", member
    accounts deactivated with a token_version bump, one commit for the
    batch, then one bulk audit row (the bulk-permanent pattern). Missing
    or already-deleted ids are reported as skipped, not errors."""
    ensure_page_access(current_user, "/customers")
    requested_ids = payload.ids if payload.ids is not None else payload.customer_ids
    if not requested_ids:
        raise HTTPException(status_code=400, detail="قائمة العملاء فارغة")
    archive_reason = payload.reason.strip()

    ordered_ids: list[int] = []
    seen: set[int] = set()
    for cid in requested_ids:
        if cid not in seen:
            seen.add(cid)
            ordered_ids.append(cid)

    customers_by_id = {
        c.customer_id: c
        for c in db.query(Customer)
        .filter(Customer.customer_id.in_(ordered_ids))
        .all()
    }
    accounts_by_customer = {}
    if customers_by_id:
        accounts_by_customer = {
            a.customer_id: a
            for a in db.query(MemberAccount)
            .filter(MemberAccount.customer_id.in_(list(customers_by_id.keys())))
            .all()
        }

    archived_ids: list[int] = []
    skipped_ids: list[int] = []
    for cid in ordered_ids:
        customer = customers_by_id.get(cid)
        if customer is None or customer.is_deleted:
            skipped_ids.append(cid)
            continue

        customer.is_deleted = True
        customer.deleted_at = func.now()
        customer.deleted_by_user_id = current_user.id
        customer.archive_reason = archive_reason

        account = accounts_by_customer.get(cid)
        if account is not None:
            account.is_active = False
            account.token_version = int(account.token_version or 0) + 1
            db.add(account)

        db.add(
            ActivityLog(
                user_id=current_user.id,
                action="soft_delete",
                entity_type="customer",
                entity_id=customer.customer_id,
                # No PII (name/phone): entity_id identifies the customer and the
                # trail outlives the row (GDPR / data-minimisation).
                description=f"حذف ناعم للعميل (عميل #{customer.customer_id}) - السبب: {archive_reason}",
            )
        )
        if account is not None:
            db.add(
                ActivityLog(
                    user_id=current_user.id,
                    action="deactivate_member_account",
                    entity_type="member_account",
                    entity_id=customer.customer_id,
                    description=f"تعطيل حساب العميل العام رقم {customer.customer_id} بسبب الأرشفة",
                )
            )

        archived_ids.append(cid)

    # Audit inside the same transaction: a failed audit row must roll the
    # batch back instead of leaving an untraced archive (CUST-15).
    audit_log_atomic(
        db, request, current_user,
        action="bulk_archive_customers",
        entity_type="customer",
        description={
            "archived_ids": archived_ids,
            "skipped_ids": skipped_ids,
            "archive_reason": archive_reason,
        },
    )
    db.commit()
    return {
        "archived_ids": archived_ids,
        "archived_count": len(archived_ids),
        "skipped_ids": skipped_ids,
    }


@router.post(
    "/bulk/restore",
    response_model=list[CustomerRead],
    operation_id="bulk_restore_customers_canonical",
)
@router.post("/archive/bulk-restore", response_model=list[CustomerRead])
def bulk_restore_customers(
    customer_ids: list[int] = Body(..., embed=True),
    db: Session = Depends(get_db),
    # Undo path for bulk-archive: same gate as single restore
    # (require_archive_manager = owner/admin/manager).
    current_user: User = Depends(require_archive_manager),
):
    """Bulk restore multiple archived customers. Owner/admin/manager."""
    ensure_page_access(current_user, "/customers")
    if not customer_ids:
        raise HTTPException(status_code=400, detail="قائمة العملاء فارغة")

    customers = db.query(Customer).filter(
        Customer.customer_id.in_(customer_ids),
        Customer.is_deleted == True
    ).all()

    if not customers:
        raise HTTPException(status_code=404, detail="لا يوجد عملاء في الأرشيف بالمعرفات المحددة")

    # Precheck every restore before mutating anything: the partial unique
    # index on phone_norm would otherwise fail the whole commit with an opaque
    # IntegrityError — including for two archived rows in this same batch
    # that share one normalized number.
    selected_ids = {c.customer_id for c in customers}
    first_by_norm: dict[str, Customer] = {}
    internal_duplicate_ids: set[int] = set()
    for candidate in customers:
        normalized = normalized_customer_phone(candidate)
        if not normalized or normalized == PHONE_PLACEHOLDER:
            continue
        existing = first_by_norm.get(normalized)
        if existing is None:
            first_by_norm[normalized] = candidate
        else:
            internal_duplicate_ids.add(existing.customer_id)
            internal_duplicate_ids.add(candidate.customer_id)

    conflict_details: list[str] = []
    for candidate in customers:
        if candidate.customer_id in internal_duplicate_ids:
            conflict_details.append(
                f"{customer_full_name(candidate) or 'عميل'} #{candidate.customer_id}: "
                f"رقم الهاتف ({candidate.phone}) مكرر داخل العملاء المحددين."
            )
            continue
        conflict = find_active_phone_conflict(
            db,
            phone=candidate.phone,
            normalized_phone=normalized_customer_phone(candidate),
            exclude_ids=selected_ids,
        )
        if conflict is not None:
            conflict_details.append(restore_phone_conflict_message(candidate, conflict))

    if conflict_details:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="تعذّرت الاستعادة الجماعية؛ " + "؛ ".join(conflict_details),
        )

    accounts_by_customer = {
        a.customer_id: a
        for a in db.query(MemberAccount)
        .filter(MemberAccount.customer_id.in_([c.customer_id for c in customers]))
        .all()
    }

    restored = []
    for customer in customers:
        customer.is_deleted = False
        customer.deleted_at = None
        customer.deleted_by_user_id = None
        customer.archive_reason = None

        # Align with single restore: bringing the customer back also brings
        # back the public-booking login (with a fresh token_version).
        account = accounts_by_customer.get(customer.customer_id)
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

        log = ActivityLog(
            user_id=current_user.id,
            action="restore",
            entity_type="customer",
            entity_id=customer.customer_id,
            # No PII (name/phone): entity_id identifies the customer (see bulk
            # archive note).
            description=f"استعادة جماعية (عميل #{customer.customer_id})"
        )
        db.add(log)
        restored.append(customer)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="تعذّرت الاستعادة الجماعية — أحد أرقام الهواتف مسجل بالفعل لعميل نشط آخر.",
        )
    for c in restored:
        db.refresh(c)
    return restored


@router.delete(
    "/bulk/permanent",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="bulk_permanent_delete_customers_canonical",
)
@router.delete("/archive/bulk-permanent", status_code=status.HTTP_204_NO_CONTENT)
def bulk_permanent_delete_customers(
    customer_ids: list[int] = Body(..., embed=True),
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Bulk permanently delete multiple archived customers (GDPR). Owner only."""
    if not customer_ids:
        raise HTTPException(status_code=400, detail="قائمة العملاء فارغة")

    customers = db.query(Customer).filter(
        Customer.customer_id.in_(customer_ids),
        Customer.is_deleted == True
    ).all()

    if not customers:
        raise HTTPException(status_code=404, detail="لا يوجد عملاء في الأرشيف بالمعرفات المحددة")

    # Pre-check: detect which customers have related records so the user gets
    # a precise, actionable error instead of an opaque 500 IntegrityError.
    #
    # One grouped query per table rather than six counts per customer. The
    # original loop issued 6 × N queries, so deleting 50 customers meant 300
    # round trips before the delete even started, and the answer was the same
    # shape of question for every table.
    related_by_customer: dict[int, int] = {c.customer_id: 0 for c in customers}

    for model, column in RELATED_COUNT_SOURCES:
        for key, count in counts_by_customer(db, model, column, [c.customer_id for c in customers]).items():
            related_by_customer[key] = related_by_customer.get(key, 0) + count

    blocked = []
    safe_to_delete = []
    for customer in customers:
        related_count = related_by_customer.get(customer.customer_id, 0)
        if related_count > 0:
            blocked.append((customer, related_count))
        else:
            safe_to_delete.append(customer)

    if not safe_to_delete:
        names = "، ".join(
            f"{c.first_name} {c.last_name} ({count} سجل)" for c, count in blocked
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "لا يمكن الحذف النهائي — كل العملاء المحددين لديهم سجلات مرتبطة "
                f"(فواتير/مواعيد/إلخ): {names}. "
                "احتفظ بهم في الأرشيف أو احذف السجلات المرتبطة أولاً."
            ),
        )

    for customer in safe_to_delete:
        log = ActivityLog(
            user_id=current_user.id,
            action="permanent_delete",
            entity_type="customer",
            entity_id=customer.customer_id,
            # No PII (name/phone): entity_id identifies the customer and the
            # trail outlives the row (GDPR / data-minimisation).
            description=f"حذف نهائي جماعي (عميل #{customer.customer_id})"
        )
        db.add(log)
        db.delete(customer)

    # Record which customers were destroyed. `safe_to_delete` rows are expunged
    # after commit, so the ids must be captured first. No PII (name/phone) —
    # this audit row outlives the customer, so re-storing their name/phone would
    # defeat the deletion (GDPR / data-minimisation).
    destroyed = [
        {"id": c.customer_id}
        for c in safe_to_delete
    ]
    try:
        audit_log_atomic(
            db, request, current_user,
            action="bulk_permanent_delete_customers",
            entity_type="customer",
            description={
                "deleted_count": len(destroyed),
                "blocked_count": len(blocked),
                "destroyed": destroyed,
            },
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "فشل الحذف النهائي — بعض العملاء لديهم سجلات مرتبطة "
                "(فواتير، مواعيد، إلخ). "
                "احتفظ بهم في الأرشيف أو احذف السجلات المرتبطة أولاً."
            ),
        )

    # If we deleted some but not all, surface a clear partial-success message.
    if blocked:
        blocked_names = "، ".join(
            f"{c.first_name} {c.last_name}" for c, _ in blocked
        )
        return JSONResponse(
            status_code=status.HTTP_207_MULTI_STATUS,
            content={
                "deleted": [c.customer_id for c in safe_to_delete],
                "blocked": [{"id": c.customer_id, "name": f"{c.first_name} {c.last_name}", "related_records": count} for c, count in blocked],
                "detail": f"تم حذف {len(safe_to_delete)} عميل. تعذّر حذف {len(blocked)} عميل لوجود سجلات مرتبطة: {blocked_names}.",
            },
        )
    return None
