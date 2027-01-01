"""Code-level guards for the deferred POS database constraints (POS-16).

The database CHECK on ``invoice_payments.amount`` and the explicit
``ondelete`` for its shift reference need a migration; until that lands the
ORM validator is what keeps a negative payment row from being booked by any
Python path.
"""
from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.models.invoice_payment import InvoicePayment
from app.schemas.invoice import SplitPaymentItem


def _payment(amount) -> InvoicePayment:
    return InvoicePayment(invoice_id=1, payment_method="cash", amount=amount)


def test_invoice_payment_rejects_a_negative_amount():
    with pytest.raises(ValueError):
        _payment(Decimal("-0.01"))


def test_invoice_payment_rejects_a_non_finite_amount():
    with pytest.raises(ValueError):
        _payment(Decimal("NaN"))


def test_invoice_payment_accepts_zero_and_positive_amounts():
    assert _payment(Decimal("0.00")).amount == Decimal("0.00")
    assert _payment(Decimal("125.50")).amount == Decimal("125.50")


def test_split_payment_schema_still_rejects_negative_and_zero_legs():
    for amount in (Decimal("-1"), Decimal("0")):
        with pytest.raises(ValidationError):
            SplitPaymentItem(payment_method="cash", amount=amount)
