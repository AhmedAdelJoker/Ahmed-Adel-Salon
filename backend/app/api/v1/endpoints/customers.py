from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status, Body
from sqlalchemy import or_
from sqlalchemy.sql import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from typing import Optional


from app.db.session import get_db
from app.api.deps import ensure_page_access, require_archive_manager, require_owner, require_roles
from app.core.rate_limit import (
    CUSTOMERS_READ_LIMIT,
    CUSTOMERS_WRITE_LIMIT,
)
from app.models.user import User
from app.models.customer import Customer, normalize_phone
from app.models.member_account import MemberAccount
from app.models.activity_log import ActivityLog
from app.schemas.customer import (
    CustomerCreate,
    CustomerRead,
    CustomerSearchRead,
    CustomerUpdate,
)
from app.services.customer_archive_service import (
    RELATED_COUNT_SOURCES,
    counts_by_customer,
    customer_full_name,
    find_active_phone_conflict,
)
from app.services.loyalty_service import sweep_expired_points
from app.core.pagination import PageParams, paginate
from app.core.audit import audit_log_atomic

router = APIRouter(prefix="/customers", tags=["Customers"])


# Visit-count segments (`GET /customers?segment=` and `/customers/stats`):
# how often a customer comes back. They are NOT the loyalty tier
# (`current_tier`, an owner-defined ladder in the loyalty settings) even
# though both are ultimately derived from visits. `vip` is the legacy enum
# value kept for URLs and saved views; its one documented meaning is
# "frequent customer" (11+ visits). The UI labels it "عميل دائم" / "Frequent".
FREQUENT_MIN_VISITS = 11
REGULAR_MIN_VISITS = 2


# Same audience as the /customers page (route-registry ROLES.FRONT_DESK_ACC).
# A barber does not browse the customer directory -- their clients reach them
# through their own appointments -- and the accountant keeps read/audit access.
require_customers_access = require_roles(
    "cashier", "manager", "admin", "owner", "accountant"
)


def require_customers_page(
    current_user: User = Depends(require_customers_access),
) -> User:
    """Role gate + per-user page revocation, mirroring the web app's guard.

    Without the revocation check a user whose /customers page was switched off
    could still read or edit every customer through the API.
    """
    ensure_page_access(current_user, "/customers")
    return current_user


