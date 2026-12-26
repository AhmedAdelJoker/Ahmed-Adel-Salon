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
    business_day_window,
)

router = APIRouter(prefix="/products", tags=["Products Inventory"])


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
        # The UI's "remove" filter means every stock issue, including the
        # legacy session deductions stored as auto_from_session.
        if type == "remove":
            filters.append(InventoryLog.type.in_(REMOVAL_TYPES))
        else:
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
    start_window = parse_day_window(from_date) if from_date else None
    end_window = parse_day_window(to_date) if to_date else None
    if from_date and start_window is None:
        raise HTTPException(status_code=400, detail="invalid from_date, expected YYYY-MM-DD")
    if to_date and end_window is None:
        raise HTTPException(status_code=400, detail="invalid to_date, expected YYYY-MM-DD")
    if start_window is not None or end_window is not None:
        filters.append(
            business_day_window(
                from_day=datetime.strptime(from_date, "%Y-%m-%d").date() if from_date else None,
                to_day=datetime.strptime(to_date, "%Y-%m-%d").date() if to_date else None,
                fallback_from=start_window[0] if start_window else None,
                fallback_to=end_window[1] if end_window else None,
            )
        )

    base = db.query(InventoryLog)
    if filters:
        base = base.filter(*filters)

    # One aggregate pass over the filtered set. `adjusts` is explicit rather
    # than derived on the client (total - adds - removes), which previously
    # misclassified session deductions as adjustments.
    summary_row = (
        db.query(
            func.count(InventoryLog.id).label("total"),
            func.sum(case((InventoryLog.type == "add", 1), else_=0)).label("adds"),
            func.sum(case((InventoryLog.type.in_(REMOVAL_TYPES), 1), else_=0)).label("removes"),
            func.sum(case((InventoryLog.type == "adjust", 1), else_=0)).label("adjusts"),
            func.coalesce(func.sum(InventoryLog.change_amount), 0).label("net"),
        )
        .filter(*filters)
        .one()
    )
    total = int(summary_row.total or 0)
    adds = int(summary_row.adds or 0)
    removes = int(summary_row.removes or 0)
    adjusts = int(summary_row.adjusts or 0)
    net = summary_row.net or 0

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
                source_type=getattr(log, "source_type", None),
                source_id=getattr(log, "source_id", None),
                business_date=getattr(log, "business_date", None),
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
            adjusts=adjusts,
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
        end_day = salon_now().date()
        _, window_end = salon_day_bounds_utc(salon_now().date())
        start_dt, _ = salon_day_bounds_utc(start_day)

    # Bucket by salon day from a UTC-bounded scan; func.date() on a UTC column
    # would shift the last/first hours of the shop's day into the wrong bucket.
    raw_rows = (
        db.query(
            InventoryLog.created_at,
            InventoryLog.business_date,
            InventoryLog.type,
            InventoryLog.change_amount,
        )
        .filter(
            business_day_window(
                from_day=start_day,
                to_day=end_day,
                fallback_from=start_dt,
                fallback_to=window_end,
            )
        )
        .all()
    )
    by_day: dict[str, dict[str, object]] = {}
    for created_at, business_date, log_type, change in raw_rows:
        if business_date is not None:
            key = business_date.isoformat()
        elif created_at is not None:
            key = utc_to_salon_naive(created_at).date().isoformat()
        else:
            continue
        bucket = by_day.setdefault(key, {"adds": 0, "removes": 0, "adjusts": 0, "net": Decimal("0")})
        kind = {
            "add": "adds",
            "remove": "removes",
            "auto_from_session": "removes",
            "adjust": "adjusts",
        }.get(str(log_type or ""))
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
    if page is not None:
        eff_limit = page_size if page_size is not None else limit
        eff_offset = (page - 1) * eff_limit
    elif page_size is not None:
        eff_limit = page_size

    total = query.count()
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)
    return query.offset(eff_offset).limit(eff_limit).all()


