"""Final security sweep for the till surface.

Pins the boundaries Sprint 0–3 introduced: anonymous callers get nothing,
an approval token is not a login token, cashier credentials cannot mint
manager approvals, read-only roles cannot sell, and responses never carry
credential material.
"""

from decimal import Decimal

from app.models.customer import Customer
from app.models.product import Product
from tests.helpers import auth_headers, login, make_user, manager_approval_token


def _walk_keys(value):
    if isinstance(value, dict):
        for key, child in value.items():
            yield key
            yield from _walk_keys(child)
    elif isinstance(value, list):
        for child in value:
            yield from _walk_keys(child)


def _seed_product_sale(db_session):
    customer = Customer(first_name="Sec", last_name="Tester", phone="01066667777")
    product = Product(name="Serum", quantity=Decimal("10"), sell_price=Decimal("50"))
    db_session.add_all([customer, product])
    db_session.commit()
    db_session.refresh(customer)
    db_session.refresh(product)
    return customer, product


def _sale_payload(customer, product):
    return {
        "customer_id": customer.customer_id,
        "payment_method": "cash",
        "items": [
            {
                "item_type": "product",
                "product_id": product.id,
                "quantity": 1,
                "unit_price": "50",
            }
        ],
    }


def test_pos_endpoints_require_authentication(client):
    assert client.get("/api/v1/pos-shifts/current").status_code in (401, 403)
    assert client.get("/api/v1/pos-shifts").status_code in (401, 403)
    assert (
        client.post(
            "/api/v1/auth/manager-approval",
            json={
                "username": "manager_sec",
                "password": "whatever",
                "purpose": "invoice_create",
            },
        ).status_code
        in (401, 403)
    )
    assert (
        client.post(
            "/api/v1/invoices/manual",
            json={"payment_method": "cash", "items": []},
        ).status_code
        in (401, 403)
    )


def test_approval_token_is_not_an_access_token(client, db_session):
    make_user(db_session, username="cashier_sec", role="cashier")
    make_user(
        db_session, username="manager_sec", password="Manager123", role="manager"
    )
    headers = auth_headers(client, username="cashier_sec")
    token = manager_approval_token(
        client, headers, username="manager_sec", password="Manager123"
    )

    me = client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert me.status_code == 401, me.text


def test_cashier_credentials_cannot_mint_a_manager_token(client, db_session):
    make_user(db_session, username="cashier_sec2", role="cashier")
    headers = auth_headers(client, username="cashier_sec2")

    resp = client.post(
        "/api/v1/auth/manager-approval",
        json={
            "username": "cashier_sec2",
            "password": "Cashier123",
            "purpose": "invoice_create",
        },
        headers=headers,
    )
    assert resp.status_code == 401, resp.text


def test_accountant_cannot_create_an_invoice(client, db_session):
    make_user(db_session, username="accountant_sec", role="accountant")
    customer, product = _seed_product_sale(db_session)
    headers = auth_headers(client, username="accountant_sec")

    resp = client.post(
        "/api/v1/invoices/manual",
        json=_sale_payload(customer, product),
        headers=headers,
    )
    assert resp.status_code == 403, resp.text


def test_invoice_response_carries_no_credential_material(client, db_session):
    make_user(db_session, username="cashier_sec3", role="cashier")
    customer, product = _seed_product_sale(db_session)

    resp = client.post(
        "/api/v1/invoices/manual",
        json=_sale_payload(customer, product),
        headers=auth_headers(client, username="cashier_sec3"),
    )
    assert resp.status_code == 200, resp.text

    leaked = [
        key
        for key in _walk_keys(resp.json())
        if "password" in key.lower() or "hash" in key.lower()
    ]
    assert leaked == []


def test_cashier_cannot_close_another_cashiers_shift(client, db_session):
    make_user(db_session, username="owner_sec", role="cashier")
    make_user(db_session, username="other_sec", role="cashier")
    opened = client.post(
        "/api/v1/pos-shifts/open",
        json={"opening_cash": 100},
        headers=auth_headers(client, username="owner_sec"),
    )
    assert opened.status_code == 200, opened.text
    shift_id = opened.json()["id"]

    denied = client.post(
        f"/api/v1/pos-shifts/{shift_id}/close",
        json={"countedCash": 100},
        headers=auth_headers(client, username="other_sec"),
    )
    assert denied.status_code == 403, denied.text


def test_login_still_works_after_security_sweep(client, db_session):
    make_user(db_session, username="cashier_sec4", role="cashier")
    resp = login(client, "cashier_sec4", "Cashier123")
    assert resp.status_code == 200, resp.text
