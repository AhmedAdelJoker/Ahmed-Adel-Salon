"""Shared helpers for archiving and permanently deleting customers.

Kept outside the endpoint module so the HTTP layer stays about routing and
the "what keeps this customer alive" knowledge is one importable place.
"""
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.appointment import Appointment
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
