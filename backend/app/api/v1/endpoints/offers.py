from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import Integer, func, or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_any_staff, require_manage_catalog
from app.db.session import get_db
from app.models.offer import Offer
from app.models.offer_service import OfferService
from app.models.offer_product import OfferProduct
from app.models.service import Service
from app.models.product import Product
from app.models.user import User
from app.schemas.offer import (
    OfferCreate,
    OfferProductInput,
    OfferRead,
    OfferServiceRead,
    OfferProductRead,
    OfferUpdate,
)

from app.api.v1.endpoints._inventory_common import ensure_entity_version
from app.core.locking import lock_one
from app.utils.media import process_image_content, get_upload_path
from app.core.upload_security import delete_replaced_upload, validate_image
from app.core.clock import salon_now, utc_now_naive

router = APIRouter(prefix="/offers", tags=["Offers"])


@router.post("/upload-image")
async def upload_offer_image(
    file: UploadFile = File(...),
    current_user: User = Depends(require_manage_catalog),
):
    # Phase 3: validate MIME/size/filename before processing
    content = await validate_image(file, max_size=5 * 1024 * 1024)
    upload_dir = get_upload_path("offers")
    filename = process_image_content(content, file.filename, upload_dir)
    return {"url": f"/uploads/offers/{filename}"}


def _serialize_offer(row: Offer) -> OfferRead:
    return OfferRead(
        id=row.id,
        name=row.name,
        name_ar=row.name_ar,
        name_en=row.name_en,
        description=row.description,
        description_ar=row.description_ar,
        description_en=row.description_en,
        image_url=row.image_url,
        original_price=row.original_price,
        offer_price=row.offer_price,
        discount_percentage=row.discount_percentage,
        start_date=row.start_date,
        end_date=row.end_date,
        is_public=row.is_public,
        is_active=row.is_active,
        is_archived=bool(row.is_archived),
        created_at=row.created_at,
        updated_at=getattr(row, "updated_at", None),
        version=int(getattr(row, "version", None) or 1),
        services=[
            OfferServiceRead(
                id=item.service.id,
                name=item.service.name,
                price=item.service.price,
            )
            for item in (row.offer_services or [])
            if item.service
        ],
        offer_products=[
            OfferProductRead(
                id=item.id,
                product_id=item.product.id,
                quantity=item.quantity,
                product_name=item.product.name,
                # sell_price is nullable; a required Decimal field receiving
                # None used to fail response validation (500) for any bundle
                # containing an unpriced product.
                product_price=item.product.sell_price if item.product.sell_price is not None else Decimal("0"),
            )
            for item in (row.offer_products or [])
            if item.product
        ],
    )


def _sync_offer_services(db: Session, offer: Offer, service_ids: list[int]) -> None:
    db.query(OfferService).filter(OfferService.offer_id == offer.id).delete()

    rows: list[OfferService] = []
    seen: set[int] = set()
    for service_id in service_ids or []:
        # One line per service per offer (unique index enforces it); a
        # duplicated id in the payload is one service, not two.
        if service_id in seen:
            continue
        seen.add(service_id)
        service = db.query(Service).filter(Service.id == service_id).first()
        if not service:
            raise HTTPException(status_code=404, detail=f"الخدمة {service_id} غير موجودة")
        rows.append(OfferService(offer_id=offer.id, service_id=service_id))

    if rows:
        db.add_all(rows)


def _sync_offer_products(db: Session, offer: Offer, products_data: list[OfferProductInput]) -> None:
    db.query(OfferProduct).filter(OfferProduct.offer_id == offer.id).delete()

    rows: list[OfferProduct] = []
    seen: set[int] = set()
    for p_data in products_data or []:
        product_id = p_data.product_id
        # One line per product per bundle (unique index enforces it); a
        # repeated product used to insert twice and then deduct once.
        if product_id in seen:
            continue
        seen.add(product_id)
        quantity = Decimal(str(p_data.quantity))
        if quantity <= 0:
            raise HTTPException(status_code=422, detail="كمية المنتج في العرض يجب أن تكون أكبر من صفر")
        product = db.query(Product).filter(Product.id == product_id).first()
        if not product:
            raise HTTPException(status_code=404, detail=f"المنتج {product_id} غير موجود")
        rows.append(OfferProduct(offer_id=offer.id, product_id=product_id, quantity=quantity))

    if rows:
        db.add_all(rows)


