"""Guards around invoice adjustment requests and the shared Walk-in row.

Covers the audit items that need no schema change:
* INV-06: no adjustment request on a voided or draft invoice (create + apply).
* INV-12: a second partial return cannot exceed the remaining quantity at
  approval time (the request-time check is only advisory).
* INV-22: role comparison is normalised, so "CASHIER" is scoped like "cashier".
* CUST-32: a new draft never reuses an archived Walk-in customer.
"""

from datetime import datetime
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.invoice_payment import InvoicePayment
from app.models.product import Product
from tests.helpers import auth_headers, make_user


def _invoice(
    db_session,
    user_id,
    *,
    suffix="1",
    is_voided=False,
    is_draft=False,
    subtotal="100.00",
):
    customer = Customer(
        first_name=f"Adj{suffix}", last_name="Tester", phone=f"0100000{int(suffix):04d}"
    )
    db_session.add(customer)
    db_session.flush()
    invoice = Invoice(
        invoice_no=f"INV-ADJ-{suffix}",
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal(subtotal),
        discount_amount=Decimal("0.00"),
        total_amount=Decimal(subtotal),
        created_by_user_id=user_id,
        created_at=datetime.now(),
        is_voided=is_voided,
        is_draft=is_draft,
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def test_adjustment_request_rejected_for_voided_and_draft_invoices(client, db_session):
    cashier = make_user(db_session, username="adj_cashier", role="cashier")
    headers = auth_headers(client, username="adj_cashier")
    voided = _invoice(db_session, cashier.id, suffix="1", is_voided=True)
    draft = _invoice(db_session, cashier.id, suffix="2", is_draft=True)

    for invoice in (voided, draft):
        for request_type, requested_values in (
            ("discount", {"new_value": "10"}),
            ("payment_method", {"new_value": "card"}),
            ("void", {}),
        ):
            resp = client.post(
                f"/api/v1/invoices/{invoice.id}/adjustment-requests",
                json={
                    "request_type": request_type,
                    "reason": "محاولة تعديل غير مسموحة",
                    "requested_values": requested_values,
                },
                headers=headers,
            )
            assert resp.status_code == 400, (invoice.id, request_type, resp.text)


def test_approval_rechecks_voided_invoice(client, db_session):
    cashier = make_user(db_session, username="adj_cashier", role="cashier")
    make_user(
        db_session, username="adj_manager", password="Manager123", role="manager"
    )
    invoice = _invoice(db_session, cashier.id)

    created = client.post(
        f"/api/v1/invoices/{invoice.id}/adjustment-requests",
        json={
            "request_type": "discount",
            "reason": "خصم معتمد",
            "requested_values": {"new_value": "10"},
        },
        headers=auth_headers(client, username="adj_cashier"),
    )
    assert created.status_code == 201, created.text
    request_id = created.json()["id"]

    # The invoice is voided after the request exists: approval must refuse
    # instead of applying a discount to a cancelled sale.
    invoice.is_voided = True
    db_session.commit()

    approved = client.post(
        f"/api/v1/invoice-adjustment-requests/{request_id}/approve",
        json={},
        headers=auth_headers(
            client, username="adj_manager", password="Manager123"
        ),
    )
    assert approved.status_code == 400, approved.text
    db_session.expire_all()
    stored = db_session.query(Invoice).filter(Invoice.id == invoice.id).one()
    assert Decimal(str(stored.discount_amount)) == Decimal("0.00")


def _seed_sale(db_session):
    customer = Customer(first_name="Part", last_name="Tester", phone="01077770000")
    product = Product(
        name="Returnable", quantity=Decimal("10"), sell_price=Decimal("50")
    )
    db_session.add_all([customer, product])
    db_session.commit()
    db_session.refresh(customer)
    db_session.refresh(product)
    return customer, product


def test_second_partial_return_is_capped_at_approval(client, db_session):
    cashier = make_user(db_session, username="part_cashier", role="cashier")
    manager = make_user(
        db_session, username="part_manager", password="Manager123", role="manager"
    )
    customer, product = _seed_sale(db_session)
    cashier_headers = auth_headers(client, username="part_cashier")

    sale = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [
                {
                    "item_type": "product",
                    "product_id": product.id,
                    "quantity": 2,
                    "unit_price": "50",
                }
            ],
        },
        headers=cashier_headers,
    )
    assert sale.status_code == 200, sale.text
    invoice_id = sale.json()["id"]
    item_id = sale.json()["items"][0]["id"]

    from app.models.pos_shift import PosShift

    db_session.add(
        PosShift(user_id=manager.id, status="open", opening_cash=Decimal("0"))
    )
    db_session.commit()

    first = client.post(
        f"/api/v1/invoices/{invoice_id}/adjustment-requests",
        json={
            "request_type": "partial_return",
            "reason": "إرجاع أول",
            "requested_values": {
                "lines": [{"invoice_item_id": item_id, "quantity": 1}]
            },
        },
        headers=cashier_headers,
    )
    assert first.status_code == 201, first.text

    # INV-12: a second pending request for the same invoice is now rejected
    # by the database itself (partial unique index), not just by the endpoint.
    duplicate = InvoiceAdjustmentRequest(
        invoice_id=invoice_id,
        requested_by_user_id=cashier.id,
        request_type="partial_return",
        reason="إرجاع مكرر",
        requested_values={"lines": [{"invoice_item_id": item_id, "quantity": 1}]},
        status="pending",
    )
    db_session.add(duplicate)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    approved_first = client.post(
        f"/api/v1/invoice-adjustment-requests/{first.json()['id']}/approve",
        json={},
        headers=auth_headers(client, username="part_manager", password="Manager123"),
    )
    assert approved_first.status_code == 200, approved_first.text

    # The request-time check is only advisory: a row inserted directly after
    # the first approval (skipping the endpoint) can overstate the remaining
    # quantity, and the approval-time re-check under the invoice lock must cap
    # it. This is the race the lock + index close for concurrent creates.
    second = InvoiceAdjustmentRequest(
        invoice_id=invoice_id,
        requested_by_user_id=cashier.id,
        request_type="partial_return",
        reason="إرجاع ثانٍ",
        requested_values={"lines": [{"invoice_item_id": item_id, "quantity": 2}]},
        status="pending",
    )
    db_session.add(second)
    db_session.commit()
    db_session.refresh(second)

    approved_second = client.post(
        f"/api/v1/invoice-adjustment-requests/{second.id}/approve",
        json={},
        headers=auth_headers(client, username="part_manager", password="Manager123"),
    )
    assert approved_second.status_code == 400, approved_second.text

    db_session.expire_all()
    invoice = db_session.query(Invoice).filter(Invoice.id == invoice_id).one()
    # Only one unit was returned: the second request must not scale totals again.
    assert Decimal(str(invoice.subtotal_amount)) == Decimal("50.00")


