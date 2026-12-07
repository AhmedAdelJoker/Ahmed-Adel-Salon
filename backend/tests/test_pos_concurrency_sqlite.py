"""Concurrent duplicate submissions collapse to one invoice on SQLite.

The idempotency contract is the till's money-safety core: the same key +
same payload fired twice at the same instant (double-tap, retry after a
lost response, offline replay racing the original) must produce exactly
one invoice, one stock deduction and one cash movement. PostgreSQL gets
its own concurrency suite; this pins the SQLite path the salon actually
runs, with a bounded retry for the single-writer lock.
"""

import threading
import time
from decimal import Decimal

from conftest import PosTestClient
from app.main import app
from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.product import Product
from tests.helpers import auth_headers, make_user

KEY = "concurrency-pos-key-1"


def _post_sale(results, index, headers, payload):
    client = PosTestClient(app, raise_server_exceptions=False)
    last = None
    for _attempt in range(6):
        last = client.post(
            "/api/v1/invoices/manual",
            json=payload,
            headers={**headers, "Idempotency-Key": KEY},
        )
        # SQLite serialises writers; a locked database is transient here,
        # not a sale outcome. The idempotency key makes the retry safe.
        if last.status_code != 500 or "locked" not in last.text.lower():
            break
        time.sleep(0.4)
    results[index] = last


def test_concurrent_same_key_posts_create_one_invoice(client, db_session):
    make_user(db_session, username="cashier_conc", role="cashier")
    customer = Customer(first_name="Conc", last_name="Tester", phone="01055554444")
    product = Product(name="Serum", quantity=Decimal("10"), sell_price=Decimal("50"))
    db_session.add_all([customer, product])
    db_session.commit()
    db_session.refresh(customer)
    db_session.refresh(product)

    headers = auth_headers(client, username="cashier_conc")
    payload = {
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
    }

    results: dict[int, object] = {}
    threads = [
        threading.Thread(target=_post_sale, args=(results, i, headers, payload))
        for i in range(2)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=60)

    assert len(results) == 2
    responses = [results[0], results[1]]
    assert all(r.status_code == 200 for r in responses), [
        (r.status_code, r.text) for r in responses
    ]
    invoice_nos = {r.json()["invoice_no"] for r in responses}
    assert len(invoice_nos) == 1

    invoices = db_session.query(Invoice).all()
    assert len(invoices) == 1

    db_session.refresh(product)
    assert product.quantity == Decimal("8")

    cash_rows = (
        db_session.query(CashTransaction)
        .filter(
            CashTransaction.reference_type == "invoice",
            CashTransaction.reference_id == invoices[0].id,
        )
        .all()
    )
    assert len(cash_rows) == 1