def _prepare_offer_prices(db: Session, payload: OfferCreate | OfferUpdate) -> tuple:
    original_price = payload.original_price

    # Calculate the catalogue value when the caller did not provide a basis.
    # An explicit original_price is preserved; it is the manual price basis
    # used when contents are unpriced or when the salon deliberately sets it.
    if original_price is None or original_price == 0:
        calc_price = Decimal("0")
        if payload.service_ids:
            services = db.query(Service).filter(Service.id.in_(payload.service_ids)).all()
            calc_price += sum((s.price or Decimal("0")) for s in services)
        if payload.products:
            for p_data in payload.products:
                product = db.query(Product).filter(Product.id == p_data.product_id).first()
                if product:
                    # sell_price may be NULL (unpriced product): the old
                    # multiplication raised TypeError -> 500 on bundle save.
                    calc_price += (product.sell_price or Decimal("0")) * Decimal(
                        str(p_data.quantity or 1)
                    )
        original_price = calc_price

    # A positive price basis makes the rule unambiguous on the server. When
    # the basis is zero (empty/manual-price offer), the salon may still set a
    # selling price, so only a real basis is enforced here.
    if original_price and original_price > 0 and payload.offer_price > original_price:
        raise HTTPException(
            status_code=422,
            detail="سعر العرض لا يمكن أن يتجاوز السعر الأصلي",
        )

    # Discount is derived, never trusted from the client.
    discount_percentage = None
    if original_price and original_price > 0:
        discount_percentage = ((original_price - payload.offer_price) / original_price) * 100

    return original_price, discount_percentage


@router.get("/summary")
def get_offers_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    """Bundle headline counts, calculated over the whole catalogue.

    The bundles screen used to average only the rows it had downloaded
    (up to the 1,000-row ceiling). This keeps the stats correct as the
    catalogue grows; archived rows are reported separately.
    """
    row = (
        db.query(
            func.count(Offer.id).label("total"),
            func.sum(func.cast(Offer.is_active, Integer)).label("active"),
            func.sum(func.cast(Offer.is_public, Integer)).label("published"),
            func.avg(Offer.discount_percentage).label("avg_discount"),
        )
        .filter(Offer.is_archived.is_(False))
        .one()
    )
    archived = (
        db.query(func.count(Offer.id))
        .filter(Offer.is_archived.is_(True))
        .scalar()
        or 0
    )
    total = int(row.total or 0)
    active = int(row.active or 0)
    return {
        "total": total,
        "active": active,
        "inactive": total - active,
        "published": int(row.published or 0),
        "archived": int(archived),
        "avg_discount": float(row.avg_discount or 0),
    }


@router.get("", response_model=list[OfferRead])
def list_offers(
    response: Response,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    page: int | None = Query(None, ge=1),
    page_size: int | None = Query(None, ge=1, le=1000),
    q: str | None = Query(None, description="Search name/name_ar/name_en/description"),
    status_filter: str | None = Query(None, alias="status"),
    include_archived: bool = Query(False),
    archived_only: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    # Archived bundles are off the default listing; the row survives for the
    # invoices that reference it (see delete_offer). The management screen
    # asks for them explicitly when the user opens the archived filter.
    query = db.query(Offer)
    if archived_only:
        query = query.filter(Offer.is_archived.is_(True))
    elif not include_archived:
        query = query.filter(Offer.is_archived.is_(False))

    if q and q.strip():
        pattern = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Offer.name.ilike(pattern),
                Offer.name_ar.ilike(pattern),
                Offer.name_en.ilike(pattern),
                Offer.description.ilike(pattern),
                Offer.description_ar.ilike(pattern),
            )
        )
    if status_filter == "active":
        query = query.filter(Offer.is_active == True)  # noqa: E712
    elif status_filter == "inactive":
        query = query.filter(Offer.is_active == False)  # noqa: E712
    elif status_filter == "public":
        query = query.filter(Offer.is_public == True)  # noqa: E712

    query = query.order_by(Offer.id.desc())

    # Same alias rules as /products: `page` may stand alone (size falls back
    # to `limit`), and a bare `page_size` means page 1 of that size.
    eff_limit = limit
    eff_skip = skip
    if page is not None:
        eff_limit = page_size if page_size is not None else limit
        eff_skip = (page - 1) * eff_limit
    elif page_size is not None:
        eff_limit = page_size

    response.headers["X-Total-Count"] = str(query.count())
    response.headers["X-Page-Size"] = str(eff_limit)
    if page is not None:
        response.headers["X-Page"] = str(page)
    rows = (
        query
        .options(
            joinedload(Offer.offer_services).joinedload(OfferService.service),
            joinedload(Offer.offer_products).joinedload(OfferProduct.product)
        )
        .offset(eff_skip)
        .limit(eff_limit)
        .all()
    )
    return [_serialize_offer(row) for row in rows]


