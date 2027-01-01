from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Response
from pydantic import BaseModel, Field
from sqlalchemy import Float, and_, case, desc, func, or_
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
    business_day_window,
)

router = APIRouter(prefix="/products", tags=["Products Inventory"])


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

    # One aggregate pass. The money in the shelf is base units times the
    # *unit* price, not times the pack price: `quantity` is
    # grams/millilitres/pieces, while `cost_price`/`sell_price` are per pack.
    # Casting to Float before dividing is what keeps SQLite's integer
    # division (`25 / 250 = 0`) out of the result; the response schema still
    # serializes the totals as Decimal.
    qty_f = func.cast(Product.quantity, Float)
    weight_f = func.cast(Product.weight, Float)
    cost_f = func.coalesce(func.cast(Product.cost_price, Float), 0.0)
    sell_f = func.coalesce(func.cast(Product.sell_price, Float), 0.0)
    cost_unit = case((Product.weight > 0, cost_f / weight_f), else_=cost_f)
    sell_unit = case((Product.weight > 0, sell_f / weight_f), else_=sell_f)
    on_shelf = Product.is_archived.is_(False)

    row = base.with_entities(
        func.count(Product.id).label("total"),
        func.sum(case((Product.is_archived.is_(True), 1), else_=0)).label("archived"),
        func.sum(
            case(
                (
                    and_(
                        on_shelf,
                        Product.quantity <= Product.min_quantity_alert,
                    ),
                    1,
                ),
                else_=0,
            )
        ).label("low_stock"),
        func.count(
            func.distinct(
                case(
                    (
                        and_(
                            Product.category.isnot(None),
                            Product.category != "",
                        ),
                        Product.category,
                    ),
                    else_=None,
                )
            )
        ).label("categories"),
        func.coalesce(
            func.sum(case((on_shelf, qty_f * cost_unit), else_=0.0)), 0.0
        ).label("total_cost"),
        func.coalesce(
            func.sum(case((on_shelf, qty_f * sell_unit), else_=0.0)), 0.0
        ).label("total_value"),
    ).one()

    total = int(row.total or 0)
    archived = int(row.archived or 0)
    return ProductSummary(
        total=total,
        active=total - archived,
        archived=archived,
        low_stock=int(row.low_stock or 0),
        total_cost=Decimal(str(row.total_cost or 0)),
        total_value=Decimal(str(row.total_value or 0)),
        categories=int(row.categories or 0),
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
    salon_from_day = salon_now().date() - timedelta(days=days)
    since = salon_day_bounds_utc(salon_from_day)[0]

    # Per-unit money expressions (see the summary endpoint for why the casts
    # matter on SQLite). Every panel below is its own bounded SQL query now;
    # nothing loads the whole catalogue into Python to sort/slice it here.
    qty_f = func.cast(Product.quantity, Float)
    weight_f = func.cast(Product.weight, Float)
    cost_f = func.coalesce(func.cast(Product.cost_price, Float), 0.0)
    sell_f = func.coalesce(func.cast(Product.sell_price, Float), 0.0)
    cost_expr = qty_f * case((Product.weight > 0, cost_f / weight_f), else_=cost_f)
    value_expr = qty_f * case((Product.weight > 0, sell_f / weight_f), else_=sell_f)
    on_shelf = Product.is_archived.is_(False)

    totals_row = (
        db.query(
            func.count(Product.id).label("lines"),
            func.coalesce(func.sum(qty_f), 0.0).label("units"),
            func.coalesce(
                func.sum(
                    case((Product.weight > 0, qty_f / weight_f), else_=0.0)
                ),
                0.0,
            ).label("packs"),
            # Base-unit lines with no pack size: the screen must not let a
            # missing `weight` masquerade as a real pack.
            func.sum(
                case(
                    (
                        and_(
                            func.lower(func.coalesce(Product.unit, "")).notin_(
                                ["piece", "قطعة", "pieces", "pcs"]
                            ),
                            or_(Product.weight.is_(None), Product.weight == 0),
                        ),
                        1,
                    ),
                    else_=0,
                )
            ).label("missing_pack_size"),
        )
        .filter(on_shelf)
        .one()
    )
    total_units = float(totals_row.units or 0)
    total_packs = float(totals_row.packs or 0)
    missing_pack_size = int(totals_row.missing_pack_size or 0)
    total_lines = int(totals_row.lines or 0)

    top_rows = (
        db.query(
            Product.id,
            Product.name,
            func.trim(func.coalesce(Product.category, "")).label("category"),
            Product.unit,
            func.cast(Product.quantity, Float).label("quantity"),
            func.cast(Product.min_quantity_alert, Float).label("min_quantity_alert"),
            func.coalesce(cost_expr, 0.0).label("cost"),
            func.coalesce(value_expr, 0.0).label("value"),
        )
        .filter(on_shelf)
        .order_by(desc(value_expr))
        .limit(limit)
        .all()
    )
    top_by_value = [
        {
            "id": row.id,
            "name": row.name,
            "category": row.category or None,
            "unit": row.unit,
            "quantity": float(row.quantity or 0),
            "min_quantity_alert": float(row.min_quantity_alert or 0),
            "cost": float(row.cost or 0),
            "value": float(row.value or 0),
        }
        for row in top_rows
    ]

    consumption = (
        db.query(
            Product.id,
            Product.name,
            Product.unit,
            func.sum(-InventoryLog.change_amount).label("used"),
        )
        .join(InventoryLog, InventoryLog.product_id == Product.id)
        .filter(
            on_shelf,
            InventoryLog.type.in_(REMOVAL_TYPES),
            business_day_window(from_day=salon_from_day, fallback_from=since),
        )
        .group_by(Product.id, Product.name, Product.unit)
        .order_by(desc("used"))
        .limit(limit)
        .all()
    )
    most_consumed = [
        {
            "id": row.id,
            "name": row.name,
            "unit": row.unit,
            "consumed": float(row.used or 0),
        }
        for row in consumption
    ]

    last_move_subq = (
        db.query(
            InventoryLog.product_id.label("product_id"),
            func.max(InventoryLog.created_at).label("last_movement_at"),
        )
        .group_by(InventoryLog.product_id)
        .subquery()
    )
    stagnant_rows = (
        db.query(
            Product.id,
            Product.name,
            Product.unit,
            func.cast(Product.quantity, Float).label("quantity"),
            func.coalesce(value_expr, 0.0).label("value"),
            last_move_subq.c.last_movement_at.label("last_movement_at"),
        )
        .outerjoin(
            last_move_subq,
            last_move_subq.c.product_id == Product.id,
        )
        .filter(
            on_shelf,
            Product.quantity > 0,
            or_(
                last_move_subq.c.last_movement_at.is_(None),
                last_move_subq.c.last_movement_at < since,
            ),
        )
        .order_by(desc(value_expr))
        .limit(limit)
        .all()
    )
    stagnant = [
        {
            "id": row.id,
            "name": row.name,
            "unit": row.unit,
            "quantity": float(row.quantity or 0),
            "value": float(row.value or 0),
            "last_movement_at": row.last_movement_at.isoformat()
            if row.last_movement_at is not None
            else None,
        }
        for row in stagnant_rows
    ]

    category_rows = (
        db.query(
            func.trim(func.coalesce(Product.category, "")).label("category"),
            func.count(Product.id).label("count"),
            func.coalesce(func.sum(value_expr), 0.0).label("value"),
            func.coalesce(func.sum(cost_expr), 0.0).label("cost"),
        )
        .filter(on_shelf)
        .group_by(func.trim(func.coalesce(Product.category, "")))
        .order_by(desc("value"))
        .limit(8)
        .all()
    )
    category_list = [
        {
            "category": row.category or "—",
            "count": int(row.count or 0),
            "value": float(row.value or 0),
            "cost": float(row.cost or 0),
        }
        for row in category_rows
    ]

    suggested_expr = func.cast(
        2 * func.cast(Product.min_quantity_alert, Float) - qty_f, Float
    )
    low_stock_rows = (
        db.query(
            Product.id,
            Product.name,
            Product.unit,
            func.cast(Product.quantity, Float).label("quantity"),
            func.cast(Product.min_quantity_alert, Float).label("min_quantity_alert"),
            suggested_expr.label("suggested"),
        )
        .filter(
            on_shelf,
            Product.min_quantity_alert > 0,
            Product.quantity <= Product.min_quantity_alert,
        )
        .order_by(desc(suggested_expr))
        .limit(12)
        .all()
    )
    low_stock = [
        {
            "id": row.id,
            "name": row.name,
            "unit": row.unit,
            "quantity": float(row.quantity or 0),
            "min_quantity_alert": float(row.min_quantity_alert or 0),
            # Enough to reach twice the threshold.
            "suggested": float(max(0.0, row.suggested or 0)),
        }
        for row in low_stock_rows
    ]

    return {
        "days": days,
        "totals": {
            "units": total_units,
            "packs": total_packs,
            "lines": total_lines,
            "missing_pack_size": int(missing_pack_size),
        },
        "top_by_value": top_by_value,
        "most_consumed": most_consumed,
        "stagnant": stagnant,
        "categories": category_list,
        "low_stock": low_stock,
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

    `total` is the size of the WHOLE searched set (every product matching the
    scope, including rows with no category) — not the sum of the category chips.
    The screen's "All" chip must reflect that full set, or it disagrees with the
    results counter whenever some products are uncategorized (INV-05).
    """

    def _apply_scope(query):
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
        return query

    # Whole searched set (uncategorized rows included) for the "All" chip.
    total = _apply_scope(db.query(func.count(Product.id))).scalar() or 0

    # Named-category census only — a filter you cannot name is not a filter.
    category_query = _apply_scope(
        db.query(Product.category, func.count(Product.id)).filter(
            Product.category.isnot(None), Product.category != ""
        )
    )
    rows = (
        category_query.group_by(Product.category)
        .order_by(func.count(Product.id).desc(), Product.category.asc())
        .all()
    )
    return {
        "categories": [
            {"category": category, "count": int(count)} for category, count in rows
        ],
        "total": int(total),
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
    salon_from_day = salon_now().date() - timedelta(days=days)
    start = salon_day_bounds_utc(salon_from_day)[0]
    rows = (
        db.query(
            InventoryLog.product_id,
            func.sum(-InventoryLog.change_amount).label("consumed"),
        )
        .filter(
            InventoryLog.type.in_(REMOVAL_TYPES),
            business_day_window(from_day=salon_from_day, fallback_from=start),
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


