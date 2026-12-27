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
from app.core.upload_security import delete_replaced_upload, validate_image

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


@router.get("", response_model=list[ProductRead])
def list_products(
    response: Response = None,
    q: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    is_archived: Optional[bool] = Query(None),
    low_stock: Optional[bool] = Query(None, description="Only products at or below min_quantity_alert"),
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    skip: int = Query(0, ge=0, description="Alias for offset"),
    page: Optional[int] = Query(None, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=1000),
    sort: Optional[str] = Query(None, description="Sort field. '-' prefix for DESC"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    query = db.query(Product)
    
    if q:
        search = f"%{q}%"
        query = query.filter(
            or_(
                Product.name.ilike(search),
                Product.sku.ilike(search),
                # The category is searchable here for the same reason it is in
                # `/products/summary`: the KPI row counts the category, so a
                # search that finds it in one place must find it in the other.
                # Without this, searching a category name showed "1 result" in
                # the KPI and an empty list underneath it.
                Product.category.ilike(search),
                Product.company_name.ilike(search)
            )
        )
    
    if category:
        query = query.filter(Product.category == category)
        
    if is_archived is not None:
        query = query.filter(Product.is_archived == is_archived)

    if low_stock:
        # The archived rows are not on the shelf, so a low-stock filter is
        # about what is there now. The KPI counts the same set (see
        # `/products/summary`), so the banner and the list agree.
        query = query.filter(
            Product.is_archived.is_(False),
            Product.quantity <= Product.min_quantity_alert,
        )

    # Phase 2: optional explicit sort.
    #
    # Only real table columns are sortable. `getattr(Product, field)` also
    # resolves relationships and ORM internals (`metadata`, `inventory_logs`),
    # which have no `.asc()` -- a stray `?sort=metadata` used to be a 500.
    if sort:
        sort_field = sort.lstrip("-")
        column = Product.__table__.columns.get(sort_field)
        if column is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"حقل الترتيب غير معروف: {sort_field}",
            )
        query = query.order_by(column.desc() if sort.startswith("-") else column.asc())
    else:
        query = query.order_by(Product.id.desc())

    # Normalize the pagination aliases into one offset/limit pair. `page`
    # works on its own (falling back to `limit` for the size), and a bare
    # `page_size` means page 1 of that size — callers should not need to
    # know that both keys used to be required together.
    eff_offset = offset
    eff_limit = limit
    if page is not None:
        eff_limit = page_size if page_size is not None else limit
        eff_offset = (page - 1) * eff_limit
    elif page_size is not None:
        eff_limit = page_size
        eff_offset = skip if skip > 0 else offset
    elif skip > 0:
        eff_offset = skip

    # Phase 2: count + headers
    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)
    return query.offset(eff_offset).limit(eff_limit).all()




