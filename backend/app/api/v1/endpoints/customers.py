from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status, Body
from fastapi.responses import JSONResponse
from sqlalchemy import or_
from sqlalchemy.sql import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from typing import Optional

from pydantic import BaseModel

from app.db.session import get_db
from app.api.deps import require_any_staff, require_owner, require_owner_or_manager, require_shift_operator
from app.models.user import User
from app.models.customer import Customer, normalize_phone
from app.models.member_account import MemberAccount
from app.models.appointment import Appointment
from app.models.activity_log import ActivityLog
from app.models.invoice import Invoice
from app.models.service_session import ServiceSession
from app.models.customer_cancellation_log import CustomerCancellationLog
from app.models.waitlist_entry import WaitlistEntry
from app.models.walk_in_queue import WalkInQueue
from app.models.loyalty_ledger import LoyaltyLedgerEntry
from app.models.cash_transaction import CashTransaction
from app.schemas.customer import (
    CustomerCreate,
    CustomerRead,
    CustomerSearchRead,
    CustomerUpdate,
    CustomerArchiveRead,
)
from app.services.loyalty_service import refresh_customer_tier, sweep_expired_points
from app.core.pagination import PageParams, paginate
from app.core.audit import audit_log

router = APIRouter(prefix="/customers", tags=["Customers"])


@router.get("", response_model=list[CustomerRead])
def list_customers(
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
    # Legacy params (kept for backward compatibility)
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    skip: Optional[int] = Query(None, ge=0),
    # Modern pagination — Phase 2
    page: int = Query(1, ge=1, le=10_000, description="1-indexed page"),
    size: int = Query(25, ge=1, le=500, description="Items per page"),
    sort: Optional[str] = Query(None, description="Sort field. '-' prefix for DESC"),
    # Filters
    q: Optional[str] = Query(None, max_length=100),
    segment: str = Query("all"),
):
    query = db.query(Customer).filter(Customer.is_deleted == False)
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
    seg = (segment or "all").lower()
    if seg == "vip":
        query = query.filter(Customer.visits_count > 10)
    elif seg == "regular":
        query = query.filter(Customer.visits_count.between(2, 10))
    elif seg == "new":
        query = query.filter(Customer.visits_count <= 1)

    # Phase 2: use PageParams for consistent envelope, but preserve legacy
    # `limit`/`offset`/`skip` behavior for callers that still use them.
    if page > 1 or size != 25:
        # Modern path — use paginate() helper
        params = PageParams(page=page, size=size, sort=sort)
        result = paginate(
            query, params,
            sort_columns={
                "id": Customer.customer_id,
                "name": Customer.first_name,
                "created_at": Customer.created_at,
                "visits_count": Customer.visits_count,
            },
        )
        if sweep_expired_points(db, list(result.items)):
            db.commit()
        if response is not None:
            response.headers["X-Total-Count"] = str(result.total)
            response.headers["X-Page"] = str(result.page)
            response.headers["X-Page-Size"] = str(result.size)
        return list(result.items)

    # Legacy path — preserve original behavior
    # `Query.count()` compiles to `SELECT count(*) FROM (SELECT <every mapped
    # column> ...) AS anon_1`, so it drags the whole row through a derived table
    # on every request. Replacing the projection with a bare count and dropping
    # the ORDER BY keeps the same filters without the subquery.
    total = query.with_entities(func.count()).order_by(None).scalar() or 0
    eff_offset = skip if skip is not None else max(offset, 0)
    eff_limit = max(1, min(limit, 1000))
    customers = (
        query.order_by(Customer.customer_id.desc())
        .offset(eff_offset)
        .limit(eff_limit)
        .all()
    )
    if sweep_expired_points(db, customers):
        db.commit()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
    return customers