def test_uppercase_cashier_role_is_scoped_to_own_requests(client, db_session):
    own = make_user(db_session, username="upper_a", role="CASHIER")
    other = make_user(db_session, username="upper_b", role="cashier")
    invoice_a = _invoice(db_session, own.id, suffix="11")
    invoice_b = _invoice(db_session, other.id, suffix="12")
    db_session.add_all(
        [
            InvoiceAdjustmentRequest(
                invoice_id=invoice_a.id,
                requested_by_user_id=own.id,
                request_type="discount",
                reason="طلب أ",
                requested_values={"discount_amount": "5"},
                status="pending",
            ),
            InvoiceAdjustmentRequest(
                invoice_id=invoice_b.id,
                requested_by_user_id=other.id,
                request_type="discount",
                reason="طلب ب",
                requested_values={"discount_amount": "5"},
                status="pending",
            ),
        ]
    )
    db_session.commit()

    resp = client.get(
        "/api/v1/invoice-adjustment-requests",
        headers=auth_headers(client, username="upper_a"),
    )
    assert resp.status_code == 200, resp.text
    rows = resp.json()
    assert len(rows) == 1
    assert rows[0]["requested_by_user_id"] == own.id


def test_new_draft_uses_active_walk_in_not_archived(client, db_session):
    make_user(db_session)
    archived = Customer(
        first_name="Walk-in",
        last_name="Customer",
        phone="0000000000",
        is_deleted=True,
    )
    db_session.add(archived)
    db_session.commit()
    db_session.refresh(archived)

    resp = client.post(
        "/api/v1/invoices/drafts", headers=auth_headers(client)
    )
    assert resp.status_code == 200, resp.text
    customer_id = resp.json()["customer_id"]
    assert customer_id != archived.customer_id

    active = (
        db_session.query(Customer)
        .filter(Customer.first_name == "Walk-in", Customer.is_deleted.is_(False))
        .one()
    )
    assert customer_id == active.customer_id


