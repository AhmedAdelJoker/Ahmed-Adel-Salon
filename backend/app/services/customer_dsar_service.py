"""Customer DSAR (data-subject access / erasure) helpers.

DSAR = data-subject access request. Two manual owner/admin operations are
supported:

* :func:`build_customer_export` -- a JSON snapshot of the customer's profile
  and every linked record (public account, appointments, sessions, invoices +
  payments, cash movements, loyalty ledger, reviews, waitlist / walk-in
  entries, cancellation logs).
* :func:`anonymize_customer` -- irreversibly scrubs the PII columns of the
  customer row and disables the public member account, while leaving the
  financial records (invoices, invoice payments, cash transactions, payroll,
  expenses) and their customer_id references untouched.

There is no migration-backed ``anonymized_at`` column, so erasure is
recognised by its own output (see :func:`is_anonymized`): the reserved phone
placeholder plus the anonymized name.
"""
from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core.clock import utc_now
from app.models.appointment import Appointment
from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer, normalize_phone
from app.models.customer_cancellation_log import CustomerCancellationLog
from app.models.invoice import Invoice
from app.models.invoice_payment import InvoicePayment
from app.models.loyalty_ledger import LoyaltyLedgerEntry
from app.models.member_account import MemberAccount
from app.models.review import Review
from app.models.service_session import ServiceSession
from app.models.waitlist_entry import WaitlistEntry
from app.models.walk_in_queue import WalkInQueue
from app.services.customer_archive_service import PHONE_PLACEHOLDER

# ActivityLog action names. Keeping them in one place lets the audit page and
# the DSAR runbook refer to the same vocabulary.
DSAR_EXPORT_ACTION = "dsar_export"
DSAR_ERASE_ACTION = "dsar_erase"

# Tombstone written into the customer row. `is_anonymized` matches on both
# values, so a walk-in customer that legitimately carries the phone
# placeholder is never mistaken for an erased one.
ANONYMIZED_FIRST_NAME = "عميل محذوف"
ANONYMIZED_LAST_NAME = ""

# Placeholder for the erased member account. `verify_password` treats a
# malformed hash as a failed verification (never a 500), and the account is
# also disabled, so the old credential can never be used again.
ERASED_PASSWORD_HASH = "!dsar-erased"

# Free-text / contact columns on Customer that must be cleared. Some of these
# (address, national_id, ...) do not exist on today's model; `hasattr` keeps
# this forward compatible if a PII column is added later without touching the
# DSAR code again.
CUSTOMER_PII_CLEAR_FIELDS = (
    "second_phone",
    "email",
    "notes",
    "archive_reason",
    "address",
    "detailed_address",
    "national_id",
    "birth_date",
    "whatsapp",
)

_CUSTOMER_PROFILE_FIELDS = (
    "customer_id",
    "first_name",
    "last_name",
    "phone",
    "phone_norm",
    "second_phone",
    "email",
    "notes",
    "address",
    "loyalty_points",
    "lifetime_spend",
    "visits_count",
    "current_tier",
    "cancellation_count",
    "created_at",
    "updated_at",
    "is_deleted",
    "deleted_at",
    "archive_reason",
)


def _value(value):
    """JSON-safe scalar: money stays exact (string), dates stay ISO."""
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    return value


def _record(obj, fields) -> dict:
    return {field: _value(getattr(obj, field, None)) for field in fields}


def is_anonymized(customer: Customer) -> bool:
    """True when this row already went through DSAR erasure."""
    return (
        str(customer.first_name or "") == ANONYMIZED_FIRST_NAME
        and normalize_phone(customer.phone) == PHONE_PLACEHOLDER
    )


def member_account_for(db: Session, customer_id: int) -> MemberAccount | None:
    return (
        db.query(MemberAccount)
        .filter(MemberAccount.customer_id == customer_id)
        .first()
    )


# ---------------------------------------------------------------------------
# Export (access request)
# ---------------------------------------------------------------------------

