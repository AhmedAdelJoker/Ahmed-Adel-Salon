from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import AliasChoices, BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.api.deps import ensure_page_access, require_cashier_manager_owner, require_cashier_manager_owner_read, require_cashier_manager_owner_write, require_roles
from app.core.clock import as_utc_naive, utc_now_naive, utc_to_salon_naive
from app.core.config import settings
from app.core.locking import supports_row_lock
from app.core.money import money_str
from app.core.rate_limit import rate_limit
from app.core.roles import normalize_role
from app.crud.core_business import create_audit_log, create_cash_transaction, void_cash_transactions_by_reference
from app.core.pos import normalize_payment_instrument
from app.db.session import get_db
from app.models.cash_transaction import CashTransaction
from app.models.invoice import Invoice
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.invoice_payment import InvoicePayment
from app.models.month_closure import MonthClosure
from app.models.notification import Notification
from app.models.user import User
from app.services.approval_events import record_approval_event
from app.services.cash_settlement_service import invoice_shift_is_settled

router = APIRouter()

# Rate limiter for adjustment requests
rate_limit_adjustment_request = rate_limit(
    "invoices_adjustment_request",
    max_requests=30,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)

AdjustmentRequestType = Literal["discount", "payment_method", "void", "partial_return"]
RequestStatus = Literal["pending", "approved", "rejected", "all"]
ALLOWED_PAYMENT_METHODS = {"cash", "card", "bank_transfer", "wallet"}
require_adjustment_reviewer = require_roles("owner", "admin", "manager")


class AdjustmentRequestCreate(BaseModel):
    request_type: AdjustmentRequestType
    reason: str = Field(min_length=3, max_length=1000)
    notes: str | None = Field(default=None, max_length=2000)
    requested_values: dict[str, Any] = Field(default_factory=dict)


class AdjustmentDecision(BaseModel):
    manager_note: str | None = Field(
        default=None,
        max_length=2000,
        validation_alias=AliasChoices("manager_note", "managerNote"),
    )


def _serialize_request(row: InvoiceAdjustmentRequest) -> dict[str, Any]:
    requester = row.requested_by
    approver = row.approved_by
    return {
        "id": row.id,
        "invoice_id": row.invoice_id,
        "invoice_no": row.invoice.invoice_no if row.invoice else None,
        "request_type": row.request_type,
        "reason": row.reason,
        "notes": row.notes,
        "old_values": row.old_values or {},
        "requested_values": row.requested_values or {},
        "status": row.status,
        "requested_by_user_id": row.requested_by_user_id,
        "requested_by_name": (
            (requester.full_name or requester.username) if requester else None
        ),
        "approved_by_user_id": row.approved_by_user_id,
        "approved_by_name": (
            (approver.full_name or approver.username) if approver else None
        ),
        "decision_note": row.decision_note,
        "manager_note": row.decision_note,
        "created_at": row.created_at,
        "reviewed_at": row.reviewed_at,
    }


def _month_is_locked(db: Session, invoice: Invoice) -> bool:
    """هل الشهر الذي تنتمي إليه الفاتورة مقفل في الأرشيف؟

    قفل الشهر يمنع أي تعديل على فواتيره (خصم، طريقة دفع، إلغاء)، والفواتير
    الملغاة منفردة تبقى ملغاة.
    """
    if invoice is None or invoice.created_at is None:
        return False
    # `created_at` is stored as UTC. Reading its raw year/month puts a sale
    # made in the first hours of the salon month into the previous UTC month
    # (Cairo is UTC+2/+3), so the lock would be checked against the wrong
    # month: an edit of a sealed month could pass, or a legal edit refused.
    # Same conversion invoices.py uses for its own lock check.
    local_created = utc_to_salon_naive(as_utc_naive(invoice.created_at))
    return (
        db.query(MonthClosure)
        .filter(
            MonthClosure.year == local_created.year,
            MonthClosure.month == local_created.month,
        )
        .first()
        is not None
    )


def _assert_invoice_shift_not_settled(db: Session, invoice: Invoice) -> None:
    """A settled drawer's invoices are frozen: their amounts are already
    inside the counted expected snapshot and the booked correction."""
    if invoice_shift_is_settled(db, invoice):
        raise HTTPException(
            status_code=409,
            detail="الفاتورة مرتبطة بوردية تمت تسوية درجها — لا يمكن تعديلها",
        )


