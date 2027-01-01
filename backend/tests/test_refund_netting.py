"""Reports must net refunds out of collected cash.

A partial return pays money back without writing a negative payment row
(the tender is history), so `collected` used to exceed `revenue` and
`outstanding` was hidden by its max(0, ...) clamp.
"""

from datetime import date
from decimal import Decimal

from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.invoice_payment import InvoicePayment
from app.services.financial_summary import invoice_totals


def test_invoice_totals_net_refunds_out_of_collected(db_session):
    customer = Customer(first_name="Net", last_name="Refund", phone="01005550009")
    db_session.add(customer)
    db_session.flush()
    # Real post-return state: the invoice totals 60, the customer tendered 100
    # and 40 was handed back.
    invoice = Invoice(
        invoice_no="INV-NET-1",
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal("60"),
        total_amount=Decimal("60"),
    )
    db_session.add(invoice)
    db_session.flush()
    db_session.add(
        InvoicePayment(
            invoice_id=invoice.id,
            payment_method="cash",
            amount=Decimal("100"),
        )
    )
    db_session.add(
        CashTransaction(
            direction="out",
            amount=Decimal("40"),
            type="invoice_return",
            payment_method="cash",
            reference_no="REFUND-NET-1",
            reference_type="invoice",
            reference_id=invoice.id,
            transaction_date=datetime_now(),
        )
    )
    db_session.commit()

    totals = invoice_totals(db_session, date.today(), date.today())

    assert totals["revenue"] == Decimal("60.00")
    assert totals["refunded"] == Decimal("40.00")
    assert totals["collected"] == Decimal("60.00")
    assert totals["outstanding"] == Decimal("0.00")


def datetime_now():
    from app.core.clock import utc_now_naive

    return utc_now_naive()
