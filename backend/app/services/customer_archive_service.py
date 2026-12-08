"""Shared helpers for archiving and permanently deleting customers.

Kept outside the endpoint module so the HTTP layer stays about routing and
the "what keeps this customer alive" knowledge is one importable place.
"""
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models.appointment import Appointment
from app.models.customer import Customer, normalize_phone
from app.models.cash_transaction import CashTransaction
from app.models.customer_cancellation_log import CustomerCancellationLog
from app.models.invoice import Invoice
from app.models.loyalty_ledger import LoyaltyLedgerEntry
from app.models.service_session import ServiceSession
from app.models.waitlist_entry import WaitlistEntry
from app.models.walk_in_queue import WalkInQueue

# Every table that keeps a customer alive. A customer with a row in any of
# them cannot be hard-deleted, so the bulk delete has to count all eight. The
# merge endpoint repoints the same set.
RELATED_COUNT_SOURCES = (
    (Appointment, Appointment.customer_id),
    (Invoice, Invoice.customer_id),
    (ServiceSession, ServiceSession.customer_id),
    (CustomerCancellationLog, CustomerCancellationLog.customer_id),
    (WaitlistEntry, WaitlistEntry.customer_id),
    (WalkInQueue, WalkInQueue.customer_id),
    (LoyaltyLedgerEntry, LoyaltyLedgerEntry.customer_id),
    (CashTransaction, CashTransaction.customer_id),
)


def counts_by_customer(
    db: Session, model, column, customer_ids: list[int]
) -> dict[int, int]:
    """One grouped query for a whole set of customers.

    The alternative is a `count()` per customer per table, which is six times
    the number of customers. Deleting fifty customers meant three hundred round
    trips before the delete began.
    """
    if not customer_ids:
        return {}
    rows = (
        db.query(column, func.count(model.id))
        .filter(column.in_(customer_ids))
        .group_by(column)
        .all()
    )
    return {key: count for key, count in rows}


PHONE_PLACEHOLDER = "0000000000"


def normalized_customer_phone(customer) -> str:
    """Normalized phone used by the partial unique index, with legacy fallback."""
    stored = getattr(customer, "phone_norm", None)
    if stored:
        return str(stored)
    return normalize_phone(getattr(customer, "phone", None))


def customer_full_name(customer) -> str:
    return f"{customer.first_name or ''} {customer.last_name or ''}".strip()


def _phone_variants(phone, normalized_phone: str) -> set[str]:
    variants = {str(phone or ""), normalized_phone}
    if normalized_phone.startswith("0") and len(normalized_phone) > 1:
        national = normalized_phone[1:]
        variants.update({f"+20{national}", f"0020{national}", f"20{national}"})
    variants.discard("")
    return variants


def find_active_phone_conflict(
    db: Session,
    *,
    phone,
    normalized_phone: str | None = None,
    exclude_ids=(),
):
    """Return the active customer that would block restoring `phone`, if any.

    This is the user-friendly precheck for the partial unique index
    `uq_customers_phone_norm_active`: archived rows may keep a number that a
    newer active row now owns. Raw/normalized variants are checked so legacy
    rows with a null `phone_norm` (or a stored `+20...` form) are still found.
    Empty numbers and the walk-in placeholder never conflict, matching the index.
    """
    normalized = normalized_phone or normalize_phone(phone)
    if not normalized or normalized == PHONE_PLACEHOLDER:
        return None

    variants = _phone_variants(phone, normalized)
    query = db.query(Customer).filter(Customer.is_deleted == False)
    excluded = {int(customer_id) for customer_id in (exclude_ids or ())}
    if excluded:
        query = query.filter(Customer.customer_id.notin_(excluded))
    return (
        query.filter(
            or_(
                Customer.phone_norm == normalized,
                Customer.phone.in_(variants),
            )
        )
        .order_by(Customer.customer_id.asc())
        .first()
    )


def restore_phone_conflict_message(customer, conflict) -> str:
    return (
        "لا يمكن استعادة العميل — رقم الهاتف "
        f"({customer.phone}) مسجل بالفعل للعميل النشط "
        f"{customer_full_name(conflict) or 'غير معروف'} #{conflict.customer_id}."
    )
