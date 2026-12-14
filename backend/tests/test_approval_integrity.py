"""Database-level integrity for approval requests.

The discount endpoint checked "is there a pending request for this invoice?"
and then inserted. Two concurrent requests could both pass that check. The
partial unique index closes the window, and these tests prove the database
(not the endpoint's timing) is what enforces it.
"""

from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.customer import Customer
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.invoice import Invoice
from tests.helpers import make_user


def _invoice(db_session) -> Invoice:
    customer = Customer(first_name="عميل", last_name="قيود", phone="01077777773")
    db_session.add(customer)
    db_session.flush()
    invoice = Invoice(invoice_no="INV-UNIQ-1", customer_id=customer.customer_id)
    db_session.add(invoice)
    db_session.flush()
    return invoice


def _request(invoice: Invoice, user_id: int, status: str = "pending") -> DiscountApprovalRequest:
    return DiscountApprovalRequest(
        invoice_id=invoice.id,
        requested_by_user_id=user_id,
        requested_discount_amount=Decimal("10"),
        status=status,
    )


def test_only_one_open_discount_request_per_invoice(db_session):
    user = make_user(db_session, username="uniq_cashier", role="cashier")
    invoice = _invoice(db_session)
    db_session.add(_request(invoice, user.id))
    db_session.commit()

    db_session.add(_request(invoice, user.id))
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_a_closed_request_frees_the_invoice(db_session):
    user = make_user(db_session, username="uniq_cashier", role="cashier")
    invoice = _invoice(db_session)
    first = _request(invoice, user.id)
    db_session.add(first)
    db_session.commit()

    first.status = "rejected"
    db_session.commit()

    db_session.add(_request(invoice, user.id))
    db_session.commit()

    assert (
        db_session.query(DiscountApprovalRequest)
        .filter(DiscountApprovalRequest.invoice_id == invoice.id)
        .count()
        == 2
    )