@router.get("/active", response_model=list[OfferRead])
def list_active_offers(
    response: Response,
    q: str | None = Query(None, description="Search name/name_ar/name_en (POS server-side search)"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    today = salon_now().date()
    query = (
        db.query(Offer)
        .filter(Offer.is_active == True)
        .filter(Offer.is_archived.is_(False))
        .filter((Offer.start_date.is_(None)) | (Offer.start_date <= today))
        .filter((Offer.end_date.is_(None)) | (Offer.end_date >= today))
        .order_by(Offer.id.desc())
    )
    if q:
        pattern = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Offer.name.ilike(pattern),
                Offer.name_ar.ilike(pattern),
                Offer.name_en.ilike(pattern),
            )
        )
    response.headers["X-Total-Count"] = str(query.count())
    rows = (
        query
        .options(
            joinedload(Offer.offer_services).joinedload(OfferService.service),
            joinedload(Offer.offer_products).joinedload(OfferProduct.product)
        )
        .offset(skip)
        .limit(limit)
        .all()
    )
    return [_serialize_offer(row) for row in rows]


@router.get("/{offer_id}", response_model=OfferRead)
def get_offer(
    offer_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    offer = (
        db.query(Offer)
        .options(
            joinedload(Offer.offer_services).joinedload(OfferService.service),
            joinedload(Offer.offer_products).joinedload(OfferProduct.product)
        )
        .filter(Offer.id == offer_id)
        .first()
    )
    if not offer:
        raise HTTPException(status_code=404, detail="العرض غير موجود")
    return _serialize_offer(offer)


@router.post("", response_model=OfferRead, status_code=status.HTTP_201_CREATED)
def create_offer(
    payload: OfferCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_catalog),
):
    original_price, discount_percentage = _prepare_offer_prices(db, payload)
    offer = Offer(
        name=payload.name,
        name_ar=payload.name_ar,
        name_en=payload.name_en,
        description=payload.description or payload.description_ar,
        description_ar=payload.description_ar,
        description_en=payload.description_en,
        image_url=payload.image_url,
        original_price=original_price,
        offer_price=payload.offer_price,
        discount_percentage=discount_percentage,
        start_date=payload.start_date,
        end_date=payload.end_date,
        is_public=payload.is_public,
        is_active=payload.is_active,
    )
    db.add(offer)
    db.flush()
    _sync_offer_services(db, offer, payload.service_ids)
    _sync_offer_products(db, offer, payload.products)
    db.commit()
    db.refresh(offer)
    offer = (
        db.query(Offer)
        .options(
            joinedload(Offer.offer_services).joinedload(OfferService.service),
            joinedload(Offer.offer_products).joinedload(OfferProduct.product)
        )
        .filter(Offer.id == offer.id)
        .first()
    )
    return _serialize_offer(offer)


