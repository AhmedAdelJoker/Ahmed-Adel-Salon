"""Stock movements.

Every deduction that originates from a document (an invoice, a session) carries
a *source reference*, and the schema enforces that a given product is deducted at
most once per source. That is what makes the operation idempotent: re-running a
finalisation, retrying a failed request, or two workers racing on the same
invoice all converge on "deducted exactly once" instead of silently corrupting
the quantity.

`remove_stock` therefore has two callers' worth of behaviour: manual adjustments
(no source, always applied) and document deductions (source present, applied
once and only once).
"""

from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import salon_now
from app.core.locking import lock_one
from app.models.product import Product
from app.models.inventory_log import InventoryLog
from app.services.financial_policy import get_financial_policy

# Source kinds recorded on InventoryLog.source_type.
SOURCE_INVOICE = "invoice"
SOURCE_SESSION = "session"
SOURCE_INVOICE_VOID = "invoice_void"


def _business_day():
    """Salon calendar day for a movement (created_at stays the UTC instant)."""
    return salon_now().date()


def _touch_product(product: Product) -> None:
    product.version = (getattr(product, "version", None) or 1) + 1


def add_stock(
    db: Session,
    *,
    product: Product,
    amount: Decimal,
    note: str | None,
    created_by_user_id: int | None,
):
    product.quantity = Decimal(str(product.quantity or 0)) + Decimal(str(amount))
    _touch_product(product)
    log = InventoryLog(
        product_id=product.id,
        change_amount=Decimal(str(amount)),
        type="add",
        note=note,
        created_by_user_id=created_by_user_id,
        business_date=_business_day(),
    )
    db.add(log)
    db.add(product)
    return product


def _already_deducted(
    db: Session, *, source_type: str, source_id: int, product_id: int
) -> bool:
    """True when this product has already been deducted for this source."""
    existing = (
        db.query(InventoryLog.id)
        .filter(
            InventoryLog.source_type == source_type,
            InventoryLog.source_id == source_id,
            InventoryLog.product_id == product_id,
        )
        .first()
    )
    return existing is not None


def remove_stock(
    db: Session,
    *,
    product: Product,
    amount: Decimal,
    note: str | None,
    created_by_user_id: int | None,
    source_type: str | None = None,
    source_id: int | None = None,
    allow_negative: bool = False,
):
    """Decreases stock and records the movement.

    When `source_type` and `source_id` are supplied the call is idempotent per
    (source, product): a repeat is a no-op rather than a second decrement. This
    is the guard that stops a single sale from depleting stock three times
    because three different code paths each thought they owned the deduction.

    Returns the product, or None when the movement was skipped as a duplicate.
    """
    amount = Decimal(str(amount))

    if amount <= 0:
        raise HTTPException(status_code=400, detail="كمية خصم المخزون يجب أن تكون أكبر من صفر")

    if source_type is not None and source_id is not None:
        if _already_deducted(
            db, source_type=source_type, source_id=source_id, product_id=product.id
        ):
            return None

    current_qty = Decimal(str(product.quantity or 0))
    if current_qty < amount and not allow_negative:
        raise HTTPException(status_code=400, detail="الكمية غير كافية في المخزون")

    version_before = getattr(product, "version", None)
    product.quantity = current_qty - amount
    _touch_product(product)
    log = InventoryLog(
        product_id=product.id,
        change_amount=-amount,
        type="remove",
        note=note,
        created_by_user_id=created_by_user_id,
        source_type=source_type,
        source_id=source_id,
        business_date=_business_day(),
    )
    db.add(log)
    db.add(product)

    # The pre-check above closes the common case, but it is a read followed by a
    # write and therefore racy: two concurrent finalisations of the same invoice
    # can both see "not yet deducted" before either flushes. The unique
    # constraint is the real guard, so surface it as a skip rather than a 500.
    #
    # The flush runs inside a SAVEPOINT: a full rollback here used to take the
    # caller's whole transaction with it (the invoice row and every deduction
    # already applied for it), because deduct_stock_for_invoice runs mid-
    # transaction. Rolling back to the savepoint sheds only this movement; the
    # quantity mutation is undone by hand (`current_qty`) because expiry
    # behaviour after a nested rollback is not something to depend on.
    try:
        with db.begin_nested():
            db.flush()
    except IntegrityError:
        product.quantity = current_qty
        product.version = version_before
        return None

    return product


