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

router = APIRouter(prefix="/products", tags=["Products Inventory"])

# Roles allowed to make stock-sensitive / money-moving inventory operations.
# Front-desk roles (cashier, accountant) can receive stock and record expenses,
# but cannot edit stocked products, adjust balances or spend the cashbox on
# supplies. Management (owner, admin, manager) can.
MANAGEMENT_ROLES = {"owner", "admin", "manager"}


def _require_management(current_user: User) -> None:
    if (current_user.role or "").lower() not in MANAGEMENT_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="هذه العملية للمالك والمدير والأدمن فقط",
        )


def _has_stock(product: Product) -> bool:
    return float(product.quantity or 0) > 0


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

    # Phase 2: normalize page/page_size → offset/limit
    eff_offset = offset
    eff_limit = limit
    if page is not None and page_size is not None:
        eff_offset = (page - 1) * page_size
        eff_limit = page_size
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


@router.get("/summary", response_model=ProductSummary)
def get_products_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
    q: Optional[str] = Query(None),
):
    q_norm = (q or "").strip()
    base = db.query(Product)
    if q_norm:
        search = f"%{q_norm}%"
        base = base.filter(
            or_(
                Product.name.ilike(search),
                Product.sku.ilike(search),
                Product.category.ilike(search),
                Product.company_name.ilike(search),
            )
        )

    total = base.with_entities(func.count(Product.id)).scalar() or 0
    archived = (
        base.with_entities(func.count(Product.id))
        .filter(Product.is_archived.is_(True))
        .scalar()
        or 0
    )
    active = int(total) - int(archived)
    low_stock = (
        base.with_entities(func.count(Product.id))
        .filter(
            Product.is_archived.is_(False),
            Product.quantity <= Product.min_quantity_alert,
        )
        .scalar()
        or 0
    )
    # The money in the shelf is base units times the *unit* price, not times
    # the pack price: `quantity` is grams/millilitres/pieces, while
    # `cost_price` and `sell_price` are per pack. Multiplying grams by the
    # price of a pack overstated the stock by the pack size -- 250x for a 250g
    # pack, 1000x for a litre.
    #
    # Summed in Python rather than SQL, for two reasons. SQLite divides two
    # integers into an integer (`25 / 250` is 0, not 0.1), so the division
    # has to happen somewhere that knows about decimals; and the money is
    # `Decimal` everywhere else, so it stays `Decimal` here too.
    money_rows = (
        base.with_entities(
            Product.quantity,
            Product.cost_price,
            Product.sell_price,
            Product.weight,
        )
        .filter(Product.is_archived.is_(False))
        .all()
    )
    total_cost = Decimal("0")
    total_value = Decimal("0")
    for quantity, cost_price, sell_price, weight in money_rows:
        total_cost += _unit_cost_of(quantity, cost_price, sell_price, weight)[0]
        total_value += _unit_cost_of(quantity, cost_price, sell_price, weight)[1]
    categories = (
        base.with_entities(func.count(func.distinct(Product.category)))
        .filter(Product.category.isnot(None), Product.category != "")
        .scalar()
        or 0
    )
    return ProductSummary(
        total=int(total),
        active=int(active),
        archived=int(archived),
        low_stock=int(low_stock),
        total_cost=total_cost,
        total_value=total_value,
        categories=int(categories),
    )