def build_customer_export(db: Session, customer: Customer) -> dict:
    """Full JSON export of the customer's personal data and linked records.

    Financial rows are exported as summaries (ids, amounts, references), not
    as full documents: the purpose is to tell the subject what is held about
    them, while the invoice itself stays the immutable accounting record.
    """
    customer_id = customer.customer_id

    account = member_account_for(db, customer_id)

    appointments = (
        db.query(Appointment)
        .filter(Appointment.customer_id == customer_id)
        .order_by(Appointment.appointment_date.desc(), Appointment.id.desc())
        .all()
    )
    sessions = (
        db.query(ServiceSession)
        .filter(ServiceSession.customer_id == customer_id)
        .order_by(ServiceSession.id.desc())
        .all()
    )
    invoices = (
        db.query(Invoice)
        .filter(Invoice.customer_id == customer_id)
        .order_by(Invoice.id.desc())
        .all()
    )
    invoice_ids = [invoice.id for invoice in invoices]
    payments = (
        db.query(InvoicePayment)
        .filter(InvoicePayment.invoice_id.in_(invoice_ids))
        .order_by(InvoicePayment.id.desc())
        .all()
        if invoice_ids
        else []
    )
    cash_transactions = (
        db.query(CashTransaction)
        .filter(CashTransaction.customer_id == customer_id)
        .order_by(CashTransaction.id.desc())
        .all()
    )
    loyalty_entries = (
        db.query(LoyaltyLedgerEntry)
        .filter(LoyaltyLedgerEntry.customer_id == customer_id)
        .order_by(LoyaltyLedgerEntry.id.desc())
        .all()
    )
    reviews = (
        db.query(Review)
        .filter(Review.customer_id == customer_id)
        .order_by(Review.id.desc())
        .all()
    )
    waitlist_entries = (
        db.query(WaitlistEntry)
        .filter(WaitlistEntry.customer_id == customer_id)
        .order_by(WaitlistEntry.id.desc())
        .all()
    )
    walk_in_entries = (
        db.query(WalkInQueue)
        .filter(WalkInQueue.customer_id == customer_id)
        .order_by(WalkInQueue.id.desc())
        .all()
    )
    cancellation_logs = (
        db.query(CustomerCancellationLog)
        .filter(CustomerCancellationLog.customer_id == customer_id)
        .order_by(CustomerCancellationLog.id.desc())
        .all()
    )

    payments_by_invoice: dict[int, list] = {}
    for payment in payments:
        payments_by_invoice.setdefault(payment.invoice_id, []).append(
            _record(
                payment,
                (
                    "id",
                    "payment_method",
                    "amount",
                    "reference_no",
                    "received_at",
                ),
            )
        )

    payload = {
        "schema": "customer-dsar/v1",
        "generated_at": utc_now().isoformat(),
        "customer": _record(customer, _CUSTOMER_PROFILE_FIELDS),
        "member_account": (
            _record(
                account,
                ("id", "is_active", "token_version", "last_login_at", "created_at", "updated_at"),
            )
            if account is not None
            else None
        ),
        "appointments": [
            _record(
                row,
                (
                    "id",
                    "appointment_date",
                    "appointment_time",
                    "status",
                    "barber_id",
                    "booking_source",
                    "total_estimated_price",
                    "notes",
                    "cancellation_reason",
                    "created_at",
                ),
            )
            for row in appointments
        ],
        "service_sessions": [
            _record(
                row,
                (
                    "id",
                    "appointment_id",
                    "barber_id",
                    "status",
                    "total_price",
                    "notes",
                    "created_at",
                ),
            )
            for row in sessions
        ],
        "invoices": [
            {
                **_record(
                    invoice,
                    (
                        "id",
                        "invoice_no",
                        "appointment_id",
                        "payment_method",
                        "subtotal_amount",
                        "discount_amount",
                        "tax_amount",
                        "total_amount",
                        "is_voided",
                        "is_draft",
                        "created_at",
                    ),
                ),
                "payments": payments_by_invoice.get(invoice.id, []),
            }
            for invoice in invoices
        ],
        "cash_transactions": [
            _record(
                row,
                (
                    "id",
                    "transaction_no",
                    "direction",
                    "type",
                    "amount",
                    "payment_method",
                    "reference_type",
                    "reference_id",
                    "is_voided",
                    "transaction_date",
                ),
            )
            for row in cash_transactions
        ],
        "loyalty_ledger": [
            _record(
                row,
                ("id", "entry_type", "points", "balance_after", "note", "invoice_id", "created_at"),
            )
            for row in loyalty_entries
        ],
        "reviews": [
            _record(
                row,
                ("id", "appointment_id", "rating", "comment", "customer_name_snapshot", "is_public", "created_at"),
            )
            for row in reviews
        ],
        "waitlist_entries": [
            _record(
                row,
                (
                    "id",
                    "preferred_date",
                    "preferred_time_start",
                    "preferred_time_end",
                    "status",
                    "notes",
                    "created_at",
                ),
            )
            for row in waitlist_entries
        ],
        "walk_in_entries": [
            _record(row, ("id", "ticket_no", "status", "queue_note", "arrived_at"))
            for row in walk_in_entries
        ],
        "cancellation_logs": [
            _record(row, ("id", "appointment_id", "cancellation_date", "reason"))
            for row in cancellation_logs
        ],
    }
    payload["counts"] = {
        key: len(payload[key])
        for key in (
            "appointments",
            "service_sessions",
            "invoices",
            "cash_transactions",
            "loyalty_ledger",
            "reviews",
            "waitlist_entries",
            "walk_in_entries",
            "cancellation_logs",
        )
    }
    return payload


# ---------------------------------------------------------------------------
# Erasure (right to be forgotten)
# ---------------------------------------------------------------------------

def anonymize_customer(db: Session, customer: Customer) -> dict:
    """Scrub Customer PII and disable the public account.

    Financial records are deliberately untouched: invoices, invoice payments
    and cash transactions keep pointing at ``customer_id`` so the books still
    reconcile after the identity is gone.

    ``PHONE_PLACEHOLDER`` ('0000000000') is the one non-empty value the partial
    unique index ``uq_customers_phone_norm_active`` exempts, so any number of
    erased rows can carry it without tripping the index (same reservation the
    walk-in flow relies on).
    """
    customer.first_name = ANONYMIZED_FIRST_NAME
    customer.last_name = ANONYMIZED_LAST_NAME
    customer.phone = PHONE_PLACEHOLDER
    customer.phone_norm = PHONE_PLACEHOLDER

    cleared: list[str] = []
    for field in CUSTOMER_PII_CLEAR_FIELDS:
        if hasattr(customer, field):
            setattr(customer, field, None)
            cleared.append(field)
    # Derived normalized second phone (kept out of the list above because the
    # ORM listener owns it when `second_phone` changes).
    if hasattr(customer, "second_phone_norm"):
        customer.second_phone_norm = None

    account = member_account_for(db, customer.customer_id)
    account_disabled = False
    if account is not None:
        account.is_active = False
        account.token_version = int(account.token_version or 0) + 1
        account.password_hash = ERASED_PASSWORD_HASH
        account.last_login_at = None
        db.add(account)
        account_disabled = True

    db.add(customer)
    return {
        "customer_id": customer.customer_id,
        "member_account_disabled": account_disabled,
        "cleared_fields": cleared,
    }
