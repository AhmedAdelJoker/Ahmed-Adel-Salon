"""Discount approval queue: status filter and relationship serialization.

The list endpoint used to issue three extra queries per row (requester,
approver, invoice) and had no status filter at all. These tests pin the
response shape the approvals UI reads and the filter it needs.
"""

from decimal import Decimal

from app.models.customer import Customer
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.invoice import Invoice
from tests.helpers import auth_headers, make_user


def _invoice(db_session, no: str = "INV-DISC-1") -> Invoice:
    customer = Customer(first_name="عميل", last_name="خصم", phone="01077777774")
    db_session.add(customer)
    db_session.flush()
    invoice = Invoice(invoice_no=no, customer_id=customer.customer_id)
    db_session.add(invoice)
    db_session.flush()
    return invoice


def test_list_filters_by_status_and_serializes_relations(client, db_session):
    make_user(db_session, username="disc_owner", role="owner")
    cashier = make_user(db_session, username="disc_cashier", role="cashier")
    invoice = _invoice(db_session)
    db_session.add_all(
        [
            DiscountApprovalRequest(
                invoice_id=invoice.id,
                requested_by_user_id=cashier.id,
                requested_discount_amount=Decimal("25"),
                status="pending",
            ),
            DiscountApprovalRequest(
                invoice_id=invoice.id,
                requested_by_user_id=cashier.id,
                requested_discount_amount=Decimal("10"),
                status="rejected",
            ),
        ]
    )
    db_session.commit()

    headers = auth_headers(client, username="disc_owner")
    response = client.get("/api/v1/discount-approvals?status=pending", headers=headers)

    assert response.status_code == 200, response.text
    body = response.json()
    assert len(body) == 1
    assert body[0]["status"] == "pending"
    assert body[0]["invoice_no"] == "INV-DISC-1"
    assert body[0]["requested_by_name"] == "disc_cashier"
    assert response.headers["x-total-count"] == "1"

    pending_id = body[0]["id"]
    approved = client.post(
        f"/api/v1/discount-approvals/{pending_id}/approve",
        json={"decision_note": "ok"},
        headers=headers,
    )
    assert approved.status_code == 200, approved.text

    detail = client.get(f"/api/v1/approvals/discounts/{pending_id}", headers=headers)
    assert detail.status_code == 200, detail.text
    timeline = detail.json()["timeline"]
    assert len(timeline) == 1
    assert timeline[0]["action"] == "approve"
    assert timeline[0]["from_status"] == "pending"
    assert timeline[0]["to_status"] == "approved"
    assert timeline[0]["actor_name"] == "disc_owner"
    assert timeline[0]["note"] == "ok"