def _parse_nonnegative_decimal(value: Any) -> Decimal:
    try:
        parsed = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        raise HTTPException(status_code=400, detail="القيمة الرقمية المطلوبة غير صالحة")
    if not parsed.is_finite() or parsed < 0:
        raise HTTPException(status_code=400, detail="القيمة الرقمية يجب أن تكون صفرًا أو أكبر")
    return parsed.quantize(Decimal("0.01"))


def _approved_returned_quantities(db: Session, invoice_id: int) -> dict[int, int]:
    """Quantities already returned by approved partial returns, per item."""
    totals: dict[int, int] = {}
    rows = (
        db.query(InvoiceAdjustmentRequest)
        .filter(
            InvoiceAdjustmentRequest.invoice_id == invoice_id,
            InvoiceAdjustmentRequest.request_type == "partial_return",
            InvoiceAdjustmentRequest.status == "approved",
        )
        .all()
    )
    for row in rows:
        for line in (row.requested_values or {}).get("lines", []) or []:
            try:
                item_id = int(line.get("invoice_item_id"))
                qty = int(line.get("quantity"))
            except (TypeError, ValueError, AttributeError):
                continue
            totals[item_id] = totals.get(item_id, 0) + qty
    return totals


def _validate_requested_change(
    db: Session,
    invoice: Invoice,
    request_type: AdjustmentRequestType,
    requested_values: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    # One gate for every type: a cancelled invoice is history and a draft is
    # not a sale yet, so neither may enter the adjustment workflow (INV-06).
    # Discount and payment-method used to skip this check entirely.
    if invoice.is_draft:
        raise HTTPException(status_code=400, detail="لا يمكن طلب تعديل على مسودة فاتورة")
    if invoice.is_voided:
        raise HTTPException(status_code=400, detail="الفاتورة ملغاة بالفعل")

    if request_type == "discount":
        raw_value = requested_values.get("new_value", requested_values.get("amount"))
        if raw_value is None:
            raise HTTPException(status_code=400, detail="قيمة الخصم الجديدة مطلوبة")
        new_discount = _parse_nonnegative_decimal(raw_value)
        subtotal = Decimal(str(invoice.subtotal_amount or 0))
        if new_discount > subtotal:
            raise HTTPException(status_code=400, detail="الخصم لا يمكن أن يتجاوز إجمالي الفاتورة")
        return (
            {"discount_amount": str(new_discount)},
            {"discount_amount": str(Decimal(str(invoice.discount_amount or 0)))},
        )

    if request_type == "payment_method":
        payment_method = str(requested_values.get("new_value", "")).strip().lower()
        if payment_method not in ALLOWED_PAYMENT_METHODS:
            raise HTTPException(status_code=400, detail="طريقة الدفع غير مدعومة")
        return (
            {"payment_method": payment_method},
            {"payment_method": invoice.payment_method},
        )

    if request_type == "partial_return":
        raw_lines = requested_values.get("lines")
        if not isinstance(raw_lines, list) or not raw_lines:
            raise HTTPException(status_code=400, detail="بنود الإرجاع مطلوبة")

        items_by_id = {item.id: item for item in (invoice.items or [])}
        already_returned = _approved_returned_quantities(db, invoice.id)
        seen: set[int] = set()
        normalized_lines: list[dict[str, Any]] = []
        old_lines: list[dict[str, Any]] = []
        for raw_line in raw_lines:
            if not isinstance(raw_line, dict):
                raise HTTPException(status_code=400, detail="بند إرجاع غير صالح")
            raw_item_id = raw_line.get("invoice_item_id", raw_line.get("item_id", raw_line.get("id")))
            raw_qty = raw_line.get("quantity", raw_line.get("qty"))
            try:
                item_id = int(raw_item_id)
                qty = int(raw_qty)
            except (TypeError, ValueError):
                raise HTTPException(status_code=400, detail="بند إرجاع غير صالح") from None
            if isinstance(raw_qty, bool) or qty < 1:
                raise HTTPException(status_code=400, detail="كمية الإرجاع يجب أن تكون 1 على الأقل")
            item = items_by_id.get(item_id)
            if item is None:
                raise HTTPException(status_code=400, detail="بند غير موجود في الفاتورة")
            if item_id in seen:
                raise HTTPException(status_code=400, detail="بند مكرر في طلب الإرجاع")
            seen.add(item_id)
            remaining = int(item.quantity or 0) - already_returned.get(item_id, 0)
            if qty > remaining:
                raise HTTPException(
                    status_code=400,
                    detail="كمية الإرجاع تتجاوز الكمية المتاحة للإرجاع لهذا البند",
                )
            normalized_lines.append({"invoice_item_id": item_id, "quantity": qty})
            old_lines.append({"invoice_item_id": item_id, "quantity": int(item.quantity or 0)})
        old_subtotal = Decimal(str(invoice.subtotal_amount or 0))
        old_total = Decimal(str(invoice.total_amount or 0))
        returned_subtotal = sum(
            (
                Decimal(str(items_by_id[line["invoice_item_id"]].unit_price or 0))
                * line["quantity"]
                for line in normalized_lines
            ),
            Decimal("0.00"),
        )
        refund_total = (
            (old_total * returned_subtotal / old_subtotal).quantize(Decimal("0.01"))
            if old_subtotal > 0
            else Decimal("0.00")
        )
        _assert_refund_within_balance(db, invoice, refund_total)
        return ({"lines": normalized_lines}, {"lines": old_lines})

    return ({"void": True}, {"is_voided": invoice.is_voided})


def _restore_partial_item_stock(db: Session, invoice, item, return_qty: int, user_id: int, request_id: int) -> None:
    """Restock one returned line's components, proportionally to qty.

    Mirrors the deduction traversal (offer packs via weight, direct
    products via weight, service ingredients per use) at the returned
    quantity, aggregated per product under this return request's source
    so the same product across two returned lines restocks once.
    """
    from app.core.locking import lock_one
    from app.models.inventory_log import InventoryLog
    from app.models.offer import Offer
    from app.models.product import Product
    from app.models.service import Service

    qty = Decimal(str(return_qty))
    movements: dict[int, tuple[Product, Decimal]] = {}

    def add(product, amount: Decimal) -> None:
        if product is None or amount <= 0:
            return
        current = movements.get(product.id)
        movements[product.id] = (
            product,
            amount if current is None else current[1] + amount,
        )

    if item.offer_id:
        offer = db.query(Offer).filter(Offer.id == item.offer_id).first()
        if offer:
            for offer_product in offer.offer_products:
                pack_weight = (
                    Decimal(str(offer_product.product.weight or 1))
                    if offer_product.product
                    else Decimal("1")
                )
                add(
                    offer_product.product,
                    Decimal(str(offer_product.quantity or 0)) * pack_weight * qty,
                )
            for offer_service in offer.offer_services:
                service = offer_service.service
                if service and service.ingredients:
                    for ingredient in service.ingredients:
                        add(ingredient.product, Decimal(str(ingredient.amount_used)) * qty)
    if item.product_id:
        product = db.query(Product).filter(Product.id == item.product_id).first()
        if product:
            add(product, Decimal(str(product.weight or 1)) * qty)
    if item.service_id:
        service = db.query(Service).filter(Service.id == item.service_id).first()
        if service and service.ingredients:
            for ingredient in service.ingredients:
                add(ingredient.product, Decimal(str(ingredient.amount_used)) * qty)

    for product_id, (product, amount) in movements.items():
        locked = lock_one(db, Product, product_id) or product
        locked.quantity = Decimal(str(locked.quantity or 0)) + amount
        db.add(locked)
        db.add(
            InventoryLog(
                product_id=product_id,
                change_amount=amount,
                type="add",
                note=f"استرجاع جزئي - فاتورة {invoice.invoice_no}",
                created_by_user_id=user_id,
                source_type="invoice_return",
                source_id=request_id,
            )
        )
    db.flush()


def _book_partial_return_cash(db: Session, invoice, row, reviewer: User, refund_total: Decimal) -> None:
    """Cash-out allocation for a partial return refund.

    Single-method invoices refund to that method; split invoices refund
    proportionally across their payment rows (last row takes the rounding
    remainder so the parts always sum to the refund).
    """
    allocations: list[tuple[str, Decimal]] = []
    if str(invoice.payment_method or "").lower() == "split" and invoice.payments:
        total_paid = sum(
            (Decimal(str(p.amount or 0)) for p in invoice.payments), Decimal("0.00")
        )
        if total_paid > 0:
            running = Decimal("0.00")
            for index, payment in enumerate(invoice.payments):
                if index == len(invoice.payments) - 1:
                    amount = refund_total - running
                else:
                    amount = (refund_total * Decimal(str(payment.amount or 0)) / total_paid).quantize(
                        Decimal("0.01")
                    )
                    running += amount
                allocations.append((str(payment.payment_method or "cash"), amount))
    if not allocations:
        allocations = [(str(invoice.payment_method or "cash"), refund_total)]

    # The refund leaves the CURRENT drawer, not the drawer of the shift that
    # took the original payment. `create_cash_transaction` would otherwise
    # inherit the invoice's (usually closed) shift, so the money left the
    # cashbox but no shift window ever saw it and the till read as short.
    # The schema allows exactly one open shift salon-wide.
    from app.models.pos_shift import PosShift

    open_shift_id = db.query(PosShift.id).filter(PosShift.status == "open").scalar()

    for method, amount in allocations:
        if amount <= 0:
            continue
        try:
            canonical = normalize_payment_instrument(method).value
        except ValueError:
            canonical = "cash"
        try:
            create_cash_transaction(
                db,
                direction="out",
                amount=amount,
                transaction_type="invoice_return",
                payment_method=canonical,
                notes=f"إرجاع جزئي فاتورة {invoice.invoice_no} - طلب #{row.id}",
                user_id=reviewer.id,
                reference_type="invoice",
                reference_id=invoice.id,
                reference_no=f"{invoice.invoice_no}-return-{row.id}",
                customer_id=invoice.customer_id,
                employee_id=invoice.barber_id,
                shift_id=open_shift_id,
                commit=False,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc


def _apply_approved_request(
    db: Session,
    row: InvoiceAdjustmentRequest,
    reviewer: User,
) -> None:
    # Lock the invoice row before mutating it. The request row is claimed
    # atomically in _decide_request, but two DIFFERENT pending requests for
    # the same invoice both pass that claim; without this lock they apply
    # against stale totals and can double-reverse cash/stock/loyalty.
    # populate_existing re-reads the committed row under the lock so the
    # second approval sees the first one's effects. The relationship
    # back-reference is kept pointed at the locked instance.
    locked_invoice = db.query(Invoice).filter(Invoice.id == row.invoice_id)
    if supports_row_lock(db):
        locked_invoice = locked_invoice.with_for_update()
    invoice = locked_invoice.populate_existing().first()
    if invoice is None:
        raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")
    row.invoice = invoice
    request_type = row.request_type
    values = row.requested_values or {}

    # Re-check under the lock: the invoice may have been voided or turned back
    # into a draft between the request and its approval (INV-06).
    if invoice.is_draft:
        raise HTTPException(status_code=400, detail="لا يمكن تطبيق تعديل على مسودة فاتورة")
    if invoice.is_voided:
        raise HTTPException(status_code=400, detail="الفاتورة ملغاة بالفعل")

    if request_type == "discount":
        new_discount = _parse_nonnegative_decimal(
            values.get("new_value", values.get("discount_amount"))
        )
        subtotal = Decimal(str(invoice.subtotal_amount or 0))
        if new_discount > subtotal:
            raise HTTPException(status_code=400, detail="الخصم لا يمكن أن يتجاوز إجمالي الفاتورة")
        invoice.discount_amount = new_discount
        # Recompute VAT + final total so adjustment never drops tax.
        from app.core.invoice_totals import recompute_invoice_totals

        recompute_invoice_totals(invoice)
    elif request_type == "payment_method":
        payment_method = str(
            values.get("new_value", values.get("payment_method", ""))
        ).strip().lower()
        if payment_method not in ALLOWED_PAYMENT_METHODS:
            raise HTTPException(status_code=400, detail="طريقة الدفع غير مدعومة")
        invoice.payment_method = payment_method
    elif request_type == "void":
        invoice.is_voided = True
        invoice.closed_at = datetime.now(timezone.utc)
        invoice.closed_by_user_id = reviewer.id
        # Money/stock/loyalty reversal rides the same transaction as the
        # approval: voiding only the flag left the drawer's cash, the
        # shelf deduction and the earned points in place.
        void_cash_transactions_by_reference(
            db,
            reference_type="invoice",
            reference_id=invoice.id,
            reason=f"Void approved adjustment #{row.id}",
            user_id=reviewer.id,
            commit=False,
        )
        from app.services.inventory_service import restore_stock_for_invoice
        from app.services.loyalty_service import reverse_invoice_loyalty

        restore_stock_for_invoice(db, invoice.id, reviewer.id)
        reverse_invoice_loyalty(db, invoice)
    elif request_type == "partial_return":
        from app.services.loyalty_service import reverse_partial_invoice_loyalty

        lines = values.get("lines") or []
        if not isinstance(lines, list) or not lines:
            raise HTTPException(status_code=400, detail="بنود الإرجاع مطلوبة")
        items_by_id = {item.id: item for item in (invoice.items or [])}
        already_returned = _approved_returned_quantities(db, invoice.id)
        seen: set[int] = set()
        validated_lines: list[tuple[Any, int]] = []
        returned_subtotal = Decimal("0.00")
        # Validate every line before touching stock: a bad later line must not
        # leave earlier lines half-restocked in the same transaction.
        for line in lines:
            if not isinstance(line, dict):
                raise HTTPException(status_code=400, detail="بند إرجاع غير صالح")
            try:
                item_id = int(line.get("invoice_item_id"))
                return_qty = int(line.get("quantity"))
            except (TypeError, ValueError):
                raise HTTPException(status_code=400, detail="بند إرجاع غير صالح") from None
            if isinstance(line.get("quantity"), bool) or return_qty < 1:
                raise HTTPException(status_code=400, detail="كمية الإرجاع يجب أن تكون 1 على الأقل")
            item = items_by_id.get(item_id)
            if item is None:
                raise HTTPException(status_code=400, detail="بند غير موجود في الفاتورة")
            if item_id in seen:
                raise HTTPException(status_code=400, detail="بند مكرر في طلب الإرجاع")
            seen.add(item_id)
            # INV-12: re-check the remaining quantity under the invoice lock.
            # The request-time check is only advisory: two pending requests
            # created before either was approved can each pass it and together
            # return more than was sold. The unique partial index is the
            # database-level guard (deferred until a migration is allowed).
            remaining = int(item.quantity or 0) - already_returned.get(item_id, 0)
            if return_qty > remaining:
                raise HTTPException(
                    status_code=400,
                    detail="كمية الإرجاع تتجاوز الكمية المتاحة للإرجاع لهذا البند",
                )
            validated_lines.append((item, return_qty))
            returned_subtotal += Decimal(str(item.unit_price or 0)) * return_qty

        old_subtotal = Decimal(str(invoice.subtotal_amount or 0))
        old_total = Decimal(str(invoice.total_amount or 0))
        already_subtotal = sum(
            (
                Decimal(str(items_by_id[item_id].unit_price or 0)) * qty
                for item_id, qty in already_returned.items()
                if item_id in items_by_id
            ),
            Decimal("0.00"),
        )
        original_subtotal = old_subtotal + already_subtotal
        fraction_returned = (
            returned_subtotal / original_subtotal if original_subtotal > 0 else Decimal("0")
        )
        refund_total = (old_total * returned_subtotal / old_subtotal).quantize(
            Decimal("0.01")
        ) if old_subtotal > 0 else Decimal("0.00")
        remaining_ratio = max(Decimal("0"), (old_subtotal - returned_subtotal) / old_subtotal) if old_subtotal > 0 else Decimal("1")

        # Re-cap the refund under the invoice lock with live payment/refund
        # rows: the tender or the refunded amount may have changed since the
        # request was created, and this check must run before any stock,
        # loyalty or cash side effect is applied to the transaction.
        _assert_refund_within_balance(db, invoice, refund_total)

        for item, return_qty in validated_lines:
            _restore_partial_item_stock(db, invoice, item, return_qty, reviewer.id, row.id)

        # Loyalty/cash/stock settle against the pre-adjustment totals;
        # the invoice's own money fields scale proportionally afterwards.
        reverse_partial_invoice_loyalty(
            db,
            invoice,
            fraction_returned=fraction_returned,
            refund_total=refund_total,
            request_id=row.id,
        )
        if refund_total > 0:
            _book_partial_return_cash(db, invoice, row, reviewer, refund_total)

        invoice.subtotal_amount = (old_subtotal - returned_subtotal).quantize(Decimal("0.01"))
        invoice.discount_amount = (
            Decimal(str(invoice.discount_amount or 0)) * remaining_ratio
        ).quantize(Decimal("0.01"))
        invoice.tax_amount = (
            Decimal(str(invoice.tax_amount or 0)) * remaining_ratio
        ).quantize(Decimal("0.01"))
        invoice.service_charge_amount = (
            Decimal(str(invoice.service_charge_amount or 0)) * remaining_ratio
        ).quantize(Decimal("0.01"))
        invoice.total_amount = (
            invoice.subtotal_amount
            - invoice.discount_amount
            + invoice.tax_amount
            + invoice.service_charge_amount
        ).quantize(Decimal("0.01"))
    else:
        raise HTTPException(status_code=400, detail="نوع التعديل غير مدعوم")

    # Every branch above changes what a printed invoice would say (totals,
    # payment method or validity). The stored PDF is now a stale document, and
    # both the download and the WhatsApp-send endpoints would happily reuse
    # it. Clearing the reference makes the next read regenerate it.
    invoice.pdf_path = None

    db.add(invoice)


def _request_is_within_edit_window(invoice: Invoice) -> bool:
    if invoice.created_at is None:
        return True
    # Stored stamps follow the storage convention (naive UTC on SQLite,
    # aware on PostgreSQL). as_utc_naive normalizes both to naive UTC so
    # the one-hour window measures the real elapsed time on either engine;
    # coerce_naive would convert an aware readback to salon wall-clock and
    # stretch the window by the salon offset.
    created = as_utc_naive(invoice.created_at) if invoice.created_at else None
    if created is None:
        return True
    return utc_now_naive() <= created + timedelta(hours=1)


def _invoice_refunded_amount(db: Session, invoice_id: int) -> Decimal:
    """Live refund movements booked against one invoice.

    Mirrors the invoice serializer's derived ``refunded_amount``: an approved
    partial return pays money out without writing a negative payment row, so
    the return lives only in the cash ledger.
    """
    total = (
        db.query(func.coalesce(func.sum(CashTransaction.amount), 0))
        .filter(
            CashTransaction.reference_type == "invoice",
            CashTransaction.reference_id == invoice_id,
            CashTransaction.type == "invoice_return",
            CashTransaction.is_voided.is_not(True),
        )
        .scalar()
    )
    return Decimal(str(total or 0))


def _invoice_paid_amount(db: Session, invoice_id: int) -> Decimal:
    """Money collected on the invoice, straight from its tender rows.

    Queried (not read through ``invoice.payments``) so the approval guard
    sees the committed amounts even when the identity map already cached the
    relationship from an earlier read in the same request.
    """
    total = (
        db.query(func.coalesce(func.sum(InvoicePayment.amount), 0))
        .filter(InvoicePayment.invoice_id == invoice_id)
        .scalar()
    )
    return Decimal(str(total or 0))


def _refundable_balance(db: Session, invoice: Invoice) -> Decimal:
    """Still refundable: collected minus refunds already booked, never < 0."""
    return max(
        _invoice_paid_amount(db, invoice.id) - _invoice_refunded_amount(db, invoice.id),
        Decimal("0.00"),
    )


def _assert_refund_within_balance(
    db: Session, invoice: Invoice, refund_total: Decimal
) -> None:
    """Server-side cap for a partial return, at request and at approval.

    The dialog previews the same numbers, but a client-side cap is advisory:
    this guard is what stops a refund from paying out more than was actually
    collected (and never writes a negative payment row - INV-03).
    """
    if refund_total <= 0:
        raise HTTPException(
            status_code=400,
            detail="قيمة الإرجاع يجب أن تكون أكبر من صفر",
        )
    refundable = _refundable_balance(db, invoice)
    if refund_total > refundable:
        raise HTTPException(
            status_code=400,
            detail=(
                f"قيمة الإرجاع ({refund_total.quantize(Decimal('0.01'))}) تتجاوز "
                f"المبلغ المتبقي القابل للإرجاع ({refundable.quantize(Decimal('0.01'))})"
            ),
        )


@router.get("/invoices/{invoice_id}/return-summary")
def get_invoice_return_summary(
    invoice_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_read),
):
    """What the partial-return dialog may still return on one invoice.

    A return shrinks the invoice's money fields but keeps its item rows, so
    the remaining quantity per line cannot be derived from the invoice the UI
    already has. This read-only summary exposes the same numbers the request
    and approval guards use, plus the refundable balance
    (payments - refunded), so the cashier sees the real limit instead of the
    original quantity.
    """
    invoice = (
        db.query(Invoice)
        .options(joinedload(Invoice.items))
        .filter(Invoice.id == invoice_id)
        .first()
    )
    if invoice is None:
        raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")

    paid = _invoice_paid_amount(db, invoice.id)
    refunded = _invoice_refunded_amount(db, invoice.id)
    returnable = max(paid - refunded, Decimal("0.00"))
    returned = _approved_returned_quantities(db, invoice.id)
    has_pending = (
        db.query(InvoiceAdjustmentRequest.id)
        .filter(
            InvoiceAdjustmentRequest.invoice_id == invoice.id,
            InvoiceAdjustmentRequest.status == "pending",
        )
        .first()
        is not None
    )
    return {
        "invoice_id": invoice.id,
        "paid_amount": money_str(paid),
        "refunded_amount": money_str(refunded),
        "returnable_amount": money_str(returnable),
        "has_pending_request": has_pending,
        "lines": [
            {
                "invoice_item_id": item.id,
                "quantity": int(item.quantity or 0),
                "returned_quantity": returned.get(item.id, 0),
                "remaining_quantity": max(
                    int(item.quantity or 0) - returned.get(item.id, 0), 0
                ),
                "unit_price": money_str(item.unit_price),
            }
            for item in (invoice.items or [])
            if item.id is not None
        ],
    }


@router.get("/invoice-adjustment-requests")
def list_invoice_adjustment_requests(
    response: Response,
    request_status: RequestStatus | None = Query(default=None, alias="status"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    query = db.query(InvoiceAdjustmentRequest).options(
        joinedload(InvoiceAdjustmentRequest.invoice),
        joinedload(InvoiceAdjustmentRequest.requested_by),
        joinedload(InvoiceAdjustmentRequest.approved_by),
    )
    if normalize_role(current_user.role) == "cashier":
        query = query.filter(
            InvoiceAdjustmentRequest.requested_by_user_id == current_user.id
        )
    if request_status and request_status != "all":
        query = query.filter(InvoiceAdjustmentRequest.status == request_status)

    total = query.count()
    rows = query.order_by(InvoiceAdjustmentRequest.id.desc()).offset(offset).limit(limit).all()
    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Page-Size"] = str(limit)
    response.headers["X-Offset"] = str(offset)
    return [_serialize_request(row) for row in rows]


@router.post(
    "/invoices/{invoice_id}/adjustment-requests",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_adjustment_request)]
)
def create_invoice_adjustment_request(
    invoice_id: int,
    payload: AdjustmentRequestCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner_write),
):
    ensure_page_access(current_user, "/cashier")
    # Lock the invoice row for the duration of the pending check + insert.
    # The check alone is read-then-write: two concurrent requests both saw
    # "no pending" and both inserted. The lock serialises them on PostgreSQL
    # (the unique partial index remains the database-level fix, deferred).
    invoice_query = db.query(Invoice).filter(Invoice.id == invoice_id)
    if supports_row_lock(db):
        invoice_query = invoice_query.with_for_update()
    invoice = invoice_query.first()
    if invoice is None:
        raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")
    if _month_is_locked(db, invoice):
        raise HTTPException(
            status_code=400,
            detail="الشهر مقفل. أعد فتحه قبل طلب تعديل الفاتورة.",
        )
    _assert_invoice_shift_not_settled(db, invoice)
    if not _request_is_within_edit_window(invoice):
        raise HTTPException(
            status_code=400,
            detail="لا يمكن تعديل الفاتورة بعد مرور أكثر من ساعة على إصدارها",
        )

    pending = (
        db.query(InvoiceAdjustmentRequest)
        .filter(
            InvoiceAdjustmentRequest.invoice_id == invoice.id,
            InvoiceAdjustmentRequest.status == "pending",
        )
        .first()
    )
    if pending is not None:
        raise HTTPException(
            status_code=409,
            detail="يوجد طلب تعديل قيد المراجعة لهذه الفاتورة",
        )

    normalized_values, old_values = _validate_requested_change(
        db,
        invoice,
        payload.request_type,
        payload.requested_values,
    )
    row = InvoiceAdjustmentRequest(
        invoice_id=invoice.id,
        requested_by_user_id=current_user.id,
        request_type=payload.request_type,
        reason=payload.reason.strip(),
        notes=payload.notes.strip() if payload.notes else None,
        old_values=old_values,
        requested_values=normalized_values,
        status="pending",
    )
    db.add(row)
    db.flush()

    recipients = db.query(User).filter(User.role.in_(["owner", "admin", "manager"])).all()
    for recipient in recipients:
        db.add(
            Notification(
                user_id=recipient.id,
                user_role=recipient.role,
                title="طلب تعديل فاتورة",
                message=f"فاتورة {invoice.invoice_no} تنتظر مراجعة التعديل",
            )
        )

    create_audit_log(
        db,
        action="INVOICE_ADJUSTMENT_REQUESTED",
        entity_name="invoice_adjustment_request",
        entity_id=str(row.id),
        user_id=current_user.id,
        user_name=current_user.full_name or current_user.username,
        old_values=old_values,
        new_values=normalized_values,
        commit=False,
    )
    db.commit()
    db.refresh(row)
    return _serialize_request(row)


