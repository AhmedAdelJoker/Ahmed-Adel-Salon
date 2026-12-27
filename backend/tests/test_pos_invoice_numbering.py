"""Invoice numbering: the daily counter is the source of truth (POS-24).

The helper used to scan every invoice of the day on each sale to reconcile the
counter. These tests pin the numbering behaviour that must not change -- the
first number of a day continues after existing invoices, and malformed rows do
not stop it -- plus the fix itself: once the counter row exists, the invoice
table is not read at all.
"""
from decimal import Decimal

from app.core.clock import salon_now
from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.invoice_counter import InvoiceCounter
from app.services import invoice_number_service


def _prefix() -> str:
    return f"INV-{salon_now().date():%Y%m%d}"


def _seed_invoice(db_session, invoice_no: str) -> None:
    _seed_invoice.phone_seq += 1
    customer = Customer(
        first_name="Test",
        last_name="Counter",
        phone=f"0100000{_seed_invoice.phone_seq:04d}",
    )
    db_session.add(customer)
    db_session.flush()
    db_session.add(
        Invoice(
            invoice_no=invoice_no,
            customer_id=customer.customer_id,
            payment_method="cash",
            subtotal_amount=Decimal("10"),
            total_amount=Decimal("10"),
        )
    )
    db_session.commit()


_seed_invoice.phone_seq = 0


def test_first_number_of_the_day_continues_after_existing_invoices(db_session):
    _seed_invoice(db_session, f"{_prefix()}-0007")

    assert invoice_number_service.generate_invoice_no(db_session) == f"{_prefix()}-0008"
    db_session.commit()


def test_malformed_suffixes_do_not_stop_the_seed(db_session):
    _seed_invoice(db_session, f"{_prefix()}-0003")
    _seed_invoice(db_session, f"{_prefix()}-manual")

    assert invoice_number_service.generate_invoice_no(db_session) == f"{_prefix()}-0004"
    db_session.commit()


def test_existing_counter_is_used_without_scanning_invoices(db_session, monkeypatch):
    db_session.add(InvoiceCounter(counter_date=salon_now().date(), last_number=41))
    db_session.commit()

    def _fail(*args, **kwargs):
        raise AssertionError(
            "the invoice table must not be scanned once the counter exists"
        )

    monkeypatch.setattr(invoice_number_service, "_last_existing_number", _fail)

    assert invoice_number_service.generate_invoice_no(db_session) == f"{_prefix()}-0042"
    db_session.commit()


def test_successive_numbers_come_from_the_counter(db_session):
    first = invoice_number_service.generate_invoice_no(db_session)
    db_session.commit()
    second = invoice_number_service.generate_invoice_no(db_session)
    db_session.commit()

    assert first == f"{_prefix()}-0001"
    assert second == f"{_prefix()}-0002"
