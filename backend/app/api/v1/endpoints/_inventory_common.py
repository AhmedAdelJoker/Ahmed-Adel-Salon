"""Shared helpers/constants for the split products endpoint modules."""

from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import and_, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.inventory_log import InventoryLog
from app.models.product import Product
from app.models.user import User


# Roles allowed to make stock-sensitive / money-moving inventory operations.
# Front-desk roles (cashier, accountant) can receive stock and record expenses,
# but cannot edit stocked products, adjust balances or spend the cashbox on
# supplies. Management (owner, admin, manager) can.
MANAGEMENT_ROLES = {"owner", "admin", "manager"}

# Both the manual issue type and the legacy session-deduction type are stock
# removals. Reports must count them together or session consumption silently
# disappears from the removal totals and reappears as an "adjustment".
REMOVAL_TYPES = ("remove", "auto_from_session")


def business_day_window(from_day=None, to_day=None, fallback_from=None, fallback_to=None):
    """SQL condition for a salon-day range over inventory movements.

    Rows written by the movement services carry ``business_date`` and are
    matched on it directly. Legacy/direct rows without one fall back to the
    equivalent UTC ``created_at`` window, so old data never disappears from
    a filtered report because a column was added later.
    """
    day_parts = []
    fallback_parts = [InventoryLog.business_date.is_(None)]
    if from_day is not None:
        day_parts.append(InventoryLog.business_date >= from_day)
    if to_day is not None:
        day_parts.append(InventoryLog.business_date <= to_day)
    if fallback_from is not None:
        fallback_parts.append(InventoryLog.created_at >= fallback_from)
    if fallback_to is not None:
        fallback_parts.append(InventoryLog.created_at <= fallback_to)
    return or_(
        and_(*day_parts) if day_parts else InventoryLog.business_date.is_not(None),
        and_(*fallback_parts),
    )


def _require_management(current_user: User) -> None:
    if (current_user.role or "").lower() not in MANAGEMENT_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="هذه العملية للمالك والمدير والأدمن فقط",
        )


def _has_stock(product: Product) -> bool:
    return float(product.quantity or 0) > 0


def ensure_entity_version(entity, expected_version: int | None, *, kind: str) -> None:
    """Optimistic-locking gate (same contract as appointments).

    The expected version is required: every in-repo client sends the
    version it read, and a missing one is a client bug (422) rather than a
    licence to overwrite blindly. A stale one is a 409. Callers should hold
    the row lock (``lock_one``) before invoking this.
    """
    if expected_version is None:
        raise HTTPException(
            status_code=422,
            detail="رقم النسخة (version) مطلوب لهذه العملية — حدّث الصفحة ثم أعد المحاولة",
        )
    current = int(getattr(entity, "version", None) or 1)
    if current != int(expected_version):
        noun = {
            "offer": "العرض",
            "service": "الخدمة",
            "category": "التصنيف",
        }.get(kind, "الصنف")
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"تم تعديل هذا {noun} من مكان آخر — حدّث الصفحة ثم أعد المحاولة",
        )


def _sync_shelf_state(product: Product) -> None:
    """Keep the archive flag equal to what is actually on the shelf.

    Every stock-moving path (supply, issue, physical-count adjustment) has to
    agree: a line with stock is on the shelf (active, not archived), and a line
    at zero is not. Before this, adjusting a count never touched the flags, so
    an emptied product stayed "active" at zero and a refilled archived one
    stayed hidden from the active tab.
    """
    if _has_stock(product):
        product.is_archived = False
        product.is_active = True
    else:
        product.is_archived = True
        product.is_active = False


def _commit_or_sku_conflict(db: Session) -> None:
    """Commit, translating the unique-SKU violation into a 409.

    The unique index is the only real guard against two concurrent creates
    picking the same SKU; without this the loser got a raw 500.
    """
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if "sku" in str(getattr(exc, "orig", exc)).lower():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="رمز الصنف (SKU) مستخدم بالفعل",
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="تعذر حفظ المنتج: بيانات مكررة أو غير صالحة",
        )


def _unit_cost_of(
    quantity,
    cost_price,
    sell_price,
    weight,
) -> tuple[Decimal, Decimal]:
    """The money one row of stock is worth: (cost, value).

    `cost_price` and `sell_price` are per *pack*; `weight` is how many base
    units a pack holds. The quantity on the row is in base units. So the row is
    worth `quantity * (price / weight)` -- and a product with no pack size
    keeps its own price, because there one unit is one pack.

    Returned as a pair so the caller does not divide twice, and computed in
    Python because SQLite divides two integers into an integer: `25 / 250` is
    `0` there, not `0.1`, which silently zeroed the pack-priced rows.
    """
    quantity_d = Decimal(str(quantity or 0))
    cost_d = Decimal(str(cost_price or 0))
    price_d = Decimal(str(sell_price or 0))
    weight_d = Decimal(str(weight or 0))

    if weight_d > 0:
        return quantity_d * (cost_d / weight_d), quantity_d * (price_d / weight_d)
    return quantity_d * cost_d, quantity_d * price_d

