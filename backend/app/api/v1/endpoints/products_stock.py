from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Response
from pydantic import BaseModel, Field
from sqlalchemy import case, desc, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.api.deps import require_cashier_manager_owner
from app.models.expense import Expense
from app.models.user import User
from app.models.product import Product
from app.models.inventory_log import InventoryLog
from app.core.rate_limit import rate_limit
from app.schemas.product import (
    ProductCreate,
    ProductRead,
    ProductSummary,
    ProductUpdate,
)
from app.schemas.inventory import (
    InventoryAddStockPayload,
    InventoryAdjustPayload,
    InventoryAdjustStockPayload,
    InventoryLogListResponse,
    InventoryLogRead,
    InventoryLogSummary,
    InventoryLogWithProductRead,
)
from app.services.inventory_service import add_stock, remove_stock, adjust_stock, stock_balances
from app.services.activity_log_service import log_activity
from app.services.financial_policy import get_financial_policy
from app.services.expense_governance import ensure_month_open
from app.utils.media import process_image_content, get_upload_path
from app.core.clock import parse_day_window, salon_day_bounds_utc, salon_now, utc_now_naive, utc_to_salon_naive
from app.core.locking import lock_one, lock_many
from app.core.upload_security import validate_image

from app.api.v1.endpoints._inventory_common import (
    REMOVAL_TYPES,
    _commit_or_sku_conflict,
    _has_stock,
    _require_management,
    _sync_shelf_state,
    _unit_cost_of,
    ensure_entity_version,
)

router = APIRouter(prefix="/products", tags=["Products Inventory"])