@router.get("/stats")
def customers_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    """Aggregated customer stats (scales: no row fetching)."""
    base = db.query(Customer).filter(Customer.is_deleted == False)
    total = base.count()
    vip_count = base.filter(Customer.visits_count > 10).count()
    regular_count = base.filter(Customer.visits_count.between(2, 10)).count()
    new_count = base.filter(Customer.visits_count <= 1).count()
    avg_spend = base.with_entities(func.avg(Customer.lifetime_spend)).scalar()
    dup_rows = (
        db.query(Customer.phone, func.count(Customer.customer_id).label("cnt"))
        .filter(Customer.is_deleted == False)
        .filter(Customer.phone.isnot(None))
        .group_by(Customer.phone)
        .having(func.count(Customer.customer_id) > 1)
        .order_by(func.count(Customer.customer_id).desc())
        .limit(5000)
        .all()
    )
    return {
        "total": total,
        "vip_count": vip_count,
        "regular_count": regular_count,
        "new_count": new_count,
        "avg_spend": round(float(avg_spend or 0), 2),
        "duplicate_group_count": len(dup_rows),
        "duplicate_customer_count": sum(int(r.cnt) for r in dup_rows),
        "duplicates_truncated": len(dup_rows) >= 5000,
    }


@router.get("/duplicates")
def duplicate_customer_groups(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
    max_groups: int = Query(50, ge=1, le=200),
    max_group_size: int = Query(6, ge=2, le=20),
):
    """Active customers sharing one phone number, grouped for the merge UI."""
    phones = [
        row[0]
        for row in (
            db.query(Customer.phone)
            .filter(Customer.is_deleted == False, Customer.phone.isnot(None))
            .group_by(Customer.phone)
            .having(func.count(Customer.customer_id) > 1)
            .order_by(func.count(Customer.customer_id).desc())
            .limit(max_groups)
            .all()
        )
    ]
    if not phones:
        return {"groups": [], "truncated": False}

    members = (
        db.query(Customer)
        .filter(Customer.is_deleted == False, Customer.phone.in_(phones))
        .order_by(Customer.phone.asc(), Customer.customer_id.asc())
        .all()
    )
    by_phone: dict[str, list] = {}
    for member in members:
        by_phone.setdefault(member.phone, []).append(member)

    groups = []
    for phone in phones:
        rows = by_phone.get(phone, [])
        if len(rows) < 2:
            continue
        groups.append({
            "phone": phone,
            "customers": [
                {
                    "customer_id": c.customer_id,
                    "first_name": c.first_name,
                    "last_name": c.last_name,
                    "phone": c.phone,
                    "second_phone": c.second_phone,
                    "visits_count": int(c.visits_count or 0),
                    "lifetime_spend": float(c.lifetime_spend or 0),
                    "current_tier": c.current_tier,
                    "created_at": c.created_at,
                }
                for c in rows[:max_group_size]
            ],
        })
        if len(groups) >= max_groups:
            break

    return {"groups": groups, "truncated": len(groups) >= max_groups}


