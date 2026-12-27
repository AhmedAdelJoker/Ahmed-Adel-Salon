"""POST /invoices/quote — server-priced preview with zero side effects.

The till quotes right before submitting so a price edited since the
catalogue loaded fails loudly instead of charging silently. A quote must
never create a customer, an invoice, or consume an approval token.
"""

from decimal import Decimal

from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.product import Product
from app.services.financial_policy import get_financial_policy, save_financial_policy
from tests.helpers import auth_headers, make_user
from tests.test_dashboard import _seed_customer


def _seed_product(db_session, price=50):
    product = Product(name="Serum", quantity=Decimal("10"), sell_price=Decimal(str(price)))
    db_session.add(product)
    db_session.commit()
    db_session.refresh(product)
    return product


def test_quote_uses_server_prices_not_client_prices(client, db_session):
    make_user(db_session, username="quote_cashier", role="cashier")
    customer = _seed_customer(db_session, phone="01012121212")
    product = _seed_product(db_session, price=50)

    resp = client.post(
        "/api/v1/invoices/quote",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [
                {
                    "item_type": "product",
                    "product_id": product.id,
                    "quantity": 2,
                    "unit_price": "999",
                }
            ],
        },
        headers=auth_headers(client, username="quote_cashier"),
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    # INV-14: money is a decimal string, even though these read as numbers.
    assert body["subtotal_amount"] == "100.00"
    assert body["total_amount"] == "100.00"
    assert body["lines"][0]["unit_price"] == "50.00"
    assert float(body["subtotal_amount"]) == 100
    assert float(body["total_amount"]) == 100
    assert float(body["lines"][0]["unit_price"]) == 50
    assert body["requires_approval"] is False
    # A quote is a preview: nothing was sold.
    assert db_session.query(Invoice).count() == 0


def test_quote_for_new_customer_creates_nothing(client, db_session):
    make_user(db_session, username="quote_cashier2", role="cashier")
    product = _seed_product(db_session)

    resp = client.post(
        "/api/v1/invoices/quote",
        json={
            "customer_name": "عميل جديد تمام",
            "customer_phone": "01099990000",
            "payment_method": "bank_card",
            "items": [
                {"item_type": "product", "product_id": product.id, "quantity": 1}
            ],
        },
        headers=auth_headers(client, username="quote_cashier2"),
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["customer_id"] is None
    assert body["customer_name"] == "عميل جديد تمام"
    # Rail spellings canonicalise in the quote response too.
    assert body["payment_method"] == "card"
    assert (
        db_session.query(Customer)
        .filter(Customer.phone == "01099990000")
        .count()
        == 0
    )


def test_quote_reports_approval_gate_without_enforcing_it(client, db_session):
    make_user(db_session, username="quote_cashier3", role="cashier")
    make_user(db_session, username="quote_manager", role="manager")
    customer = _seed_customer(db_session, phone="01013131313")
    product = _seed_product(db_session, price=100)
    policy = get_financial_policy(db_session)
    policy["maxInvoiceWithoutApproval"] = 50
    save_financial_policy(db_session, policy)
    db_session.commit()

    payload = {
        "customer_id": customer.customer_id,
        "payment_method": "cash",
        "items": [
            {"item_type": "product", "product_id": product.id, "quantity": 1}
        ],
    }
    cashier_quote = client.post(
        "/api/v1/invoices/quote",
        json=payload,
        headers=auth_headers(client, username="quote_cashier3"),
    )
    assert cashier_quote.status_code == 200, cashier_quote.text
    assert cashier_quote.json()["requires_approval"] is True
    assert float(cashier_quote.json()["approval_limit"]) == 50

    manager_quote = client.post(
        "/api/v1/invoices/quote",
        json=payload,
        headers=auth_headers(client, username="quote_manager"),
    )
    assert manager_quote.status_code == 200, manager_quote.text
    assert manager_quote.json()["requires_approval"] is False