def _sale_two_units(client, db_session, headers):
    """A 2 × 50 cash sale (total 100) plus its invoice/item ids."""
    customer, product = _seed_sale(db_session)
    sale = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [
                {
                    "item_type": "product",
                    "product_id": product.id,
                    "quantity": 2,
                    "unit_price": "50",
                }
            ],
        },
        headers=headers,
    )
    assert sale.status_code == 200, sale.text
    return sale.json()["id"], sale.json()["items"][0]["id"], product


def test_partial_return_above_refundable_balance_is_rejected_at_creation(
    client, db_session
):
    """The client cap is advisory: the endpoint must enforce it too."""
    make_user(db_session, username="cap_cashier", role="cashier")
    headers = auth_headers(client, username="cap_cashier")
    invoice_id, item_id, _ = _sale_two_units(client, db_session, headers)

    # Simulate a tender that no longer covers the invoice (e.g. a corrected
    # payment): only 30 of the 100 total was actually collected.
    payment = (
        db_session.query(InvoicePayment)
        .filter(InvoicePayment.invoice_id == invoice_id)
        .one()
    )
    payment.amount = Decimal("30.00")
    db_session.commit()

    def request(quantity: int):
        return client.post(
            f"/api/v1/invoices/{invoice_id}/adjustment-requests",
            json={
                "request_type": "partial_return",
                "reason": "محاولة إرجاع",
                "requested_values": {
                    "lines": [{"invoice_item_id": item_id, "quantity": quantity}]
                },
            },
            headers=headers,
        )

    over_amount = request(2)
    assert over_amount.status_code == 400, over_amount.text
    assert "تتجاوز" in over_amount.json()["detail"]

    over_quantity = request(3)
    assert over_quantity.status_code == 400, over_quantity.text
    assert "الكمية" in over_quantity.json()["detail"]


