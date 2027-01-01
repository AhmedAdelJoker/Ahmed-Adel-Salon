"""Customer merge endpoints; repoint history and apply explicit per-field choices.

Two entry points share one implementation:

* ``POST /customers/{id}/merge`` merges one source into a target.
* ``POST /customers/merge-group`` merges a whole duplicate group in a single
  transaction, so a failure on the third source cannot leave the first two
  already committed (CUST-19).
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.sql import func

from app.api.deps import require_owner
from app.core.audit import audit_log_atomic
from app.db.session import get_db
from app.models.activity_log import ActivityLog
from app.models.customer import Customer, normalize_phone
from app.models.member_account import MemberAccount
from app.models.user import User
from app.schemas.customer import CustomerRead
from app.services.customer_archive_service import RELATED_COUNT_SOURCES, find_active_phone_conflict
from app.core.locking import lock_many
from app.services.loyalty_service import refresh_customer_tier

router = APIRouter(prefix="/customers", tags=["Customers"])


MERGE_PROFILE_FIELDS = (
    "first_name",
    "last_name",
    "phone",
    "second_phone",
    "email",
    "notes",
)


MERGE_FIELD_CHOICES = {"source", "target"}


def _validate_field_choices(choices: dict[str, str]) -> None:
    invalid_fields = sorted(set(choices) - set(MERGE_PROFILE_FIELDS))
    invalid_values = sorted(set(choices.values()) - MERGE_FIELD_CHOICES)
    if invalid_fields:
        raise HTTPException(
            status_code=422,
            detail=f"حقول دمج غير مدعومة: {', '.join(invalid_fields)}",
        )
    if invalid_values:
        raise HTTPException(
            status_code=422,
            detail="قيمة اختيار الحقل يجب أن تكون source أو target",
        )


def _lock_customers(db: Session, customer_ids) -> dict[int, Customer]:
    """Lock every row in one stable (id-ascending) order.

    Sorting in Python as well as in SQL keeps the order deterministic on
    SQLite, which takes no row locks and therefore gets no ORDER BY.
    """
    ordered_ids = sorted({int(customer_id) for customer_id in customer_ids})
    rows = sorted(
        lock_many(db, Customer, ordered_ids, id_column=Customer.customer_id),
        key=lambda c: c.customer_id,
    )
    return {c.customer_id: c for c in rows}


def _apply_merge(
    db: Session,
    source: Customer,
    target: Customer,
    choices: dict[str, str],
    moved: dict[str, int],
) -> None:
    """Merge ``source`` into ``target`` without committing.

    The caller owns the transaction (single merge or group merge) so the
    mutation, the audit rows and every source in a group commit together.
    """

    def pick(field: str) -> bool:
        return choices.get(field) == "source"

    # Check the chosen phone before touching related rows. The source itself
    # will be inactive and excluded; another active customer is a real conflict.
    # Reuses find_active_phone_conflict's variant set so legacy rows with a
    # raw +20 spelling and NULL phone_norm are caught by the precheck (the
    # commit-time index still backstops it, just with a plainer message).
    if pick("phone"):
        chosen_phone = source.phone or ""
        conflict = find_active_phone_conflict(
            db,
            phone=chosen_phone,
            normalized_phone=normalize_phone(chosen_phone),
            exclude_ids=(source.customer_id, target.customer_id),
        )
        if conflict:
            raise HTTPException(
                status_code=409,
                detail=(
                    "رقم الهاتف المختار مسجل بالفعل للعميل "
                    f"{conflict.first_name} {conflict.last_name}"
                ),
            )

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

    # Disable the source before any query autoflushes a target phone change;
    # otherwise two active rows can briefly violate uq_customers_phone_norm_active.
    # Flushing the deletion on its own makes the order explicit instead of
    # relying on the unit of work's primary-key ordering.
    source.is_deleted = True
    db.flush()

    # Profile field choices. Every supported key is checked independently;
    # loyalty/relationship aggregates above remain additive.
    if pick("first_name"):
        target.first_name = source.first_name
    if pick("last_name"):
        target.last_name = source.last_name
    if pick("phone"):
        target.phone = source.phone
    if pick("second_phone"):
        target.second_phone = source.second_phone
    elif choices.get("second_phone") == "target":
        pass
    elif "second_phone" in choices:
        pass
    elif not target.second_phone:
        target.second_phone = source.second_phone

    if pick("email"):
        target.email = source.email
    elif choices.get("email") == "target":
        pass
    elif "email" in choices:
        pass
    elif not target.email:
        target.email = source.email

    if pick("notes"):
        target.notes = source.notes
    elif choices.get("notes") == "target":
        pass
    elif "notes" in choices:
        pass
    elif not target.notes:
        target.notes = source.notes

    refresh_customer_tier(db, target)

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

    source.deleted_at = func.now()
    source.archive_reason = f"مدمج مع العميل #{target.customer_id}"


def _activity_log_for_merge(db: Session, user: User, source: Customer, target: Customer) -> None:
    db.add(
        ActivityLog(
            user_id=user.id,
            action="merge",
            entity_type="customer",
            entity_id=target.customer_id,
            # No PII: ids only. Names live on the customer rows, not in a log
            # that outlives them.
            description=(
                f"دمج العميل #{source.customer_id} داخل #{target.customer_id}"
            ),
        )
    )


@router.post("/{customer_id}/merge", response_model=CustomerRead)
def merge_customer(
    customer_id: int,
    target_customer_id: int = Body(..., embed=True),
    field_choices: Optional[dict[str, str]] = Body(None, embed=True),
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Merge `customer_id` (source) into `target_customer_id` (kept).

    Every related record is repointed; loyalty aggregates are summed; source
    is archived. With no `field_choices`, legacy behavior is preserved: target
    values win and blank email/second-phone/notes fields are completed from
    source. Callers may explicitly choose `"source"` or `"target"` per
    profile field; explicit `"target"` also suppresses blank-value filling.
    Supported fields: first_name, last_name, phone, second_phone, email,
    notes.
    """
    if customer_id == target_customer_id:
        raise HTTPException(status_code=400, detail="لا يمكن دمج العميل مع نفسه")

    choices = field_choices or {}
    _validate_field_choices(choices)

    locked = _lock_customers(db, [customer_id, target_customer_id])
    source = locked.get(customer_id)
    target = locked.get(target_customer_id)
    if not source or not target or source.is_deleted or target.is_deleted:
        raise HTTPException(status_code=404, detail="العميل المصدر أو المستهدف غير موجود")

    moved: dict[str, int] = {}
    try:
        _apply_merge(db, source, target, choices, moved)
        source.deleted_by_user_id = current_user.id
        _activity_log_for_merge(db, current_user, source, target)
        audit_log_atomic(
            db, request, current_user,
            action="merge_customer",
            entity_type="customer",
            entity_id=target.customer_id,
            description={
                "source_id": source.customer_id,
                "moved": moved,
                "field_choices": choices,
            },
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="تعذر الدمج بسبب تعارض في البيانات؛ راجع الهاتف والقيم المطابقة.",
        ) from exc
    db.refresh(target)
    return target