def stock_balances(
    db: Session, rows,
) -> dict[tuple[int, int], tuple[Decimal, Decimal]]:
    """Map `(product_id, log_id)` to `(stock_before, stock_after)`.

    The balance is derived from the product's *current* quantity by
    subtracting every movement that came after the row in question. It needs
    no new column, stays correct even when a movement is recorded late, and is
    computed once per export/page with a window function rather than once per
    row. This is intentionally shared: the archive screen shows these numbers
    and the CSV/Excel export carries the same columns, so the printout matches
    the screen exactly.
    """
    product_ids = {log.product_id for log in rows if log.product_id is not None}
    if not product_ids:
        return {}

    quantity_rows = (
        db.query(Product.id, Product.quantity)
        .filter(Product.id.in_(product_ids))
        .all()
    )
    quantity = {int(pid): Decimal(str(qty or 0)) for pid, qty in quantity_rows}

    running = (
        db.query(
            InventoryLog.product_id.label("product_id"),
            InventoryLog.id.label("log_id"),
            func.sum(InventoryLog.change_amount)
            .over(
                partition_by=InventoryLog.product_id,
                order_by=InventoryLog.id.asc(),
                rows=(1, None),
            )
            .label("later_sum"),
        )
        .filter(InventoryLog.product_id.in_(product_ids))
        .subquery()
    )
    later_sums: dict[tuple[int, int], Decimal] = {}
    for product_id, log_id, later_sum in db.query(running).all():
        later_sums[(int(product_id), int(log_id))] = Decimal(str(later_sum or 0))

    balances: dict[tuple[int, int], tuple[Decimal, Decimal]] = {}
    for log in rows:
        pid = log.product_id
        if pid is None:
            continue
        pid = int(pid)
        after = quantity.get(pid, Decimal("0")) - later_sums.get(
            (pid, int(log.id)), Decimal("0")
        )
        before = after - Decimal(str(log.change_amount or 0))
        balances[(pid, int(log.id))] = (before, after)
    return balances


def adjust_stock(
    db: Session,
    *,
    product: Product,
    new_quantity: Decimal,
    note: str | None,
    created_by_user_id: int | None,
):
    current_qty = Decimal(str(product.quantity or 0))
    new_quantity = Decimal(str(new_quantity))
    if new_quantity < 0:
        raise HTTPException(status_code=400, detail="لا يمكن أن يكون رصيد المخزون سالبًا")
    delta = new_quantity - current_qty
    if delta == 0:
        # A physical count that matches the shelf is information, not a
        # movement: writing a zero row would pollute the audit trail.
        return product
    product.quantity = new_quantity
    _touch_product(product)
    log = InventoryLog(
        product_id=product.id,
        change_amount=delta,
        type="adjust",
        note=note,
        created_by_user_id=created_by_user_id,
        business_date=_business_day(),
    )
    db.add(log)
    db.add(product)
    return product


def _deduct(
    db: Session,
    *,
    product: Product | None,
    amount: Decimal,
    note: str,
    created_by_user_id: int | None,
    source_type: str,
    source_id: int,
    allow_negative: bool = False,
):
    """Applies one deduction, tolerating a duplicate source."""
    if not product or amount <= 0:
        return
    # Serialise on the product row: two documents deducting the same product
    # concurrently must not both read the pre-deduction quantity and write
    # back over each other (lost update). The caller may hand us a
    # relationship-loaded instance; re-fetching through lock_one takes the
    # row lock on the same identity-mapped object where the engine supports
    # it and is a plain read where it cannot (SQLite's single writer).
    locked = lock_one(db, Product, product.id)
    remove_stock(
        db,
        product=locked or product,
        amount=amount,
        note=note,
        created_by_user_id=created_by_user_id,
        source_type=source_type,
        source_id=source_id,
        allow_negative=allow_negative,
    )


def _invoice_stock_movements(db: Session, invoice, items):
    """Every stock component an invoice consumes, as (product, amount, note).

    Shared by deduction (at sale) and restoration (at void) so the two can
    never disagree about what a bundle/service/direct sale actually took
    off the shelf — pack weights included.
    """
    from app.models.offer import Offer
    from app.models.service import Service

    movements: list[tuple[Product, Decimal, str]] = []

    for item in items:
        if item.offer_id:
            offer = db.query(Offer).filter(Offer.id == item.offer_id).first()
            if offer:
                for offer_product in offer.offer_products:
                    # `OfferProduct.quantity` counts packs (that is how the
                    # bundles screen prices them: pack price x quantity), so
                    # the stock movement must convert packs to base units via
                    # the pack weight — exactly like a direct sale below.
                    # Skipping the weight under-deducted every bundle by the
                    # pack size.
                    pack_weight = (
                        Decimal(str(offer_product.product.weight or 1))
                        if offer_product.product
                        else Decimal("1")
                    )
                    if offer_product.product:
                        movements.append(
                            (
                                offer_product.product,
                                Decimal(str(offer_product.quantity or 0))
                                * pack_weight
                                * Decimal(str(item.quantity or 1)),
                                f"عرض {offer.name} - فاتورة {invoice.invoice_no}",
                            )
                        )
                for offer_service in offer.offer_services:
                    service = offer_service.service
                    if service and service.ingredients:
                        for ingredient in service.ingredients:
                            movements.append(
                                (
                                    ingredient.product,
                                    Decimal(str(ingredient.amount_used))
                                    * Decimal(str(item.quantity or 1)),
                                    f"خدمة داخل العرض {offer.name} - فاتورة {invoice.invoice_no}",
                                )
                            )

        # Direct product sale. `weight` is the pack size, so one unit of sale
        # consumes `weight` units of stock.
        if item.product_id:
            product = db.query(Product).filter(Product.id == item.product_id).first()
            if product:
                movements.append(
                    (
                        product,
                        Decimal(str(product.weight or 1)) * Decimal(str(item.quantity or 1)),
                        f"بيع مباشر - فاتورة {invoice.invoice_no}",
                    )
                )

        # Service ingredients consumed by performing the service.
        if item.service_id:
            service = db.query(Service).filter(Service.id == item.service_id).first()
            if service and service.ingredients:
                for ingredient in service.ingredients:
                    movements.append(
                        (
                            ingredient.product,
                            Decimal(str(ingredient.amount_used))
                            * Decimal(str(item.quantity or 1)),
                            f"استخدام في خدمة '{service.name}' - فاتورة {invoice.invoice_no}",
                        )
                    )

    return movements


