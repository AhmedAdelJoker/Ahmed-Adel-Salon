"""Likely/Needs-Testing POS findings from AUDIT_V3.1/PAGE_AUDITS/pos.md.

POS-11 is the only backend item here: two tills creating the same brand-new
customer phone at once. The pre-check is a read followed by a write, so both
requests can miss the row and both insert; the partial unique index
`uq_customers_phone_norm_active` is the real arbiter. A deterministic race is
simulated by making the pre-check return None once (the stale read), after
which the loser must recover the winner's row instead of surfacing a 500.
"""

from app.models.customer import Customer
from app.schemas.invoice import InvoiceItemManualCreate, InvoiceManualCreate
from app.services.pos_checkout_service import PosCheckoutService


def _payload(phone: str) -> InvoiceManualCreate:
    return InvoiceManualCreate(
        customer_name="Rana Ali Hassan",
        customer_phone=phone,
        payment_method="cash",
        items=[
            InvoiceItemManualCreate(
                item_type="product", product_id=1, quantity=1, unit_price="10"
            )
        ],
    )


def test_pos11_new_customer_insert_race_reuses_the_winner_row(
    db_session, monkeypatch
):
    phone = "01099998888"
    winner = Customer(first_name="Rana", last_name="Ali Hassan", phone=phone)
    db_session.add(winner)
    db_session.commit()
    db_session.refresh(winner)

    original = PosCheckoutService._find_customer_by_phone
    calls = {"count": 0}

    def stale_then_real(db, raw_phone, folded_phone):
        calls["count"] += 1
        if calls["count"] == 1:
            # The pre-check ran before the other till committed: it sees
            # nothing, so this request proceeds to insert the same number.
            return None
        return original(db, raw_phone, folded_phone)

    monkeypatch.setattr(
        PosCheckoutService,
        "_find_customer_by_phone",
        staticmethod(stale_then_real),
    )

    resolved = PosCheckoutService.resolve_customer(db_session, _payload(phone))

    # The losing insert was rolled back to its savepoint and the committed
    # row was reused: no 500, no duplicate customer.
    assert calls["count"] == 2
    assert resolved.customer_id == winner.customer_id
    assert resolved.customer.customer_id == winner.customer_id
    assert (
        db_session.query(Customer).filter(Customer.phone == phone).count() == 1
    )