@router.put("/{offer_id}", response_model=OfferRead)
def update_offer(
    offer_id: int,
    payload: OfferUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_catalog),
):
    offer = lock_one(db, Offer, offer_id)
    if not offer:
        raise HTTPException(status_code=404, detail="العرض غير موجود")
    ensure_entity_version(offer, payload.version, kind="offer")

    original_price, discount_percentage = _prepare_offer_prices(db, payload)
    offer.name = payload.name
    offer.name_ar = payload.name_ar
    offer.name_en = payload.name_en
    offer.description = payload.description or payload.description_ar
    offer.description_ar = payload.description_ar
    offer.description_en = payload.description_en
    previous_image_url = offer.image_url
    offer.image_url = payload.image_url
    offer.original_price = original_price
    offer.offer_price = payload.offer_price
    offer.discount_percentage = discount_percentage
    offer.start_date = payload.start_date
    offer.end_date = payload.end_date

    # What was actually sent. `service_ids` and `products` default to `[]` and
    # `_sync_offer_*` deletes before re-inserting, so an editor that manages
    # only the services wiped the offer's products — and one that manages only
    # the products wiped its services. The public offer form edits neither flag
    # either, and their defaults are `True`, so an update put a disabled or
    # unpublished offer back on the site. An absent key now means "leave it".
    touched = payload.model_fields_set

    if "is_public" in touched:
        offer.is_public = payload.is_public
    if "is_active" in touched:
        offer.is_active = payload.is_active

    if "service_ids" in touched:
        _sync_offer_services(db, offer, payload.service_ids)
    if "products" in touched:
        _sync_offer_products(db, offer, payload.products)

    offer.version = (getattr(offer, "version", None) or 1) + 1
    db.add(offer)
    db.commit()
    db.refresh(offer)

    # The upload endpoint only stores the file; this transition is where the
    # old image becomes unreferenced. Delete it unless another offer still
    # points at the same file.
    if previous_image_url and previous_image_url != offer.image_url:
        still_referenced = (
            db.query(Offer)
            .filter(
                Offer.image_url == previous_image_url,
                Offer.id != offer.id,
            )
            .first()
            is not None
        )
        if not still_referenced:
            delete_replaced_upload(previous_image_url, offer.image_url or "")
    offer = (
        db.query(Offer)
        .options(
            joinedload(Offer.offer_services).joinedload(OfferService.service),
            joinedload(Offer.offer_products).joinedload(OfferProduct.product)
        )
        .filter(Offer.id == offer.id)
        .first()
    )
    return _serialize_offer(offer)


@router.patch("/{offer_id}/toggle-active", response_model=OfferRead)
def toggle_offer(
    offer_id: int,
    version: int | None = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_catalog),
):
    offer = lock_one(db, Offer, offer_id)
    if not offer:
        raise HTTPException(status_code=404, detail="العرض غير موجود")
    ensure_entity_version(offer, version, kind="offer")
    if offer.is_archived:
        raise HTTPException(
            status_code=409, detail="العرض مؤرشف — استرجعه أولاً من صفحة الباقات"
        )
    offer.is_active = not bool(offer.is_active)
    offer.version = (getattr(offer, "version", None) or 1) + 1
    db.add(offer)
    db.commit()
    db.refresh(offer)
    offer = (
        db.query(Offer)
        .options(
            joinedload(Offer.offer_services).joinedload(OfferService.service),
            joinedload(Offer.offer_products).joinedload(OfferProduct.product)
        )
        .filter(Offer.id == offer.id)
        .first()
    )
    return _serialize_offer(offer)


@router.post("/{offer_id}/restore", response_model=OfferRead)
def restore_offer(
    offer_id: int,
    version: int | None = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_catalog),
):
    """Bring an archived bundle back as inactive.

    Restoring inactive is deliberate: an archived bundle must never return
    silently to the POS or the public site. The manager explicitly enables
    it after reviewing its price and date window.
    """
    offer = lock_one(db, Offer, offer_id)
    if not offer:
        raise HTTPException(status_code=404, detail="العرض غير موجود")
    ensure_entity_version(offer, version, kind="offer")
    if offer.is_archived:
        offer.is_archived = False
        offer.archived_at = None
        offer.is_active = False
        offer.version = (getattr(offer, "version", None) or 1) + 1
        db.add(offer)
        db.commit()
        db.refresh(offer)
    offer = (
        db.query(Offer)
        .options(
            joinedload(Offer.offer_services).joinedload(OfferService.service),
            joinedload(Offer.offer_products).joinedload(OfferProduct.product)
        )
        .filter(Offer.id == offer.id)
        .first()
    )
    return _serialize_offer(offer)


@router.delete("/{offer_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_offer(
    offer_id: int,
    version: int | None = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manage_catalog),
):
    offer = lock_one(db, Offer, offer_id)
    if not offer:
        raise HTTPException(status_code=404, detail="العرض غير موجود")
    if offer.is_archived:
        return None
    ensure_entity_version(offer, version, kind="offer")
    # Archive, don't delete: invoice_items.offer_id references this row, so
    # a hard delete of a sold bundle failed on the FK (500). The archived
    # row keeps past invoices intact and disappears from every listing.
    offer.is_archived = True
    offer.is_active = False
    offer.archived_at = utc_now_naive()
    offer.version = (getattr(offer, "version", None) or 1) + 1
    db.add(offer)
    db.commit()
    return None