@router.get("/{product_id}", response_model=ProductRead)
def get_product(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    product = db.query(Product).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    return product


@router.post("", response_model=ProductRead, status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    # INV-03 (confirmed policy): the gate above is the front-desk-wide
    # `require_cashier_manager_owner` WITHOUT `_require_management`, on purpose.
    # Creating a product is catalog registration, not a stock or money movement:
    # the row is written at quantity 0 below — the exact zero-stock state
    # `update_product` lets the front desk edit (`if _has_stock(product):
    # _require_management(...)`) — so creation and zero-stock editing share one
    # permission, per the MANAGEMENT_ROLES policy in `_inventory_common`
    # (front-desk roles may register and receive stock, but cannot edit stocked
    # products, adjust balances or spend the cashbox). Stock-moving operations,
    # stocked-row edits, archiving and price updates stay management-only.
    # Do not tighten this gate without revisiting that precedent: the front-desk
    # 201 is pinned by tests/test_inventory_permissions.py and
    # tests/test_products.py.
    # Owner rule `enableProductCostTracking`: when cost tracking is on, a
    # product without a purchase price would silently inflate inventory value
    # and any margin report, so require it at creation time.
    if bool(get_financial_policy(db).get("enableProductCostTracking", True)) and (
        payload.cost_price is None or payload.cost_price <= 0
    ):
        raise HTTPException(status_code=422, detail="سعر التكلفة مطلوب لتتبع تكلفة المنتج")

    # Create Product with 0 quantity
    product = Product(**payload.model_dump())
    product.quantity = 0
    product.is_active = not bool(getattr(product, "is_archived", False))
    db.add(product)
    _commit_or_sku_conflict(db)
    db.refresh(product)
    return product



@router.put("/{product_id}", response_model=ProductRead)
def update_product(
    product_id: int,
    payload: ProductUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    # Locked: the read-check-write on quantity below is exactly the lost-update
    # race `lock_one` exists to serialise (no-op on SQLite's single writer).
    product = lock_one(db, Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    ensure_entity_version(product, payload.version, kind="product")

    # A product that has stock is live inventory: only management may edit it.
    # Quantity itself is never changed here (it moves through stock logs).
    if _has_stock(product):
        _require_management(current_user)

    # Update fields except quantity (which is managed via logs).
    #
    # `exclude_unset` matters for the two flags: `ProductUpdate` defaults
    # `is_active=True` and `is_archived=False`, so a plain `model_dump()`
    # filled them in even when the client had not mentioned them -- which
    # quietly un-archived a product the moment someone edited its name.
    data = payload.model_dump(exclude_unset=True)
    if "quantity" in data:
        del data["quantity"]

    # Archiving is a management decision everywhere else (the dedicated
    # toggle endpoint checks it); the generic edit must not be the bypass.
    if (
        "is_archived" in data
        and bool(data["is_archived"]) != bool(product.is_archived)
    ):
        _require_management(current_user)

    previous_image_url = product.image_url
    for field, value in data.items():
        setattr(product, field, value)
    if "is_archived" in data:
        product.is_active = not bool(product.is_archived)
    product.version = (getattr(product, "version", None) or 1) + 1

    db.add(product)
    _commit_or_sku_conflict(db)
    db.refresh(product)

    # The upload endpoint only stores the file; this transition is where the
    # old image becomes unreferenced. Delete it unless another product
    # still points at the same file.
    if previous_image_url and previous_image_url != product.image_url:
        still_referenced = (
            db.query(Product)
            .filter(
                Product.image_url == previous_image_url,
                Product.id != product.id,
            )
            .first()
            is not None
        )
        if not still_referenced:
            delete_replaced_upload(previous_image_url, product.image_url or "")

    return product




@router.post(
    "/upload-image",
    dependencies=[Depends(rate_limit("products_upload_image", max_requests=20, window_seconds=60))],
)
async def upload_product_image(
    file: UploadFile = File(...),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Upload a product image and return the URL."""
    # Phase 3: validate MIME/size/filename before processing
    content = await validate_image(file, max_size=5 * 1024 * 1024)
    upload_dir = get_upload_path("products")
    filename = process_image_content(content, file.filename, upload_dir)
    return {"url": f"/uploads/products/{filename}"}


@router.patch("/{product_id}/update-image", response_model=ProductRead)
def update_product_image(
    product_id: int,
    image_url: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Update product image URL. Management only."""
    product = db.query(Product).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    # Only self-served uploads are accepted — an arbitrary URL here would
    # inject an external resource into every product card.
    if image_url and not image_url.startswith("/uploads/products/"):
        raise HTTPException(status_code=422, detail="رابط الصورة يجب أن يكون من رفع الملفات الداخلية")
    _require_management(current_user)
    previous_image_url = product.image_url
    product.image_url = image_url
    product.version = (getattr(product, "version", None) or 1) + 1
    db.commit()
    db.refresh(product)

    if previous_image_url and previous_image_url != product.image_url:
        still_referenced = (
            db.query(Product)
            .filter(
                Product.image_url == previous_image_url,
                Product.id != product.id,
            )
            .first()
            is not None
        )
        if not still_referenced:
            delete_replaced_upload(previous_image_url, product.image_url or "")

    return product
