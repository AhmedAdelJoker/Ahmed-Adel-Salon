"""Month-closure checks must use the salon's month, not the UTC month.

`invoices.created_at` is stored in UTC. Cairo is UTC+2/+3, so a sale at
00:30 on the first day of the salon month still carries the previous UTC
month. Comparing the raw stamp to `month_closures` either lets an edit of
a sealed month through or refuses a legal edit (INV-02/APPR-04).
"""

from datetime import datetime
from decimal import Decimal

from app.core.clock import salon_to_utc_naive
from app.models.customer import Customer
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.invoice import Invoice
from app.models.month_closure import MonthClosure
from tests.helpers import auth_headers, make_user

# Salon wall-clock instants that fall in the previous UTC month.
NOV_FIRST_0030 = datetime(2026, 11, 1, 0, 30)
DEC_FIRST_0030 = datetime(2026, 12, 1, 0, 30)
MID_NOV = datetime(2026, 11, 15, 12, 0)


def _closure(db_session, year: int, month: int, user_id: int) -> None:
    db_session.add(
        MonthClosure(
            year=year,
            month=month,
            closed_at=datetime(2026, 12, 15, 12, 0),
            closed_by_user_id=user_id,
            invoice_count=0,
            total_amount=Decimal("0"),
        )
    )
    db_session.commit()


def _invoice(
    db_session,
    no: str,
    created_at_salon: datetime,
    subtotal: Decimal = Decimal("100"),
) -> Invoice:
    customer = Customer(first_name="قفل", last_name="شهر", phone=f"0109900{no[-4:]}")
    db_session.add(customer)
    db_session.flush()
    invoice = Invoice(
        invoice_no=no,
        customer_id=customer.customer_id,
        subtotal_amount=subtotal,
        total_amount=subtotal,
        created_at=salon_to_utc_naive(created_at_salon),
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def _create_adjustment(client, headers, invoice_id: int):
    return client.post(
        f"/api/v1/invoices/{invoice_id}/adjustment-requests",
        headers=headers,
        json={
            "request_type": "discount",
            "reason": "خصم اختبار",
            "requested_values": {"new_value": 10},
        },
    )


def test_adjustment_refuses_the_sealed_salon_month(client, db_session, monkeypatch):
    cashier = make_user(db_session, username="tz_cashier", role="cashier")
    owner = make_user(db_session, username="tz_owner", role="owner")
    invoice = _invoice(db_session, "INV-TZ-0001", NOV_FIRST_0030)
    _closure(db_session, 2026, 11, owner.id)

    # Isolate the month check from the one-hour edit window.
    monkeypatch.setattr(
        "app.api.v1.endpoints.invoice_adjustment_requests._request_is_within_edit_window",
        lambda _invoice: True,
    )

    response = _create_adjustment(
        client, auth_headers(client, username="tz_cashier"), invoice.id
    )

    assert response.status_code == 400, response.text
    assert "الشهر مقفل" in response.json()["detail"]


def test_adjustment_allows_a_salon_month_that_is_still_open(client, db_session, monkeypatch):
    make_user(db_session, username="tz_cashier2", role="cashier")
    owner = make_user(db_session, username="tz_owner2", role="owner")
    # 00:30 on Dec 1 (salon) is still Nov 30 in UTC; November is sealed but
    # the invoice belongs to December, which is open.
    invoice = _invoice(db_session, "INV-TZ-0002", DEC_FIRST_0030)
    _closure(db_session, 2026, 11, owner.id)

    monkeypatch.setattr(
        "app.api.v1.endpoints.invoice_adjustment_requests._request_is_within_edit_window",
        lambda _invoice: True,
    )

    response = _create_adjustment(
        client, auth_headers(client, username="tz_cashier2"), invoice.id
    )

    assert response.status_code == 201, response.text


def test_discount_approval_refuses_a_sealed_month(client, db_session):
    owner = make_user(db_session, username="tz_disc_owner", role="owner")
    cashier = make_user(db_session, username="tz_disc_cashier", role="cashier")
    invoice = _invoice(db_session, "INV-TZ-0003", MID_NOV, subtotal=Decimal("200"))
    _closure(db_session, 2026, 11, owner.id)
    request_row = DiscountApprovalRequest(
        invoice_id=invoice.id,
        requested_by_user_id=cashier.id,
        requested_discount_amount=Decimal("20"),
        status="pending",
    )
    db_session.add(request_row)
    db_session.commit()
    db_session.refresh(request_row)

    response = client.post(
        f"/api/v1/discount-approvals/{request_row.id}/approve",
        json={"decision_note": "ok"},
        headers=auth_headers(client, username="tz_disc_owner"),
    )

    assert response.status_code == 409, response.text
    assert "مقفل" in response.json()["detail"]


def test_discount_approval_refuses_more_than_the_subtotal(client, db_session):
    make_user(db_session, username="tz_big_owner", role="owner")
    cashier = make_user(db_session, username="tz_big_cashier", role="cashier")
    invoice = _invoice(db_session, "INV-TZ-0004", MID_NOV, subtotal=Decimal("100"))
    request_row = DiscountApprovalRequest(
        invoice_id=invoice.id,
        requested_by_user_id=cashier.id,
        requested_discount_amount=Decimal("150"),
        status="pending",
    )
    db_session.add(request_row)
    db_session.commit()
    db_session.refresh(request_row)

    response = client.post(
        f"/api/v1/discount-approvals/{request_row.id}/approve",
        json={"decision_note": "ok"},
        headers=auth_headers(client, username="tz_big_owner"),
    )

    assert response.status_code == 400, response.text
    db_session.expire_all()
    row = db_session.query(DiscountApprovalRequest).filter_by(id=request_row.id).one()
    assert row.status == "pending"
    assert Decimal(str(db_session.get(Invoice, invoice.id).discount_amount or 0)) == 0