class GroupMergeEntry(BaseModel):
    source_customer_id: int
    field_choices: Optional[dict[str, str]] = None


class GroupMergePayload(BaseModel):
    target_customer_id: int
    # Bounded: a duplicate group is reviewed by a human and the dialog shows
    # at most tens of members; an unbounded list would be a lock-heavy request.
    merges: list[GroupMergeEntry] = Field(min_length=1, max_length=50)


@router.post("/merge-group", response_model=CustomerRead)
def merge_customer_group(
    payload: GroupMergePayload,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Merge every source of a duplicate group into the target atomically.

    The single-merge endpoint commits per source, so the dialog's loop could
    half-merge a group and still report failure (CUST-19). Here every source,
    every repointed row and every audit entry commit once or not at all.
    """
    source_ids = [entry.source_customer_id for entry in payload.merges]
    if len(set(source_ids)) != len(source_ids):
        raise HTTPException(status_code=400, detail="لا يمكن تكرار نفس العميل المصدر")
    if payload.target_customer_id in source_ids:
        raise HTTPException(status_code=400, detail="لا يمكن دمج العميل مع نفسه")
    for entry in payload.merges:
        _validate_field_choices(entry.field_choices or {})

    locked = _lock_customers(db, [payload.target_customer_id, *source_ids])
    target = locked.get(payload.target_customer_id)
    if target is None or target.is_deleted:
        raise HTTPException(status_code=404, detail="العميل المستهدف غير موجود")

    # Validate every source before mutating anything: a missing row halfway
    # through must not leave earlier merges pending in the session.
    sources = []
    for entry in payload.merges:
        source = locked.get(entry.source_customer_id)
        if source is None or source.is_deleted:
            raise HTTPException(
                status_code=404,
                detail=f"العميل المصدر #{entry.source_customer_id} غير موجود",
            )
        sources.append((source, entry.field_choices or {}))

    moved_by_source: dict[str, dict[str, int]] = {}
    try:
        for source, choices in sources:
            moved: dict[str, int] = {}
            _apply_merge(db, source, target, choices, moved)
            source.deleted_by_user_id = current_user.id
            _activity_log_for_merge(db, current_user, source, target)
            moved_by_source[str(source.customer_id)] = moved
    except HTTPException:
        # A phone conflict on a later source: discard the earlier merges so
        # the group really is all-or-nothing.
        db.rollback()
        raise
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="تعذر دمج المجموعة بسبب تعارض في البيانات؛ راجع الهاتف والقيم المطابقة.",
        ) from exc

    try:
        audit_log_atomic(
            db, request, current_user,
            action="merge_customer_group",
            entity_type="customer",
            entity_id=target.customer_id,
            description={
                "source_ids": source_ids,
                "moved": moved_by_source,
                "field_choices": {
                    str(entry.source_customer_id): entry.field_choices or {}
                    for entry in payload.merges
                },
            },
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="تعذر دمج المجموعة بسبب تعارض في البيانات؛ راجع الهاتف والقيم المطابقة.",
        ) from exc
    db.refresh(target)
    return target