def _decide_request(
    request_id: int,
    decision: AdjustmentDecision,
    reviewer: User,
    db: Session,
    approved: bool,
) -> dict[str, Any]:
    row = (
        db.query(InvoiceAdjustmentRequest)
        .options(
            joinedload(InvoiceAdjustmentRequest.invoice),
            joinedload(InvoiceAdjustmentRequest.requested_by),
            joinedload(InvoiceAdjustmentRequest.approved_by),
        )
        .filter(InvoiceAdjustmentRequest.id == request_id)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="طلب تعديل الفاتورة غير موجود")
    if row.status != "pending":
        raise HTTPException(status_code=409, detail="تمت مراجعة الطلب مسبقًا")
    if row.requested_by_user_id == reviewer.id:
        raise HTTPException(status_code=403, detail="لا يمكن مراجعة الطلب الذي أنشأه المستخدم نفسه")

    claimed = (
        db.query(InvoiceAdjustmentRequest)
        .filter(
            InvoiceAdjustmentRequest.id == request_id,
            InvoiceAdjustmentRequest.status == "pending",
        )
        .update(
            {InvoiceAdjustmentRequest.status: "processing"},
            synchronize_session=False,
        )
    )
    if claimed != 1:
        db.rollback()
        raise HTTPException(status_code=409, detail="تمت مراجعة الطلب مسبقًا")
    row.status = "processing"

    if approved:
        if _month_is_locked(db, row.invoice):
            db.rollback()
            raise HTTPException(
                status_code=400,
                detail="الشهر مقفل. أعد فتحه قبل الموافقة على تعديل الفاتورة.",
            )
        if invoice_shift_is_settled(db, row.invoice):
            db.rollback()
            raise HTTPException(
                status_code=409,
                detail="الفاتورة مرتبطة بوردية تمت تسوية درجها — لا يمكن تعديلها",
            )
        _apply_approved_request(db, row, reviewer)

    row.status = "approved" if approved else "rejected"
    row.approved_by_user_id = reviewer.id
    row.reviewed_at = datetime.now(timezone.utc)
    row.decision_note = decision.manager_note.strip() if decision.manager_note else None
    db.add(row)

    db.add(
        Notification(
            user_id=row.requested_by_user_id,
            user_role=row.requested_by.role if row.requested_by else None,
            title="تمت مراجعة طلب تعديل الفاتورة",
            message=f"طلب تعديل الفاتورة {row.invoice.invoice_no if row.invoice else row.invoice_id} تم {row.status}",
        )
    )
    create_audit_log(
        db,
        action=(
            "INVOICE_ADJUSTMENT_APPROVED"
            if approved
            else "INVOICE_ADJUSTMENT_REJECTED"
        ),
        entity_name="invoice_adjustment_request",
        entity_id=str(row.id),
        user_id=reviewer.id,
        user_name=reviewer.full_name or reviewer.username,
        new_values={"status": row.status, "decision_note": row.decision_note},
        commit=False,
    )
    record_approval_event(
        db,
        kind="adjustments",
        source_id=row.id,
        action="approve" if approved else "reject",
        from_status="pending",
        to_status=row.status,
        actor_id=reviewer.id,
        note=row.decision_note,
    )
    db.commit()
    db.refresh(row)
    return _serialize_request(row)


@router.post("/invoice-adjustment-requests/{request_id}/approve")
def approve_invoice_adjustment_request(
    request_id: int,
    payload: AdjustmentDecision,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_adjustment_reviewer),
):
    return _decide_request(request_id, payload, current_user, db, approved=True)


@router.post("/invoice-adjustment-requests/{request_id}/reject")
def reject_invoice_adjustment_request(
    request_id: int,
    payload: AdjustmentDecision,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_adjustment_reviewer),
):
    return _decide_request(request_id, payload, current_user, db, approved=False)
