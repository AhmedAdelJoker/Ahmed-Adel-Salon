"""Customer merge endpoint; repoints history and applies explicit per-field choices."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.sql import func

from app.api.deps import require_owner
from app.core.audit import audit_log
from app.db.session import get_db
from app.models.activity_log import ActivityLog
from app.models.customer import Customer, normalize_phone
from app.models.member_account import MemberAccount
from app.models.user import User
from app.schemas.customer import CustomerRead
from app.services.customer_archive_service import RELATED_COUNT_SOURCES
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

    # Stable lock order (lower id first) so two concurrent merges touching
    # the same pair cannot deadlock on PostgreSQL.
    first_id, second_id = sorted({customer_id, target_customer_id})
    # Sort in Python as well: SQLite takes no row locks, so lock_many does
    # not ORDER BY there; the lock order must still be deterministic.
    locked_rows = sorted(
        lock_many(db, Customer, [first_id, second_id], id_column=Customer.customer_id),
        key=lambda c: c.customer_id,
    )
    locked = {c.customer_id: c for c in locked_rows}
    source = locked.get(customer_id)
    target = locked.get(target_customer_id)
    if not source or not target or source.is_deleted or target.is_deleted:
        raise HTTPException(status_code=404, detail="العميل المصدر أو المستهدف غير موجود")

    def pick(field: str) -> bool:
        return choices.get(field) == "source"

    # Check the chosen phone before touching related rows. The source itself
    # will be inactive and excluded; another active customer is a real conflict.
    if pick("phone"):
        chosen_phone = source.phone or ""
        chosen_phone_norm = normalize_phone(chosen_phone)
        if chosen_phone_norm:
            conflict = (
                db.query(Customer)
                .filter(
                    Customer.is_deleted == False,
                    Customer.customer_id != source.customer_id,
                    Customer.customer_id != target.customer_id,
                    or_(
                        Customer.phone == chosen_phone,
                        Customer.phone_norm == chosen_phone_norm,
                    ),
                )
                .first()
            )
            if conflict:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "رقم الهاتف المختار مسجل بالفعل للعميل "
                        f"{conflict.first_name} {conflict.last_name}"
                    ),
                )

    source_name = f"{source.first_name} {source.last_name}".strip()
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

    # Disable the source before any query autoflushes a target phone change;
    # otherwise two active rows can briefly violate uq_customers_phone_norm_active.
    source.is_deleted = True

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
    source.deleted_by_user_id = current_user.id
    source.archive_reason = f"مدمج مع العميل #{target.customer_id}"

    target_name = f"{target.first_name} {target.last_name}".strip()
    db.add(
        ActivityLog(
            user_id=current_user.id,
            action="merge",
            entity_type="customer",
            entity_id=target.customer_id,
            description=(
                f"دمج العميل #{source.customer_id} ({source_name}) داخل "
                f"#{target.customer_id} ({target_name})"
            ),
        )
    )

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="تعذر الدمج بسبب تعارض في البيانات؛ راجع الهاتف والقيم المطابقة.",
        ) from exc
    audit_log(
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
    db.refresh(target)
    return target