def _escape_like(value: str) -> str:
    """Escape LIKE wildcards so `%` and `_` in a search term match literally."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("", response_model=list[CustomerRead], dependencies=[Depends(CUSTOMERS_READ_LIMIT)])
def list_customers(
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_customers_page),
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
        # Escape user wildcards: "100%" must find "100%" and not every row
        # starting with 100. A leading wildcard cannot use a B-tree index;
        # PostgreSQL is served by the pg_trgm GIN indexes from migration
        # custtrgm20261, SQLite keeps its full-scan fallback.
        like = f"%{_escape_like(q.strip())}%"
        query = query.filter(
            or_(
                Customer.first_name.ilike(like, escape="\\"),
                Customer.last_name.ilike(like, escape="\\"),
                Customer.phone.ilike(like, escape="\\"),
                Customer.second_phone.ilike(like, escape="\\"),
                Customer.second_phone_norm.ilike(like, escape="\\"),
                Customer.email.ilike(like, escape="\\"),
            )
        )
    # `vip` = frequent visitor (legacy enum), never the loyalty tier.
    seg = (segment or "all").lower()
    if seg == "vip":
        query = query.filter(Customer.visits_count >= FREQUENT_MIN_VISITS)
    elif seg == "regular":
        query = query.filter(
            Customer.visits_count.between(
                REGULAR_MIN_VISITS, FREQUENT_MIN_VISITS - 1
            )
        )
    elif seg == "new":
        query = query.filter(Customer.visits_count < REGULAR_MIN_VISITS)

    # One sort map for both pagination paths. The legacy `limit/offset` path
    # used to ignore `sort` entirely, so the customers table only reordered
    # the ten rows it already had.
    sort_columns = {
        "id": Customer.customer_id,
        "name": Customer.first_name,
        "created_at": Customer.created_at,
        "visits_count": Customer.visits_count,
        "visits": Customer.visits_count,
        "spend": Customer.lifetime_spend,
        "lifetime_spend": Customer.lifetime_spend,
    }
    sort_field = (sort or "").strip()
    sort_column = sort_columns.get(sort_field.lstrip("-")) if sort_field else None
    sort_desc = sort_field.startswith("-")

    # Phase 2: use PageParams for consistent envelope, but preserve legacy
    # `limit`/`offset`/`skip` behavior for callers that still use them.
    if page > 1 or size != 25:
        # Modern path — use paginate() helper
        params = PageParams(page=page, size=size, sort=sort)
        result = paginate(
            query, params,
            sort_columns=sort_columns,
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
    if sort_column is not None:
        ordered = query.order_by(
            sort_column.desc() if sort_desc else sort_column.asc(),
            Customer.customer_id.desc(),
        )
    else:
        ordered = query.order_by(Customer.customer_id.desc())
    customers = ordered.offset(eff_offset).limit(eff_limit).all()
    if sweep_expired_points(db, customers):
        db.commit()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
    return customers


# ---------------------------------------------------------------------------
# Duplicate detection
# ---------------------------------------------------------------------------
# A duplicate is not only "same raw phone string": the data routinely holds
# the same person as "+2015...", "015...", a number missing its leading zero,
# or the same full name entered twice with different numbers. Grouping on the
# raw phone column found almost none of those (and the phone_norm unique index
# means active rows with an identical normalized phone cannot coexist anyway).





















@router.get("/search", response_model=list[CustomerRead], dependencies=[Depends(CUSTOMERS_READ_LIMIT)])
def search_customers_by_phone(
    phone: str = Query(..., min_length=3, max_length=30),
    limit: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_customers_page),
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
                Customer.second_phone_norm == folded,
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
                    Customer.second_phone_norm.contains(folded),
                )
            )
            .limit(limit)
            .all()
        )
    if sweep_expired_points(db, customers):
        db.commit()
    return customers




@router.get("/{customer_id}", response_model=CustomerRead, dependencies=[Depends(CUSTOMERS_READ_LIMIT)])
def get_customer(
    customer_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_customers_page),
):
    # Archived rows belong to the owner-only archive surface
    # (GET /customers/archive); the public detail route must not serve them as
    # if they were active (CUST-14).
    customer = (
        db.query(Customer)
        .filter(
            Customer.customer_id == customer_id,
            Customer.is_deleted == False,
        )
        .first()
    )
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")
    if sweep_expired_points(db, [customer]):
        db.commit()
    return customer


@router.post("", response_model=CustomerRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(CUSTOMERS_WRITE_LIMIT)])
def create_customer(
    payload: CustomerCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_customers_page),
):
    # Check for existing customer by phone (including deleted ones).
    # Compare normalized forms too: 0155..., +20155... and 0020155... are
    # the same number (the partial unique index on phone_norm is the
    # database backstop when this check races).
    phone_norm = normalize_phone(payload.phone)

    # An active owner of this number wins deterministically, even if an
    # archived row with the same normalized phone also exists. Without this,
    # the unordered `.first()` below could pick the archived row and turn a
    # clear duplicate into an IntegrityError on reactivation.
    active_conflict = find_active_phone_conflict(
        db, phone=payload.phone, normalized_phone=phone_norm
    )
    if active_conflict is not None:
        raise HTTPException(
            status_code=400,
            detail=(
                "رقم الهاتف مسجل بالفعل للعميل النشط "
                f"{customer_full_name(active_conflict) or 'غير معروف'} "
                f"#{active_conflict.customer_id}"
            ),
        )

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
        
        # Race safeguard: another active row may have claimed the number
        # between the check above and this reactivation.
        conflict = find_active_phone_conflict(
            db,
            phone=payload.phone,
            normalized_phone=phone_norm,
            exclude_ids={existing_customer.customer_id},
        )
        if conflict is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "لا يمكن إعادة تنشيط العميل — رقم الهاتف "
                    f"({payload.phone}) مسجل بالفعل للعميل النشط "
                    f"{customer_full_name(conflict) or 'غير معروف'} "
                    f"#{conflict.customer_id}."
                ),
            )

        # Reactivate deleted customer. Archive metadata is cleared too:
        # otherwise a live customer keeps a stale reason/“deleted by”.
        existing_customer.is_deleted = False
        existing_customer.deleted_at = None
        existing_customer.deleted_by_user_id = None
        existing_customer.archive_reason = None
        existing_customer.first_name = payload.first_name
        existing_customer.last_name = payload.last_name
        existing_customer.second_phone = payload.second_phone
        existing_customer.email = payload.email
        existing_customer.notes = payload.notes
        
        # Log reactivation. No PII (name/phone) in the trail: entity_id already
        # identifies the customer and activity_logs outlive the row they
        # describe, so copying the identity here would defeat data minimisation.
        log = ActivityLog(
            user_id=current_user.id,
            action="reactivate",
            entity_type="customer",
            entity_id=existing_customer.customer_id,
            description=f"إعادة تنشيط العميل (عميل #{existing_customer.customer_id})"
        )
        db.add(log)
        try:
            # Same transaction as the PII write: if the audit row cannot be
            # written the reactivation must roll back (CUST-15).
            audit_log_atomic(
                db, None, current_user,
                action="reactivate_customer",
                entity_type="customer",
                entity_id=existing_customer.customer_id,
                description={"changed_fields": ["first_name", "last_name", "second_phone", "email", "notes"]},
            )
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
        # Flush first so the audit row can carry the new id, then commit both
        # in one transaction (CUST-15).
        db.flush()
        audit_log_atomic(
            db, None, current_user,
            action="create_customer",
            entity_type="customer",
            entity_id=customer.customer_id,
            description={"fields": ["first_name", "last_name", "phone", "second_phone", "email", "notes"]},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="رقم الهاتف مسجل بالفعل لعميل نشط آخر")
    db.refresh(customer)
    return customer


@router.put("/{customer_id}", response_model=CustomerRead, dependencies=[Depends(CUSTOMERS_WRITE_LIMIT)])
def update_customer(
    customer_id: int,
    payload: CustomerUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_customers_page),
):
    customer = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")
    # Archived rows are read-only through the public detail route; edits go
    # through restore first (CUST-14).
    if customer.is_deleted:
        raise HTTPException(
            status_code=409,
            detail="لا يمكن تعديل عميل مؤرشف — استعده من الأرشيف أولًا",
        )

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

    # Field names only: the trail must record that PII changed without
    # copying the old or new values into a log that outlives the row.
    changed_fields = [
        field
        for field in ("first_name", "last_name", "phone", "second_phone", "email", "notes")
        if getattr(customer, field) != getattr(payload, field)
    ]

    customer.first_name = payload.first_name
    customer.last_name = payload.last_name
    customer.phone = payload.phone
    customer.second_phone = payload.second_phone
    customer.email = payload.email
    customer.notes = payload.notes

    try:
        if changed_fields:
            audit_log_atomic(
                db, None, current_user,
                action="update_customer",
                entity_type="customer",
                entity_id=customer.customer_id,
                description={"changed_fields": changed_fields},
            )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="رقم الهاتف مسجل بالفعل لعميل نشط آخر")
    db.refresh(customer)
    return customer


@router.delete("/{customer_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(CUSTOMERS_WRITE_LIMIT)])
def delete_customer(
    customer_id: int,
    archive_reason: str = Body(..., embed=True),
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_archive_manager),
):
    ensure_page_access(current_user, "/customers")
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

    # Log soft delete. No PII (name/phone): the customer row still exists in
    # the archive and entity_id references it; the reason is kept for context.
    log = ActivityLog(
        user_id=current_user.id,
        action="soft_delete",
        entity_type="customer",
        entity_id=customer.customer_id,
        description=f"حذف ناعم للعميل (عميل #{customer.customer_id}) - السبب: {archive_reason}"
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

    # One transaction: the forensic audit row (IP/UA context) commits with the
    # archive itself, so a failed audit cannot leave an untraced deletion
    # (CUST-15).
    audit_log_atomic(
        db, request, current_user,
        action="soft_delete_customer",
        entity_type="customer",
        entity_id=customer_id,
        description={"archive_reason": archive_reason},
    )
    db.commit()
    return None














# Backward-compatible re-exports; routers are included by api.py in an order
# that protects `/customers/{customer_id}` from shadowing named sub-routes.
from app.api.v1.endpoints.customers_duplicates import (  # noqa: E402
    DUPLICATE_SCAN_LIMIT,
    FUZZY_NAME_THRESHOLD,
    _PHONE_PLACEHOLDER,
    _customer_identity_rows,
    _fuzzy_blocks,
    duplicate_customer_groups,
    fuzzy_name_match,
    group_duplicate_customers,
    normalize_customer_name,
)
from app.api.v1.endpoints.customers_merge import (  # noqa: E402
    MERGE_FIELD_CHOICES,
    MERGE_PROFILE_FIELDS,
    merge_customer,
)
from app.api.v1.endpoints.customers_archive import (  # noqa: E402
    list_archived_customers,
    permanent_delete_customer,
    restore_customer,
)
from app.api.v1.endpoints.customers_bulk import (  # noqa: E402
    BulkArchivePayload,
    bulk_archive_customers,
    bulk_permanent_delete_customers,
    bulk_restore_customers,
)
# Stats route name retained as an import alias for older callers.
from app.api.v1.endpoints.customers_duplicates import customers_stats  # noqa: E402
