"""Strict optimistic locking for inventory products and offers.

Same contract as appointments: when the client sends the version it read
and that version is stale, the mutation is rejected with 409 instead of
silently overwriting a concurrent edit. Versions still advance on every
successful mutation, including legacy version-less calls.
"""

from decimal import Decimal

from app.models.product import Product
from tests.helpers import auth_headers, make_user


def _owner_headers(client, db_session):
    make_user(db_session, username="owner-lock", role="owner")
    return auth_headers(client, username="owner-lock")


def _seed_product(db_session, name="Lockable", quantity=0):
    product = Product(
        name=name,
        unit="piece",
        quantity=Decimal(str(quantity)),
        cost_price=Decimal("10"),
        sell_price=Decimal("20"),
        min_quantity_alert=1,
    )
    db_session.add(product)
    db_session.commit()
    db_session.refresh(product)
    return product


def test_product_update_rejects_stale_version(client, db_session):
    headers = _owner_headers(client, db_session)
    product = _seed_product(db_session)

    stale = client.put(
        f"/api/v1/products/{product.id}",
        json={"name": "Stale Edit", "version": 99},
        headers=headers,
    )
    assert stale.status_code == 409, stale.text

    ok = client.put(
        f"/api/v1/products/{product.id}",
        json={"name": "Fresh Edit", "version": product.version},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["version"] == product.version + 1


def test_add_stock_rejects_stale_version_without_moving_stock(client, db_session):
    headers = _owner_headers(client, db_session)
    product = _seed_product(db_session)

    stale = client.post(
        f"/api/v1/products/{product.id}/add-stock",
        json={"amount": 1, "create_expense": False, "version": 99},
        headers=headers,
    )
    assert stale.status_code == 409, stale.text

    db_session.expire_all()
    stored = db_session.query(Product).filter_by(id=product.id).one()
    assert Decimal(str(stored.quantity)) == Decimal("0")

    ok = client.post(
        f"/api/v1/products/{product.id}/add-stock",
        json={"amount": 2, "create_expense": False, "version": product.version},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert Decimal(str(ok.json()["quantity"])) == Decimal("2")
    assert ok.json()["version"] == product.version + 1


def test_price_update_rejects_stale_version(client, db_session):
    headers = _owner_headers(client, db_session)
    product = _seed_product(db_session, quantity=5)

    resp = client.patch(
        f"/api/v1/products/{product.id}/update-prices",
        params={"sell_price": "30", "version": 99},
        headers=headers,
    )
    assert resp.status_code == 409, resp.text


def test_bulk_archive_rejects_the_whole_batch_on_one_stale_version(client, db_session):
    headers = _owner_headers(client, db_session)
    first = _seed_product(db_session, name="Bulk A")
    second = _seed_product(db_session, name="Bulk B")

    resp = client.post(
        "/api/v1/products/bulk-toggle-archive",
        json={
            "ids": [first.id, second.id],
            "archived": True,
            "versions": {str(first.id): first.version, str(second.id): 99},
        },
        headers=headers,
    )
    assert resp.status_code == 409, resp.text

    db_session.expire_all()
    stored = {p.id: p for p in db_session.query(Product).all()}
    assert stored[first.id].is_archived is False
    assert stored[second.id].is_archived is False


def test_offer_update_and_toggle_reject_stale_version(client, db_session):
    headers = _owner_headers(client, db_session)
    created = client.post(
        "/api/v1/offers",
        json={"name": "Lockable Bundle", "offer_price": 50},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    offer = created.json()

    stale = client.put(
        f"/api/v1/offers/{offer['id']}",
        json={"name": "Stale Bundle", "offer_price": 45, "version": 99},
        headers=headers,
    )
    assert stale.status_code == 409, stale.text

    ok = client.put(
        f"/api/v1/offers/{offer['id']}",
        json={"name": "Fresh Bundle", "offer_price": 45, "version": offer["version"]},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["version"] == offer["version"] + 1

    stale_toggle = client.patch(
        f"/api/v1/offers/{offer['id']}/toggle-active",
        params={"version": 99},
        headers=headers,
    )
    assert stale_toggle.status_code == 409, stale_toggle.text


def test_missing_version_is_rejected(client, db_session):
    headers = _owner_headers(client, db_session)
    product = _seed_product(db_session)

    resp = client.put(
        f"/api/v1/products/{product.id}",
        json={"name": "No Version"},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text


def test_service_and_category_updates_reject_stale_version(client, db_session):
    headers = _owner_headers(client, db_session)

    service = client.post(
        "/api/v1/services",
        json={"name": "Lockable Service", "price": "100"},
        headers=headers,
    )
    assert service.status_code == 201, service.text
    service_body = service.json()

    stale = client.put(
        f"/api/v1/services/{service_body['id']}",
        json={
            "name": "Stale Service",
            "price": "90",
            "version": 99,
        },
        headers=headers,
    )
    assert stale.status_code == 409, stale.text

    fetched = client.get(f"/api/v1/services/{service_body['id']}", headers=headers)
    assert fetched.status_code == 200, fetched.text
    current = fetched.json()

    ok = client.put(
        f"/api/v1/services/{service_body['id']}",
        json={
            "name": "Fresh Service",
            "price": "90",
            "version": current["version"],
        },
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["version"] == current["version"] + 1

    category = client.post(
        "/api/v1/service-categories",
        json={"name": "Lockable Category"},
        headers=headers,
    )
    assert category.status_code == 201, category.text
    category_body = category.json()

    stale_cat = client.put(
        f"/api/v1/service-categories/{category_body['id']}",
        json={"name": "Stale Category", "version": 99},
        headers=headers,
    )
    assert stale_cat.status_code == 409, stale_cat.text

    ok_cat = client.put(
        f"/api/v1/service-categories/{category_body['id']}",
        json={"name": "Fresh Category", "version": category_body["version"]},
        headers=headers,
    )
    assert ok_cat.status_code == 200, ok_cat.text
    assert ok_cat.json()["version"] == category_body["version"] + 1