@router.post(
    "/{product_id}/add-stock",
    response_model=ProductRead,
    dependencies=[Depends(rate_limit("products_add_stock", max_requests=30, window_seconds=60))],
)
def add_product_stock(
    product_id: int,
    payload: InventoryAddStockPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    # Locked (see update_product): concurrent receipts/issues on the same
    # product must serialise on the row, not overwrite each other's quantity.
    product = lock_one(db, Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    ensure_entity_version(product, payload.version, kind="product")

    # If purchase price is provided and different from current cost_price, update it
    price_changed = False
    if payload.purchase_price is not None and Decimal(str(payload.purchase_price)) != Decimal(str(product.cost_price or 0)):
        product.cost_price = Decimal(str(payload.purchase_price))
        price_changed = True

    # Amount in packs is multiplied by weight to get total quantity in units (g/ml)
    # If weight is not set, we assume 1 unit = 1 pack (e.g. piece)
    multiplier = Decimal(str(product.weight or 1))
    if payload.create_expense:
        # Cashiers must not book spend into suppliers/cashbox; that is a
        # management decision. They can still receive stock into the shelf.
        _require_management(current_user)
        ensure_month_open(db, salon_now().date(), "إضافة مصروفات إليه")

    total_units = Decimal(str(payload.amount)) * multiplier

    add_stock(
        db,
        product=product,
        amount=total_units,
        note=payload.note or f"توريد {payload.amount} عبوة",
        created_by_user_id=current_user.id,
    )
    
    # The shelf and its flags move together.
    _sync_shelf_state(product)

    pending_expense = None
    if payload.create_expense:
        total_cost = Decimal(str(payload.purchase_price or product.cost_price or 0)) * Decimal(str(payload.amount))
        expense_note = payload.note or f"توريد مخزون للمنتج {product.name} ({payload.amount} عبوة)"
        if price_changed:
            expense_note += f" - [تغير في سعر الشراء إلى {product.cost_price}]"
        if payload.invoice_image_url:
            expense_note = f"{expense_note}\nمرفق: {payload.invoice_image_url}"
        pending_expense = Expense(
            amount=float(total_cost),
            category="مشتريات مخزون",
            description=expense_note,
            recipient_name=product.company_name or product.name,
            payment_method="cash",
            expense_date=utc_now_naive(),
            business_date=salon_now().date(),
            status="approved",
            created_by_user_id=current_user.id,
        )
        db.add(pending_expense)
        db.flush()

    # إذا كان مشتريات، سجل حركة خزنة (كاش افتراضياً) — ديناميكي
    if pending_expense is not None and pending_expense.amount and float(pending_expense.amount) > 0:
        from app.crud.core_business import create_cash_transaction
        try:
            create_cash_transaction(
                db,
                direction="out",
                amount=float(pending_expense.amount),
                transaction_type="expense_payment",
                payment_method="cash",
                notes=f"مشتريات مخزون: {product.name} ({payload.amount} عبوة)",
                user_id=current_user.id,
                reference_type="expense",
                reference_id=pending_expense.id,
                reference_no=f"EXP-{pending_expense.id}",
                commit=False,
            )
        except ValueError as e:
            # الرصيد لا يستوعب الصرف — لا تكتمل عملية المخزون بدون
            # حركتها في الخزينة: نفشل العملية كلها مع رسالة واضحة.
            db.rollback()
            raise HTTPException(status_code=400, detail=str(e))

    db.commit()
    db.refresh(product)

    log_activity(
        db,
        user_id=current_user.id,
        action="ADD_STOCK",
        entity_type="Product",
        entity_id=str(product.id),
        description=f"توريد {payload.amount} {product.unit} للصنف {product.name}",
    )

    # Return enriched response if price changed to notify frontend
    return product


@router.patch(
    "/{product_id}/update-prices",
    dependencies=[Depends(rate_limit("products_update_prices", max_requests=30, window_seconds=60))],
)
def update_product_prices(
    product_id: int,
    sell_price: Optional[Decimal] = Query(None),
    cost_price: Optional[Decimal] = Query(None),
    version: Optional[int] = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    product = lock_one(db, Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    ensure_entity_version(product, version, kind="product")

    # Editing the price of a stocked product is a management decision.
    if _has_stock(product):
        _require_management(current_user)

    if sell_price is not None:
        if sell_price < 0:
            raise HTTPException(status_code=400, detail="سعر البيع لا يمكن أن يكون سالباً")
        product.sell_price = sell_price
    if cost_price is not None:
        if cost_price < 0:
            raise HTTPException(status_code=400, detail="سعر التكلفة لا يمكن أن يكون سالباً")
        product.cost_price = cost_price

    if sell_price is not None or cost_price is not None:
        product.version = (getattr(product, "version", None) or 1) + 1
    db.commit()
    log_activity(
        db,
        user_id=current_user.id,
        action="UPDATE_PRICES",
        entity_type="Product",
        entity_id=str(product_id),
        description=f"تعديل أسعار {product.name}: بيع={product.sell_price} تكلفة={product.cost_price}",
    )
    return {"status": "success", "sell_price": product.sell_price, "cost_price": product.cost_price}


@router.post("/{product_id}/remove-stock", response_model=ProductRead)
def remove_product_stock(
    product_id: int,
    payload: InventoryAdjustPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    product = lock_one(db, Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    ensure_entity_version(product, payload.version, kind="product")

    _require_management(current_user)

    remove_stock(
        db,
        product=product,
        amount=payload.amount,
        note=payload.note,
        created_by_user_id=current_user.id,
    )
    
    # The shelf and its flags move together (a line at zero is archived).
    _sync_shelf_state(product)

    db.commit()
    db.refresh(product)
    return product


@router.post("/{product_id}/toggle-archive", response_model=ProductRead)
def toggle_product_archive(
    product_id: int,
    version: Optional[int] = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    product = lock_one(db, Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    ensure_entity_version(product, version, kind="product")

    _require_management(current_user)

    product.is_archived = not product.is_archived
    product.is_active = not product.is_archived
    product.version = (getattr(product, "version", None) or 1) + 1
    db.commit()
    db.refresh(product)
    return product


class BulkArchivePayload(BaseModel):
    ids: list[int] = Field(..., min_length=1, max_length=500)
    archived: bool
    # Optional per-id optimistic-lock expectations; when sent, every id
    # must be present and current or the whole batch is rejected.
    versions: Optional[dict[int, int]] = None


@router.post(
    "/bulk-toggle-archive",
    dependencies=[Depends(rate_limit("products_bulk_archive", max_requests=30, window_seconds=60))],
)
def bulk_toggle_product_archive(
    payload: BulkArchivePayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Archive or restore many products in one transaction.

    The inventory screen used to loop the single-product endpoint once per
    selected row: slow, and a failure halfway left a silent mix of done and
    not-done behind a summary toast. One request, one transaction — the
    batch lands whole or not at all.
    """
    _require_management(current_user)
    ids = list(dict.fromkeys(payload.ids))
    products = lock_many(db, Product, ids)
    by_id = {product.id for product in products}
    missing = [product_id for product_id in ids if product_id not in by_id]
    if missing:
        raise HTTPException(status_code=404, detail=f"منتجات غير موجودة: {missing}")
    if payload.versions is None:
        raise HTTPException(
            status_code=422,
            detail="خريطة النسخ (versions) مطلوبة لهذه العملية — حدّث الصفحة ثم أعد المحاولة",
        )
    if payload.versions is not None:
        for product in products:
            expected = payload.versions.get(product.id)
            if expected is None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="تم تعديل هذا الصنف من مكان آخر — حدّث الصفحة ثم أعد المحاولة",
                )
            ensure_entity_version(product, expected, kind="product")
    for product in products:
        if bool(product.is_archived) != payload.archived:
            product.version = (getattr(product, "version", None) or 1) + 1
        product.is_archived = payload.archived
        product.is_active = not payload.archived
    db.commit()
    return {"updated": len(products), "archived": payload.archived, "ids": ids}


@router.post("/{product_id}/adjust-stock", response_model=ProductRead)
def adjust_product_stock(
    product_id: int,
    payload: InventoryAdjustStockPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    product = lock_one(db, Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    ensure_entity_version(product, payload.version, kind="product")

    _require_management(current_user)

    adjust_stock(
        db,
        product=product,
        new_quantity=payload.amount,
        note=payload.note,
        created_by_user_id=current_user.id,
    )
    # A counted shelf of zero is off the shelf (and a restocked archived line
    # is back on it) -- the same rule supply and issue follow.
    _sync_shelf_state(product)

    db.commit()
    db.refresh(product)
    return product


