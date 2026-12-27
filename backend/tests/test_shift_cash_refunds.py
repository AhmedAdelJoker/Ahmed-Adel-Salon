"""The expected drawer must count cash refunds.

The invoice keeps its original payment rows after an approved partial
return (the customer did hand the money over), so the refund exists only
as an `invoice_return` cash movement. Without subtracting it the shift
closes "short" by the refunded amount on every return.
"""

from datetime import datetime
from decimal import Decimal

from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.invoice_payment import InvoicePayment
from app.models.pos_shift import PosShift
from app.services.pos_shift_service import shift_window_totals, shift_window_totals_batch
from tests.helpers import make_user


def _seed(db_session):
    user = make_user(db_session, username="refund_cashier", role="cashier")
    customer = Customer(first_name="Refund", last_name="Tester", phone="01055550001")
    shift = PosShift(user_id=user.id, status="open", opening_cash=Decimal("100"))
    db_session.add_all([customer, shift])
    db_session.commit()
    db_session.refresh(customer)
    db_session.refresh(shift)

    midday = datetime(2026, 11, 10, 12)
    invoice = Invoice(
        invoice_no="INV-REFUND-1",
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal("200"),
        total_amount=Decimal("200"),
        created_by_user_id=user.id,
        shift_id=shift.id,
        created_at=midday,
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    db_session.add(
        InvoicePayment(
            invoice_id=invoice.id,
            payment_method="cash",
            amount=Decimal("200"),
            shift_id=shift.id,
            received_at=midday,
        )
    )

    # One cash refund (touches the drawer) and one card refund (does not).
    db_session.add_all(
        [
            CashTransaction(
                direction="out",
                amount=Decimal("50"),
                type="invoice_return",
                payment_method="cash",
                reference_no="REFUND-CASH-1",
                shift_id=shift.id,
                created_by_user_id=user.id,
                user_id=user.id,
                reference_type="invoice",
                reference_id=invoice.id,
                transaction_date=midday,
            ),
            CashTransaction(
                direction="out",
                amount=Decimal("20"),
                type="invoice_return",
                payment_method="card",
                reference_no="REFUND-CARD-1",
                shift_id=shift.id,
                created_by_user_id=user.id,
                user_id=user.id,
                reference_type="invoice",
                reference_id=invoice.id,
                transaction_date=midday,
            ),
        ]
    )
    db_session.commit()
    return user, shift


def test_expected_cash_subtracts_cash_refund_only(db_session):
    user, shift = _seed(db_session)
    start = datetime(2026, 11, 10, 10)
    end = datetime(2026, 11, 10, 22)

    totals = shift_window_totals(
        db_session,
        user_id=user.id,
        start=start,
        end=end,
        opening_cash=shift.opening_cash,
        shift_id=shift.id,
    )

    assert totals["cash_sales"] == Decimal("200.00")
    assert totals["cash_refunds"] == Decimal("50")
    # 100 opening + 200 cash sales - 50 cash refund; the 20 card refund
    # never touched the drawer.
    assert totals["expected_closing_cash"] == Decimal("250.00")


def test_batch_matches_single_with_refunds(db_session):
    user, shift = _seed(db_session)
    start = datetime(2026, 11, 10, 10)
    end = datetime(2026, 11, 10, 22)

    single = shift_window_totals(
        db_session,
        user_id=user.id,
        start=start,
        end=end,
        opening_cash=shift.opening_cash,
        shift_id=shift.id,
    )
    batch = shift_window_totals_batch(
        db_session,
        [
            {
                "user_id": user.id,
                "start": start,
                "end": end,
                "shift_id": shift.id,
                "opening_cash": shift.opening_cash,
            }
        ],
    )[0]

    for key in ("cash_refunds", "expected_closing_cash", "cash_sales"):
        assert batch[key] == single[key], key


def test_refund_outside_window_is_ignored(db_session):
    user, shift = _seed(db_session)

    totals = shift_window_totals(
        db_session,
        user_id=user.id,
        start=datetime(2026, 11, 11, 10),
        end=datetime(2026, 11, 11, 22),
        opening_cash=Decimal("0"),
        shift_id=shift.id,
    )

    assert totals["cash_refunds"] == 0