@router.get("/insights")
def get_products_insights(
    days: int = Query(60, ge=1, le=365),
    limit: int = Query(4, ge=1, le=12),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """
    The numbers behind the inventory dashboard.

    `/products/summary` answers "how much is on the shelf"; this answers "where
    is the money and what is moving":

    - `top_by_value`: the lines that hold the most selling value.
    - `most_consumed`: what went out in the last `days` (removals only).
    - `stagnant`: what has not moved in `days` -- including products that were
      created and never received a single movement.
    - `categories`: the composition of the shelf, for the distribution bar.
    - `low_stock`: what is at or below its alert threshold, with a suggested
      reorder quantity (enough to reach twice the threshold).
    - `totals`: units and packs on the shelf, for the page header.

    Archived rows are excluded everywhere: the panel is about the shelf as it
    is now.
    """
    # The logs' `created_at` is stored naive UTC, so the window must be opened
    # in UTC too. `salon_now() - days` is salon wall time: comparing it against
    # the UTC column shifted both windows by the offset, dropping the most
    # recent removals from `most_consumed` and branding just-moved stock as
    # stagnant. Open the window at the salon day's UTC bound instead — the
    # same conversion the archive endpoint below already uses.
    since = salon_day_bounds_utc(salon_now().date() - timedelta(days=days))[0]

    rows = (
        db.query(
            Product.id,
            Product.name,
            Product.category,
            Product.unit,
            Product.quantity,
            Product.cost_price,
            Product.sell_price,
            Product.weight,
            Product.min_quantity_alert,
        )
        .filter(Product.is_archived.is_(False))
        .all()
    )

    enriched = []
    for (
        product_id,
        name,
        category,
        unit,
        quantity,
        cost_price,
        sell_price,
        weight,
        min_quantity_alert,
    ) in rows:
        cost_part, value_part = _unit_cost_of(quantity, cost_price, sell_price, weight)
        quantity_d = Decimal(str(quantity or 0))
        weight_d = Decimal(str(weight or 0))
        enriched.append(
            {
                "id": product_id,
                "name": name,
                "category": (category or "").strip() or None,
                "unit": unit,
                "quantity": float(quantity_d),
                "min_quantity_alert": float(Decimal(str(min_quantity_alert or 0))),
                "cost": float(cost_part),
                "value": float(value_part),
                "weight": float(weight_d) if weight_d > 0 else 0.0,
            }
        )

    total_units = sum(item["quantity"] for item in enriched)
    total_packs = sum(
        item["quantity"] / item["weight"]
        for item in enriched
        if item["weight"] > 0
    )
    # Lines stocked by the base unit with no pack size (e.g. grams with no
    # pack capacity) get valued at face price -- technically consistent, but
    # the screen must not let a missing `weight` masquerade as a real pack.
    missing_pack_size = sum(
        1
        for item in enriched
        if (item["unit"] or "").lower() not in {"piece", "قطعة", "pieces", "pcs"}
        and item["weight"] == 0
    )
    for item in enriched:
        item.pop("weight", None)

    top_by_value = sorted(enriched, key=lambda item: item["value"], reverse=True)[:limit]

    consumption = (
        db.query(
            InventoryLog.product_id,
            func.sum(-InventoryLog.change_amount).label("used"),
        )
        .filter(
            InventoryLog.type == "remove",
            InventoryLog.created_at >= since,
        )
        .group_by(InventoryLog.product_id)
        .order_by(desc("used"))
        .limit(limit)
        .all()
    )
    by_id = {item["id"]: item for item in enriched}
    most_consumed = []
    for product_id, used in consumption:
        entry = by_id.get(product_id)
        if entry is None:
            continue
        most_consumed.append(
            {
                "id": entry["id"],
                "name": entry["name"],
                "unit": entry["unit"],
                "consumed": float(used or 0),
            }
        )

    last_move_rows = (
        db.query(
            InventoryLog.product_id,
            func.max(InventoryLog.created_at).label("last_movement_at"),
        )
        .group_by(InventoryLog.product_id)
        .all()
    )
    last_move = {int(product_id): last for product_id, last in last_move_rows}
    stagnant = []
    for item in enriched:
        if item["quantity"] <= 0:
            continue
        last = last_move.get(item["id"])
        if last is not None and last >= since:
            continue
        stagnant.append(
            {
                "id": item["id"],
                "name": item["name"],
                "unit": item["unit"],
                "quantity": item["quantity"],
                "value": item["value"],
                "last_movement_at": last.isoformat() if last is not None else None,
            }
        )
    # Most expensive dead weight first -- the ones worth acting on.
    stagnant.sort(key=lambda item: item["value"], reverse=True)
    stagnant = stagnant[:limit]

    categories: dict[str, dict[str, float]] = {}
    for item in enriched:
        key = item["category"] or "—"
        bucket = categories.setdefault(key, {"count": 0, "value": 0.0, "cost": 0.0})
        bucket["count"] += 1
        bucket["value"] += item["value"]
        bucket["cost"] += item["cost"]
    category_list = [
        {"category": key, "count": int(bucket["count"]), "value": bucket["value"], "cost": bucket["cost"]}
        for key, bucket in categories.items()
    ]
    category_list.sort(key=lambda item: item["value"], reverse=True)

    low_stock = [
        {
            "id": item["id"],
            "name": item["name"],
            "unit": item["unit"],
            "quantity": item["quantity"],
            "min_quantity_alert": item["min_quantity_alert"],
            # Enough to reach twice the threshold.
            "suggested": float(max(0.0, 2 * item["min_quantity_alert"] - item["quantity"])),
        }
        for item in enriched
        if item["min_quantity_alert"] > 0 and item["quantity"] <= item["min_quantity_alert"]
    ]
    low_stock.sort(key=lambda item: item["suggested"], reverse=True)

    return {
        "days": days,
        "totals": {
            "units": total_units,
            "packs": total_packs,
            "lines": len(enriched),
            "missing_pack_size": int(missing_pack_size),
        },
        "top_by_value": top_by_value,
        "most_consumed": most_consumed,
        "stagnant": stagnant,
        "categories": category_list[:8],
        "low_stock": low_stock[:12],
    }


@router.get("/facets")
def product_facets(
    q: Optional[str] = Query(None),
    is_archived: Optional[bool] = Query(None),
    low_stock: Optional[bool] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Category counts over the same filtered set the list endpoint serves.

    Exists so the inventory screen can count its category chips on the
    server instead of downloading the whole filtered catalogue to count
    categories in the browser. Filters mirror `list_products` exactly
    (search fields, archived scope, low-stock rule).
    """
    query = db.query(Product.category, func.count(Product.id)).filter(
        Product.category.isnot(None), Product.category != ""
    )
    if q:
        search = f"%{q}%"
        query = query.filter(
            or_(
                Product.name.ilike(search),
                Product.sku.ilike(search),
                Product.category.ilike(search),
                Product.company_name.ilike(search),
            )
        )
    if is_archived is not None:
        query = query.filter(Product.is_archived == is_archived)
    if low_stock:
        query = query.filter(
            Product.is_archived.is_(False),
            Product.quantity <= Product.min_quantity_alert,
        )

    rows = (
        query.group_by(Product.category)
        .order_by(func.count(Product.id).desc(), Product.category.asc())
        .all()
    )
    return {
        "categories": [
            {"category": category, "count": int(count)} for category, count in rows
        ],
        "total": sum(int(count) for _category, count in rows),
    }


@router.get("/consumption")
def product_consumption(
    days: int = Query(30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Units consumed per product over the window (removals only).

    The reorder sheet divides this by the window to get a daily rate and
    floors the suggestion at roughly two weeks of real consumption — a
    product that moves 2 units a day should not be reordered on its alert
    threshold alone. Window opens at the salon day's UTC bound (the column
    is naive UTC), like the insights endpoint.
    """
    start = salon_day_bounds_utc(salon_now().date() - timedelta(days=days))[0]
    rows = (
        db.query(
            InventoryLog.product_id,
            func.sum(-InventoryLog.change_amount).label("consumed"),
        )
        .filter(
            InventoryLog.type == "remove",
            InventoryLog.created_at >= start,
        )
        .group_by(InventoryLog.product_id)
        .all()
    )
    return {
        "days": days,
        "items": [
            {"product_id": int(product_id), "consumed": float(consumed or 0)}
            for product_id, consumed in rows
        ],
    }


@router.get("/logs/all", response_model=InventoryLogListResponse)
def list_all_inventory_logs(
    response: Response = None,
    type: Optional[str] = Query(None), # add, remove, adjust
    product_id: Optional[int] = Query(None),
    q: Optional[str] = Query(None, description="بحث في الملاحظة أو اسم الصنف"),
    from_date: Optional[str] = Query(None, description="تاريخ البداية YYYY-MM-DD"),
    to_date: Optional[str] = Query(None, description="تاريخ النهاية YYYY-MM-DD"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """
    سجل الحركات المخزنية مع الترقيم (pagination).
    يدعم الفلترة بالنوع/المنتج، البحث في الملاحظة واسم الصنف، ومدى التاريخ.
    يرجع ملخصاً محسوباً على كامل النطاق المفلتر (قبل الترقيم).
    """
    from datetime import datetime

    filters = []
    if type:
        filters.append(InventoryLog.type == type)
    if product_id:
        filters.append(InventoryLog.product_id == product_id)
    if q:
        search = f"%{q}%"
        or_filters = [
            InventoryLog.note.ilike(search),
            InventoryLog.product.has(Product.name.ilike(search)),
        ]
        # Allow searching by movement number (e.g. "123")
        try:
            or_filters.append(InventoryLog.id == int(str(q).strip()))
        except (ValueError, TypeError):
            pass
        filters.append(or_(*or_filters))
    if from_date:
        start_window = parse_day_window(from_date)
        if start_window is None:
            raise HTTPException(status_code=400, detail="invalid from_date, expected YYYY-MM-DD")
        filters.append(InventoryLog.created_at >= start_window[0])
    if to_date:
        end_window = parse_day_window(to_date)
        if end_window is None:
            raise HTTPException(status_code=400, detail="invalid to_date, expected YYYY-MM-DD")
        filters.append(InventoryLog.created_at <= end_window[1])

    base = db.query(InventoryLog)
    if filters:
        base = base.filter(*filters)

    total = base.count()
    adds = base.filter(InventoryLog.type == "add").count()
    removes = base.filter(InventoryLog.type == "remove").count()
    net = (
        db.query(func.coalesce(func.sum(InventoryLog.change_amount), 0))
        .filter(*filters)
        .scalar()
        if filters
        else db.query(func.coalesce(func.sum(InventoryLog.change_amount), 0)).scalar()
    ) or 0

    rows = (
        base.options(
            joinedload(InventoryLog.product),
            joinedload(InventoryLog.created_by_user),
        )
        .order_by(InventoryLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    # Stock before/after each movement, derived from the live quantity by
    # subtracting every later movement; see `stock_balances` in the inventory
    # service. Shared with the CSV/Excel export so the download matches the
    # screen column for column.
    balances = stock_balances(db, rows)

    items = []

    for log in rows:
        # Creator display name (no extra query — joined above)
        creator = getattr(log, "created_by_user", None)
        created_by_name = None
        if creator is not None:
            created_by_name = (
                getattr(creator, "full_name", None)
                or getattr(creator, "username", None)
                or None
            )
        if log.product_id is None:
            stock_before, stock_after = None, None
        else:
            stock_before, stock_after = balances.get(
                (int(log.product_id), int(log.id)),
                (Decimal("0"), Decimal("0")),
            )
        items.append(
            InventoryLogWithProductRead(
                id=log.id,
                product_id=log.product_id,
                change_amount=log.change_amount,
                type=log.type,
                note=log.note,
                created_by_user_id=log.created_by_user_id,
                created_at=log.created_at,
                product_name=log.product.name if log.product else None,
                product_category=log.product.category if log.product else None,
                product_unit=log.product.unit if log.product else None,
                created_by_name=created_by_name,
                stock_before=stock_before,
                stock_after=stock_after,
            )
        )

    # Phase 2: also expose X-Total-Count header for clients that prefer headers
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(page_size)
        response.headers["X-Page"] = str(page)

    return InventoryLogListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        summary=InventoryLogSummary(
            total=total,
            adds=adds,
            removes=removes,
            net=net,
        ),
    )


@router.get("/logs/activity")
def list_inventory_activity(
    days: int = Query(30, ge=1, le=365),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """
    Movement cadence, one bucket per calendar day.

    The archive is an audit trail: "how much moved" matters more than "when"
    when the owner is chasing a missing bottle, but the shape of the period is
    what tells them whether the shelf is starving or just unlucky. Returned as
    a fixed-length series so the chart needs no gaps handling.

    Window: `from_date`/`to_date` together select an explicit range
    (max 365 days, matching what the filters on the page can ask for);
    otherwise the last `days` ending today, as before.
    """
    from datetime import datetime

    if from_date or to_date:
        if not from_date or not to_date:
            raise HTTPException(status_code=400, detail="from_date و to_date مطلوبان معًا")
        start_window = parse_day_window(from_date)
        end_window = parse_day_window(to_date)
        if start_window is None or end_window is None:
            raise HTTPException(status_code=400, detail="invalid date, expected YYYY-MM-DD")
        start_dt = start_window[0]
        window_end = end_window[1]
        start_day = utc_to_salon_naive(start_window[0]).date()
        end_day = utc_to_salon_naive(end_window[1]).date()
        span = (end_day - start_day).days + 1
        if span < 1:
            raise HTTPException(status_code=400, detail="from_date لا يمكن أن يكون بعد to_date")
        if span > 365:
            raise HTTPException(status_code=400, detail="النطاق يتجاوز 365 يومًا")
        days = span
    else:
        start_day = salon_now().date() - timedelta(days=days - 1)
        _, window_end = salon_day_bounds_utc(salon_now().date())
        start_dt, _ = salon_day_bounds_utc(start_day)

    # Bucket by salon day from a UTC-bounded scan; func.date() on a UTC column
    # would shift the last/first hours of the shop's day into the wrong bucket.
    raw_rows = (
        db.query(
            InventoryLog.created_at,
            InventoryLog.type,
            InventoryLog.change_amount,
        )
        .filter(InventoryLog.created_at >= start_dt, InventoryLog.created_at <= window_end)
        .all()
    )
    by_day: dict[str, dict[str, object]] = {}
    for created_at, log_type, change in raw_rows:
        if created_at is None:
            continue
        key = utc_to_salon_naive(created_at).date().isoformat()
        bucket = by_day.setdefault(key, {"adds": 0, "removes": 0, "adjusts": 0, "net": Decimal("0")})
        kind = {"add": "adds", "remove": "removes", "adjust": "adjusts"}.get(str(log_type or ""))
        if kind:
            bucket[kind] = int(bucket[kind]) + 1
        bucket["net"] = Decimal(str(bucket["net"])) + Decimal(str(change or 0))

    series = []
    adds_total = removes_total = adjusts_total = 0
    net_total = Decimal("0")
    for index in range(days):
        day = (start_day + timedelta(days=index)).isoformat()
        row = by_day.get(day)
        adds = int(row["adds"] or 0) if row else 0
        removes = int(row["removes"] or 0) if row else 0
        adjusts = int(row["adjusts"] or 0) if row else 0
        net = Decimal(str(row["net"] or 0)) if row else Decimal("0")
        adds_total += adds
        removes_total += removes
        adjusts_total += adjusts
        net_total += net
        series.append(
            {
                "day": day,
                "adds": adds,
                "removes": removes,
                "adjusts": adjusts,
                "net": float(net),
            }
        )

    return {
        "days": days,
        "totals": {
            "adds": adds_total,
            "removes": removes_total,
            "adjusts": adjusts_total,
            "movements": adds_total + removes_total + adjusts_total,
            "net": float(net_total),
        },
        "series": series,
    }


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

    for field, value in data.items():
        setattr(product, field, value)
    if "is_archived" in data:
        product.is_active = not bool(product.is_archived)

    db.add(product)
    _commit_or_sku_conflict(db)
    db.refresh(product)
    return product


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
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    product = lock_one(db, Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")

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
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    product = lock_one(db, Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")

    _require_management(current_user)

    product.is_archived = not product.is_archived
    product.is_active = not product.is_archived
    db.commit()
    db.refresh(product)
    return product


class BulkArchivePayload(BaseModel):
    ids: list[int] = Field(..., min_length=1, max_length=500)
    archived: bool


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
    for product in products:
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


@router.get("/{product_id}/logs", response_model=list[InventoryLogRead])
def get_product_logs(
    product_id: int,
    response: Response = None,
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    page: Optional[int] = Query(None, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    # Phase 2: was returning ALL logs unbounded
    product = db.query(Product).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")

    query = (
        db.query(InventoryLog)
        .filter(InventoryLog.product_id == product_id)
        .order_by(InventoryLog.id.desc())
    )

    eff_offset = offset
    eff_limit = limit
    if page is not None and page_size is not None:
        eff_offset = (page - 1) * page_size
        eff_limit = page_size

    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)
    return query.offset(eff_offset).limit(eff_limit).all()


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
    product.image_url = image_url
    db.commit()
    db.refresh(product)
    return product