def test_partial_return_rechecks_refundable_balance_at_approval(
    client, db_session
):
    """A tender change between request and approval must block the refund."""
    cashier = make_user(db_session, username="recap_cashier", role="cashier")
    manager = make_user(
        db_session, username="recap_manager", password="Manager123", role="manager"
    )
    headers = auth_headers(client, username="recap_cashier")
    manager_headers = auth_headers(
        client, username="recap_manager", password="Manager123"
    )
    invoice_id, item_id, product = _sale_two_units(client, db_session, headers)

    from app.models.pos_shift import PosShift

    db_session.add(
        PosShift(user_id=manager.id, status="open", opening_cash=Decimal("0"))
    )
    db_session.commit()

    created = client.post(
        f"/api/v1/invoices/{invoice_id}/adjustment-requests",
        json={
            "request_type": "partial_return",
            "reason": "إرجاع وحدة",
            "requested_values": {
                "lines": [{"invoice_item_id": item_id, "quantity": 1}]
            },
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    request_id = created.json()["id"]

    # The tender drops to 10 after the request was accepted: the 50 refund
    # computed at approval no longer fits.
    payment = (
        db_session.query(InvoicePayment)
        .filter(InvoicePayment.invoice_id == invoice_id)
        .one()
    )
    payment.amount = Decimal("10.00")
    db_session.commit()

    rejected = client.post(
        f"/api/v1/invoice-adjustment-requests/{request_id}/approve",
        json={},
        headers=manager_headers,
    )
    assert rejected.status_code == 400, rejected.text
    assert "تتجاوز" in rejected.json()["detail"]

    db_session.expire_all()
    invoice = db_session.query(Invoice).filter(Invoice.id == invoice_id).one()
    assert Decimal(str(invoice.total_amount)) == Decimal("100.00")
    assert (
        db_session.query(InvoiceAdjustmentRequest)
        .filter(InvoiceAdjustmentRequest.id == request_id)
        .one()
        .status
        == "pending"
    )
    # No stock was restored either: the cap is checked before side effects.
    db_session.refresh(product)
    assert Decimal(str(product.quantity)) == Decimal("8")

    # Restoring the tender lets the same request pass.
    payment = (
        db_session.query(InvoicePayment)
        .filter(InvoicePayment.invoice_id == invoice_id)
        .one()
    )
    payment.amount = Decimal("100.00")
    db_session.commit()

    approved = client.post(
        f"/api/v1/invoice-adjustment-requests/{request_id}/approve",
        json={},
        headers=manager_headers,
    )
    assert approved.status_code == 200, approved.text
    db_session.expire_all()
    invoice = db_session.query(Invoice).filter(Invoice.id == invoice_id).one()
    assert Decimal(str(invoice.total_amount)) == Decimal("50.00")


def test_return_summary_reports_remaining_lines_and_refundable_balance(
    client, db_session
):
    """The partial-return dialog needs the real remaining quantity per line.

    Invoice item rows are never decremented by a return, so without this
    summary the UI would offer the original quantity again after a first
    return and let the cashier build a request the server must reject.
    """
    cashier = make_user(db_session, username="sum_cashier", role="cashier")
    manager = make_user(
        db_session, username="sum_manager", password="Manager123", role="manager"
    )
    customer, product = _seed_sale(db_session)
    headers = auth_headers(client, username="sum_cashier")

    sale = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [
                {
                    "item_type": "product",
                    "product_id": product.id,
                    "quantity": 2,
                    "unit_price": "50",
                }
            ],
        },
        headers=headers,
    )
    assert sale.status_code == 200, sale.text
    invoice_id = sale.json()["id"]
    item_id = sale.json()["items"][0]["id"]

    from app.models.pos_shift import PosShift

    db_session.add(
        PosShift(user_id=manager.id, status="open", opening_cash=Decimal("0"))
    )
    db_session.commit()

    created = client.post(
        f"/api/v1/invoices/{invoice_id}/adjustment-requests",
        json={
            "request_type": "partial_return",
            "reason": "إرجاع وحدة",
            "requested_values": {
                "lines": [{"invoice_item_id": item_id, "quantity": 1}]
            },
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    approved = client.post(
        f"/api/v1/invoice-adjustment-requests/{created.json()['id']}/approve",
        json={},
        headers=auth_headers(client, username="sum_manager", password="Manager123"),
    )
    assert approved.status_code == 200, approved.text

    summary = client.get(
        f"/api/v1/invoices/{invoice_id}/return-summary", headers=headers
    )
    assert summary.status_code == 200, summary.text
    body = summary.json()
    line = next(
        row for row in body["lines"] if row["invoice_item_id"] == item_id
    )
    assert line["quantity"] == 2
    assert line["returned_quantity"] == 1
    assert line["remaining_quantity"] == 1
    assert body["refunded_amount"] == "50.00"
    assert body["returnable_amount"] == "50.00"
    assert isinstance(body["paid_amount"], str)
    assert isinstance(line["unit_price"], str)
    # No request is pending now that the first one was approved.
    assert body["has_pending_request"] is False

    missing = client.get("/api/v1/invoices/999999/return-summary", headers=headers)
    assert missing.status_code == 404