@router.post("/{customer_id}/merge", response_model=CustomerRead)
def merge_customer(
    customer_id: int,
    target_customer_id: int = Body(..., embed=True),
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Merge `customer_id` (source) into `target_customer_id` (kept).

    Every related record (appointments, invoices, sessions, cancellations,
    waitlist, walk-in queue) is repointed to the target; loyalty aggregates
    are summed; blank target fields are completed from the source; and the
    source is archived with a reason that records the merge.
    """
    if customer_id == target_customer_id:
        raise HTTPException(status_code=400, detail="لا يمكن دمج العميل مع نفسه")

    source = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    target = db.query(Customer).filter(Customer.customer_id == target_customer_id).first()
    if not source or not target or source.is_deleted or target.is_deleted:
        raise HTTPException(status_code=404, detail="العميل المصدر أو المستهدف غير موجود")

    moved = {}
    for model, column in RELATED_COUNT_SOURCES:
        moved[model.__tablename__] = (
            db.query(model)
            .filter(column == source.customer_id)
            .update({column: target.customer_id}, synchronize_session=False)
        )

    target.visits_count = int(target.visits_count or 0) + int(source.visits_count or 0)
    target.lifetime_spend = (target.lifetime_spend or 0) + (source.lifetime_spend or 0)
    target.cancellation_count = int(target.cancellation_count or 0) + int(source.cancellation_count or 0)
    target.loyalty_points = (target.loyalty_points or 0) + (source.loyalty_points or 0)
    refresh_customer_tier(db, target)

    if not target.email:
        target.email = source.email
    if not target.second_phone:
        target.second_phone = source.second_phone
    if not target.notes:
        target.notes = source.notes

    source_acc = (
        db.query(MemberAccount).filter(MemberAccount.customer_id == source.customer_id).first()
    )
    target_acc = (
        db.query(MemberAccount).filter(MemberAccount.customer_id == target.customer_id).first()
    )
    if source_acc is not None:
        if target_acc is None:
            source_acc.customer_id = target.customer_id
        else:
            source_acc.is_active = False
            source_acc.token_version = int(source_acc.token_version or 0) + 1
            db.add(source_acc)

    source.is_deleted = True
    source.deleted_at = func.now()
    source.deleted_by_user_id = current_user.id
    source.archive_reason = f"مدمج مع العميل #{target.customer_id}"

    db.add(
        ActivityLog(
            user_id=current_user.id,
            action="merge",
            entity_type="customer",
            entity_id=target.customer_id,
            description=(
                f"دمج العميل #{source.customer_id} "
                f"({source.first_name} {source.last_name}) داخل "
                f"#{target.customer_id} ({target.first_name} {target.last_name})"
            ),
        )
    )

    db.commit()
    audit_log(
        db, request, current_user,
        action="merge_customer",
        entity_type="customer",
        entity_id=target.customer_id,
        description={"source_id": source.customer_id, "moved": moved},
    )
    db.refresh(target)
    return target


@router.get("/search", response_model=list[CustomerRead])
def search_customers_by_phone(
    phone: str = Query(..., min_length=3, max_length=30),
    limit: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    # Exact identity match first (phone_norm folds +20/0020 to a leading 0,
    # so `0155…`, `+20155…` and spaced input all resolve to the same row),
    # then a bounded substring fallback for partial typing in the booking
    # form's suggestion box. The old unbounded `contains(raw)` did neither:
    # it missed +20-stored numbers and returned the whole table slice.
    folded = normalize_phone(phone)
    customers = (
        db.query(Customer)
        .filter(
            Customer.is_deleted == False,
            or_(
                Customer.phone_norm == folded,
                Customer.phone == folded,
                Customer.second_phone == folded,
            ),
        )
        .limit(limit)
        .all()
    )
    if not customers and folded:
        customers = (
            db.query(Customer)
            .filter(Customer.is_deleted == False)
            .filter(
                or_(
                    Customer.phone.contains(folded),
                    Customer.second_phone.contains(folded),
                    Customer.phone_norm.contains(folded),
                )
            )
            .limit(limit)
            .all()
        )
    if sweep_expired_points(db, customers):
        db.commit()
    return customers


@router.get("/archive", response_model=list[CustomerArchiveRead])
def list_archived_customers(
    limit: int = 100,
    offset: int = 0,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    """List all soft-deleted (archived) customers. Owner and Manager can view."""
    return (
        db.query(Customer)
        .options(joinedload(Customer.deleted_by))
        .filter(Customer.is_deleted == True)
        .order_by(Customer.deleted_at.desc().nullslast())
        .offset(offset)
        .limit(limit)
        .all()
    )


@router.get("/{customer_id}", response_model=CustomerRead)
def get_customer(
    customer_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    customer = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")
    if sweep_expired_points(db, [customer]):
        db.commit()
    return customer


@router.post("", response_model=CustomerRead, status_code=status.HTTP_201_CREATED)
def create_customer(
    payload: CustomerCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    # Check for existing customer by phone (including deleted ones).
    # Compare normalized forms too: 0155..., +20155... and 0020155... are
    # the same number (the partial unique index on phone_norm is the
    # database backstop when this check races).
    phone_norm = normalize_phone(payload.phone)
    existing_customer = (
        db.query(Customer)
        .filter(
            (Customer.phone == payload.phone)
            | (Customer.phone_norm == phone_norm)
            if phone_norm
            else (Customer.phone == payload.phone)
        )
        .first()
    )
    
    if existing_customer:
        if not existing_customer.is_deleted:
            raise HTTPException(status_code=400, detail="رقم الهاتف مسجل بالفعل لعميل نشط")
        
        # Reactivate deleted customer
        existing_customer.is_deleted = False
        existing_customer.deleted_at = None
        existing_customer.first_name = payload.first_name
        existing_customer.last_name = payload.last_name
        existing_customer.second_phone = payload.second_phone
        existing_customer.email = payload.email
        existing_customer.notes = payload.notes
        
        # Log reactivation
        log = ActivityLog(
            user_id=current_user.id,
            action="reactivate",
            entity_type="customer",
            entity_id=existing_customer.customer_id,
            description=f"إعادة تنشيط العميل: {existing_customer.first_name} {existing_customer.last_name} (رقم: {existing_customer.phone})"
        )
        db.add(log)

        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(status_code=409, detail="رقم الهاتف مسجل بالفعل لعميل نشط آخر")
        db.refresh(existing_customer)
        return existing_customer

    customer = Customer(
        first_name=payload.first_name,
        last_name=payload.last_name,
        phone=payload.phone,
        second_phone=payload.second_phone,
        email=payload.email,
        notes=payload.notes,
    )
    db.add(customer)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="رقم الهاتف مسجل بالفعل لعميل نشط آخر")
    db.refresh(customer)
    return customer


@router.put("/{customer_id}", response_model=CustomerRead)
def update_customer(
    customer_id: int,
    payload: CustomerUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    customer = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")

    phone_norm = normalize_phone(payload.phone)
    duplicate = (
        db.query(Customer)
        .filter(
            (Customer.phone == payload.phone)
            | (Customer.phone_norm == phone_norm)
            if phone_norm
            else (Customer.phone == payload.phone),
            Customer.customer_id != customer_id,
            Customer.is_deleted == False,
        )
        .first()
    )
    if duplicate:
        raise HTTPException(
            status_code=400,
            detail=f"رقم الهاتف مسجل بالفعل للعميل {duplicate.first_name} {duplicate.last_name}",
        )

    customer.first_name = payload.first_name
    customer.last_name = payload.last_name
    customer.phone = payload.phone
    customer.second_phone = payload.second_phone
    customer.email = payload.email
    customer.notes = payload.notes

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="رقم الهاتف مسجل بالفعل لعميل نشط آخر")
    db.refresh(customer)
    return customer


@router.delete("/{customer_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_customer(
    customer_id: int,
    archive_reason: str = Body(..., embed=True),
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    customer = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")

    if customer.is_deleted:
        raise HTTPException(status_code=400, detail="العميل محذوف بالفعل")

    customer.is_deleted = True
    customer.deleted_at = func.now()
    customer.deleted_by_user_id = current_user.id
    customer.archive_reason = archive_reason

    # Archiving must also close the public-booking login. Rotating token_version
    # invalidates every member session that is already in the wild, so an
    # archived customer cannot keep using an access token they saved earlier.
    account = db.query(MemberAccount).filter(
        MemberAccount.customer_id == customer_id
    ).first()
    if account is not None:
        account.is_active = False
        account.token_version = int(account.token_version or 0) + 1
        db.add(account)

    # Log soft delete
    log = ActivityLog(
        user_id=current_user.id,
        action="soft_delete",
        entity_type="customer",
        entity_id=customer.customer_id,
        description=f"حذف ناعم للعميل: {customer.first_name} {customer.last_name} (رقم: {customer.phone}) - السبب: {archive_reason}"
    )
    db.add(log)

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

    db.commit()
    # Phase 2: the ActivityLog above has no IP/UA, so a leak can't be traced.
    # audit_log appends the forensic context as a separate, IP-stamped record.
    audit_log(
        db, request, current_user,
        action="soft_delete_customer",
        entity_type="customer",
        entity_id=customer_id,
        description={"archive_reason": archive_reason},
    )
    return None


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
    
    customer.is_deleted = False
    customer.deleted_at = None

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
    
    db.commit()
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


class BulkArchivePayload(BaseModel):
    # Spec body is {"ids": [...]}; `customer_ids` is accepted as an alias so
    # callers following the bulk-restore / bulk-permanent spelling also work.
    ids: Optional[list[int]] = None
    customer_ids: Optional[list[int]] = None


@router.post("/bulk-archive")
def bulk_archive_customers(
    payload: BulkArchivePayload,
    request: Request = None,
    db: Session = Depends(get_db),
    # require_shift_operator is exactly cashier/manager/admin/owner —
    # accountant and barber are deliberately excluded (unlike
    # require_cashier_manager_owner, which also admits accountant).
    current_user: User = Depends(require_shift_operator),
):
    """Bulk soft-archive customers, mirroring the single DELETE exactly:
    is_deleted/deleted_at/deleted_by/archive_reason="bulk archive", member
    accounts deactivated with a token_version bump, one commit for the
    batch, then one bulk audit row (the bulk-permanent pattern). Missing
    or already-deleted ids are reported as skipped, not errors."""
    requested_ids = payload.ids if payload.ids is not None else payload.customer_ids
    if not requested_ids:
        raise HTTPException(status_code=400, detail="قائمة العملاء فارغة")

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
        customer.archive_reason = "bulk archive"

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
                description=f"حذف ناعم للعميل: {customer.first_name} {customer.last_name} (رقم: {customer.phone}) - السبب: bulk archive",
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

    db.commit()
    audit_log(
        db, request, current_user,
        action="bulk_archive_customers",
        entity_type="customer",
        description={
            "archived_ids": archived_ids,
            "skipped_ids": skipped_ids,
            "archive_reason": "bulk archive",
        },
    )
    return {
        "archived_ids": archived_ids,
        "archived_count": len(archived_ids),
        "skipped_ids": skipped_ids,
    }


@router.post("/archive/bulk-restore", response_model=list[CustomerRead])
def bulk_restore_customers(
    customer_ids: list[int] = Body(..., embed=True),
    db: Session = Depends(get_db),
    # Undo path for bulk-archive: cashier/manager/admin/owner, not
    # owner-only (single restore stays owner-only).
    current_user: User = Depends(require_shift_operator),
):
    """Bulk restore multiple archived customers. Cashier/manager/admin/owner."""
    if not customer_ids:
        raise HTTPException(status_code=400, detail="قائمة العملاء فارغة")

    customers = db.query(Customer).filter(
        Customer.customer_id.in_(customer_ids),
        Customer.is_deleted == True
    ).all()

    if not customers:
        raise HTTPException(status_code=404, detail="لا يوجد عملاء في الأرشيف بالمعرفات المحددة")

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
            description=f"استعادة جماعية - العميل: {customer.first_name} {customer.last_name} (رقم: {customer.phone})"
        )
        db.add(log)
        restored.append(customer)

    db.commit()
    for c in restored:
        db.refresh(c)
    return restored


# Every table that keeps a customer alive. A customer with a row in any of them
# cannot be hard-deleted, so the bulk delete has to count all eight. The merge
# endpoint repoints the same set — loyalty ledger and cash transactions were
# missing until the frontdesk wave, leaving a merged customer's points history
# and cash movements attached to the archived source row.
RELATED_COUNT_SOURCES = (
    (Appointment, Appointment.customer_id),
    (Invoice, Invoice.customer_id),
    (ServiceSession, ServiceSession.customer_id),
    (CustomerCancellationLog, CustomerCancellationLog.customer_id),
    (WaitlistEntry, WaitlistEntry.customer_id),
    (WalkInQueue, WalkInQueue.customer_id),
    (LoyaltyLedgerEntry, LoyaltyLedgerEntry.customer_id),
    (CashTransaction, CashTransaction.customer_id),
)


def counts_by_customer(db, model, column, customer_ids: list[int]) -> dict[int, int]:
    """One grouped query for a whole set of customers.

    The alternative is a `count()` per customer per table, which is six times
    the number of customers. Deleting fifty customers meant three hundred round
    trips before the delete began — and the answer was the same shape of
    question every time.
    """
    if not customer_ids:
        return {}
    rows = (
        db.query(column, func.count(model.id))
        .filter(column.in_(customer_ids))
        .group_by(column)
        .all()
    )
    return {key: count for key, count in rows}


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
            description=f"حذف نهائي جماعي - العميل: {customer.first_name} {customer.last_name} (رقم: {customer.phone})"
        )
        db.add(log)
        db.delete(customer)

    # Snapshot of what was actually destroyed — `safe_to_delete` rows are
    # expunged after commit, so the names must be captured first.
    destroyed = [
        {"id": c.customer_id, "name": f"{c.first_name} {c.last_name}".strip(), "phone": c.phone}
        for c in safe_to_delete
    ]
    try:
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

    audit_log(
        db, request, current_user,
        action="bulk_permanent_delete_customers",
        entity_type="customer",
        description={
            "deleted_count": len(destroyed),
            "blocked_count": len(blocked),
            "destroyed": destroyed,
        },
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