def deduct_stock_for_invoice(
    db: Session, invoice_id: int, created_by_user_id: int | None = None
):
    """Deducts stock for an invoice.

    Covers direct product sales, service ingredients, and everything bundled
    inside an offer. Safe to call more than once for the same invoice: the
    per-product source reference makes the second call a no-op.
    """
    from app.models.invoice import Invoice
    from app.models.invoice_item import InvoiceItem

    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not invoice:
        return

    items = db.query(InvoiceItem).filter(InvoiceItem.invoice_id == invoice.id).all()
    allow_negative = bool(get_financial_policy(db).get("allowNegativeInventory", False))

    for product, amount, note in _invoice_stock_movements(db, invoice, items):
        _deduct(
            db,
            product=product,
            amount=amount,
            note=note,
            created_by_user_id=created_by_user_id,
            source_type=SOURCE_INVOICE,
            source_id=invoice.id,
            allow_negative=allow_negative,
        )


def restore_stock_for_invoice(
    db: Session, invoice_id: int, created_by_user_id: int | None = None
):
    """Returns an invoice's consumed stock (the void counterpart).

    Aggregates the same movements deduction took, per product, and adds
    them back exactly once: a `SOURCE_INVOICE_VOID` log per product is the
    guard, mirroring the deduction guard, so a repeated void approval can
    never double-restock.
    """
    from app.models.invoice import Invoice
    from app.models.invoice_item import InvoiceItem

    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not invoice:
        return

    items = db.query(InvoiceItem).filter(InvoiceItem.invoice_id == invoice.id).all()
    totals: dict[int, Decimal] = {}
    products: dict[int, Product] = {}
    for product, amount, _note in _invoice_stock_movements(db, invoice, items):
        if product is None or amount <= 0:
            continue
        totals[product.id] = totals.get(product.id, Decimal("0")) + amount
        products[product.id] = product

    for product_id, amount in totals.items():
        if _already_deducted(
            db, source_type=SOURCE_INVOICE_VOID, source_id=invoice.id, product_id=product_id
        ):
            continue
        locked = lock_one(db, Product, product_id) or products[product_id]
        locked.quantity = Decimal(str(locked.quantity or 0)) + amount
        _touch_product(locked)
        db.add(locked)
        db.add(
            InventoryLog(
                product_id=product_id,
                change_amount=amount,
                type="add",
                note=f"استرجاع إلغاء فاتورة {invoice.invoice_no}",
                created_by_user_id=created_by_user_id,
                source_type=SOURCE_INVOICE_VOID,
                source_id=invoice.id,
                business_date=_business_day(),
            )
        )
    db.flush()


def deduct_stock_for_session(
    db: Session, session_id: int, created_by_user_id: int | None = None
):
    """Deducts stock for products recorded against a service session.

    Currently unreferenced by any endpoint: the session flow is driven through
    the invoice, which deducts once with an invoice-scoped reference. It is kept
    because completing a session is the natural place to record "this barber
    used this much dye", and the idempotency guard means wiring it up later
    cannot double-deduct against an invoice that already covered the same work.
    """
    from app.models.service_session import ServiceSession
    from app.models.session_product import SessionProduct

    session = db.query(ServiceSession).filter(ServiceSession.id == session_id).first()
    allow_negative = bool(get_financial_policy(db).get("allowNegativeInventory", False))
    if not session:
        return

    session_products = (
        db.query(SessionProduct).filter(SessionProduct.session_id == session.id).all()
    )
    if not session_products:
        return

    for sp in session_products:
        _deduct(
            db,
            product=sp.product,
            amount=Decimal(str(sp.quantity_used or 0)),
            note=f"استخدام في جلسة عمل رقم {session.id}",
            created_by_user_id=created_by_user_id,
            source_type=SOURCE_SESSION,
            source_id=session.id,
            allow_negative=allow_negative,
        )
