"""Catalogue facets, per-product movement history and the consumption window.

`/products/facets` feeds the category chips on the inventory screen: its
counts must describe exactly the set `/products` pages through, or the chip
and the table disagree. `/products/{id}/logs` feeds the history modal, and
`/products/consumption` feeds the reorder suggestion -- all three are derived
views with no dedicated coverage.
"""

from datetime import timedelta
from decimal import Decimal

from app.core.clock import utc_now_naive
from app.models.inventory_log import InventoryLog
from app.models.product import Product
from tests.helpers import auth_headers, make_user


def _owner_headers(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, username="owner1")


def _seed_product(db_session, **fields):
    product = Product(unit="ml", **fields)
    db_session.add(product)
    db_session.commit()
    db_session.refresh(product)
    return product


def _seed_log(db_session, product_id, change, log_type="add", created_at=None):
    log = InventoryLog(
        product_id=product_id,
        change_amount=Decimal(str(change)),
        type=log_type,
        note="حركة",
        created_at=created_at or utc_now_naive(),
    )
    db_session.add(log)
    db_session.commit()
    db_session.refresh(log)
    return log


def _catalogue(db_session):
    return {
        "low": _seed_product(
            db_session, name="Shampoo", category="Care", quantity=5, min_quantity_alert=10
        ),
        "ok": _seed_product(
            db_session, name="Conditioner", category="Care", quantity=50, min_quantity_alert=10
        ),
        "tool": _seed_product(
            db_session, name="Clipper Oil", category="Tools", quantity=10, min_quantity_alert=0
        ),
        "archived": _seed_product(
            db_session,
            name="Wax",
            category="Styling",
            quantity=0,
            min_quantity_alert=1,
            is_archived=True,
            is_active=False,
        ),
    }


def _facets(client, headers, **params):
    resp = client.get("/api/v1/products/facets", params=params, headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    return {row["category"]: row["count"] for row in body["categories"]}, body["total"]


def _list_total(client, headers, **params):
    resp = client.get("/api/v1/products", params=params, headers=headers)
    assert resp.status_code == 200, resp.text
    return int(resp.headers["X-Total-Count"])


def test_facets_count_the_same_set_the_list_pages_through(client, db_session):
    headers = _owner_headers(client, db_session)
    _catalogue(db_session)

    cases = [
        {"is_archived": "false"},
        {"is_archived": "true"},
        {"is_archived": "false", "q": "care"},
        {"is_archived": "false", "q": "Shampoo"},
        {"is_archived": "false", "low_stock": "true"},
        {"q": "Conditioner"},
    ]
    for params in cases:
        categories, total = _facets(client, headers, **params)
        assert total == _list_total(client, headers, **params), params
        assert total == sum(categories.values()), params


def test_facets_apply_the_low_stock_and_archive_rules(client, db_session):
    headers = _owner_headers(client, db_session)
    _catalogue(db_session)

    active, active_total = _facets(client, headers, is_archived="false")
    assert active == {"Care": 2, "Tools": 1}
    assert active_total == 3

    low, low_total = _facets(client, headers, is_archived="false", low_stock="true")
    assert low == {"Care": 1}  # the archived low item is not on the shelf
    assert low_total == 1

    archived, archived_total = _facets(client, headers, is_archived="true")
    assert archived == {"Styling": 1}
    assert archived_total == 1


def test_product_logs_are_paginated_with_headers(client, db_session):
    headers = _owner_headers(client, db_session)
    product = _seed_product(db_session, name="Shampoo", category="Care")
    other = _seed_product(db_session, name="Wax", category="Styling")
    logs = [_seed_log(db_session, product.id, 10) for _ in range(5)]
    _seed_log(db_session, other.id, 99)

    first = client.get(
        f"/api/v1/products/{product.id}/logs",
        params={"page": 1, "page_size": 2},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    assert first.headers["X-Total-Count"] == "5"
    assert first.headers["X-Page"] == "1"
    assert first.headers["X-Page-Size"] == "2"
    ids = [row["id"] for row in first.json()]
    assert ids == [logs[-1].id, logs[-2].id]  # newest first

    last = client.get(
        f"/api/v1/products/{product.id}/logs",
        params={"page": 3, "page_size": 2},
        headers=headers,
    ).json()
    assert [row["id"] for row in last] == [logs[0].id]

    # The legacy limit/offset form walks the same query.
    offset = client.get(
        f"/api/v1/products/{product.id}/logs",
        params={"offset": 4, "limit": 10},
        headers=headers,
    ).json()
    assert [row["id"] for row in offset] == [logs[0].id]

    missing = client.get("/api/v1/products/999999/logs", headers=headers)
    assert missing.status_code == 404


def test_consumption_window_counts_removals_only(client, db_session):
    headers = _owner_headers(client, db_session)
    product = _seed_product(db_session, name="Shampoo", category="Care")
    other = _seed_product(db_session, name="Wax", category="Styling")
    _seed_log(db_session, product.id, 100, "add")
    _seed_log(db_session, product.id, -30, "remove")
    _seed_log(db_session, other.id, -10, "remove")
    # Outside the window: must not be counted.
    _seed_log(
        db_session,
        product.id,
        -5,
        "remove",
        created_at=utc_now_naive() - timedelta(days=40),
    )

    resp = client.get(
        "/api/v1/products/consumption", params={"days": 30}, headers=headers
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["days"] == 30
    consumed = {row["product_id"]: row["consumed"] for row in body["items"]}
    assert consumed == {product.id: 30.0, other.id: 10.0}
