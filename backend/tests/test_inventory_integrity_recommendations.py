"""Integrity rules adopted from the inventory pre-implementation review.

Covers the three data decisions that shaped the redesign:

* session deductions are removals in every inventory report;
* the archive summary reports adjustments explicitly;
* offer price/date invariants are enforced by the server, and archiving a
  bundle is reversible.
"""

from decimal import Decimal

from app.core.clock import utc_now_naive
from app.models.inventory_log import InventoryLog
from app.models.product import Product
from tests.helpers import auth_headers, make_user


def _owner_headers(client, db_session):
    make_user(db_session, username="owner-inventory", role="owner")
    return auth_headers(client, username="owner-inventory")


def _seed_log(db_session, product_id, change, log_type):
    log = InventoryLog(
        product_id=product_id,
        change_amount=Decimal(str(change)),
        type=log_type,
        created_at=utc_now_naive(),
    )
    db_session.add(log)
    db_session.commit()
    db_session.refresh(log)
    return log


def test_session_deductions_count_as_removals_everywhere(client, db_session):
    headers = _owner_headers(client, db_session)
    product = Product(name="Shampoo", unit="ml", quantity=Decimal("83"))
    db_session.add(product)
    db_session.commit()
    db_session.refresh(product)

    _seed_log(db_session, product.id, 100, "add")
    _seed_log(db_session, product.id, -10, "remove")
    _seed_log(db_session, product.id, -5, "auto_from_session")
    _seed_log(db_session, product.id, -2, "adjust")

    body = client.get("/api/v1/products/logs/all", headers=headers).json()
    assert body["summary"]["total"] == 4
    assert body["summary"]["adds"] == 1
    assert body["summary"]["removes"] == 2
    assert body["summary"]["adjusts"] == 1
    assert Decimal(str(body["summary"]["net"])) == Decimal("83")

    removed = client.get(
        "/api/v1/products/logs/all", params={"type": "remove"}, headers=headers
    ).json()
    assert removed["total"] == 2
    assert {item["type"] for item in removed["items"]} == {"remove", "auto_from_session"}

    activity = client.get(
        "/api/v1/products/logs/activity", params={"days": 30}, headers=headers
    ).json()
    assert activity["totals"]["removes"] == 2
    assert activity["totals"]["adjusts"] == 1
    assert activity["totals"]["movements"] == 4

    consumption = client.get(
        "/api/v1/products/consumption", params={"days": 30}, headers=headers
    ).json()
    assert consumption["items"] == [{"product_id": product.id, "consumed": 15.0}]


def test_offer_price_cannot_exceed_explicit_or_calculated_basis(client, db_session):
    headers = _owner_headers(client, db_session)
    product = Product(
        name="Wax",
        quantity=Decimal("10"),
        sell_price=Decimal("40"),
        unit="piece",
    )
    db_session.add(product)
    db_session.commit()
    db_session.refresh(product)

    explicit = client.post(
        "/api/v1/offers",
        json={
            "name": "Explicit basis",
            "original_price": 40,
            "offer_price": 50,
            "products": [{"product_id": product.id, "quantity": 1}],
        },
        headers=headers,
    )
    assert explicit.status_code == 422, explicit.text

    calculated = client.post(
        "/api/v1/offers",
        json={
            "name": "Calculated basis",
            "offer_price": 50,
            "products": [{"product_id": product.id, "quantity": 1}],
        },
        headers=headers,
    )
    assert calculated.status_code == 422, calculated.text

    valid = client.post(
        "/api/v1/offers",
        json={
            "name": "Valid basis",
            "offer_price": 40,
            "products": [{"product_id": product.id, "quantity": 1}],
        },
        headers=headers,
    )
    assert valid.status_code == 201, valid.text
    assert Decimal(str(valid.json()["original_price"])) == Decimal("40")
    assert Decimal(str(valid.json()["discount_percentage"])) == Decimal("0")


def test_offer_archive_is_reversible_and_summary_is_server_side(client, db_session):
    headers = _owner_headers(client, db_session)
    created = client.post(
        "/api/v1/offers",
        json={"name": "Bundle", "offer_price": 50, "is_active": True},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    offer_id = created.json()["id"]

    assert (
        client.delete(
            f"/api/v1/offers/{offer_id}",
            params={"version": created.json()["version"]},
            headers=headers,
        ).status_code
        == 204
    )
    assert client.get("/api/v1/offers", headers=headers).json() == []

    archived = client.get(
        "/api/v1/offers", params={"include_archived": True}, headers=headers
    ).json()
    assert len(archived) == 1
    assert archived[0]["is_archived"] is True

    summary = client.get("/api/v1/offers/summary", headers=headers).json()
    assert summary["total"] == 0
    assert summary["archived"] == 1

    restored = client.post(
        f"/api/v1/offers/{offer_id}/restore",
        params={"version": created.json()["version"] + 1},
        headers=headers,
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["is_archived"] is False
    # Deliberately inactive: a restored bundle never goes live silently.
    assert restored.json()["is_active"] is False

    assert len(client.get("/api/v1/offers", headers=headers).json()) == 1


def test_pagination_aliases_work_independently(client, db_session):
    headers = _owner_headers(client, db_session)
    for index in range(3):
        db_session.add(
            Product(name=f"Paged Product {index}", unit="piece", quantity=Decimal("1"))
        )
        offer_resp = client.post(
            "/api/v1/offers",
            json={"name": f"Paged Bundle {index}", "offer_price": 10},
            headers=headers,
        )
        assert offer_resp.status_code == 201, offer_resp.text
    db_session.commit()

    # `page` alone falls back to `limit` for the page size.
    products_page2 = client.get(
        "/api/v1/products", params={"page": 2, "limit": 2}, headers=headers
    )
    assert products_page2.status_code == 200, products_page2.text
    assert len(products_page2.json()) == 1
    assert products_page2.headers["x-total-count"] == "3"

    offers_page2 = client.get(
        "/api/v1/offers", params={"page": 2, "limit": 2}, headers=headers
    )
    assert offers_page2.status_code == 200, offers_page2.text
    assert len(offers_page2.json()) == 1
    assert offers_page2.headers["x-total-count"] == "3"

    # A bare `page_size` is page 1 of that size.
    offers_sized = client.get(
        "/api/v1/offers", params={"page_size": 2}, headers=headers
    )
    assert len(offers_sized.json()) == 2
    assert offers_sized.headers["x-page-size"] == "2"


def test_business_date_filter_prefers_business_day_with_legacy_fallback(client, db_session):
    from datetime import timedelta

    from app.core.clock import salon_now

    headers = _owner_headers(client, db_session)
    product = Product(name="Dated", unit="piece", quantity=Decimal("10"))
    db_session.add(product)
    db_session.commit()
    db_session.refresh(product)

    today = salon_now().date()
    yesterday = today - timedelta(days=1)
    now = utc_now_naive()

    def _log(change, business_date):
        log = InventoryLog(
            product_id=product.id,
            change_amount=Decimal(str(change)),
            type="add",
            created_at=now,
            business_date=business_date,
        )
        db_session.add(log)
        db_session.commit()
        return log

    today_log = _log(1, today)
    _log(2, yesterday)  # created now, but belongs to yesterday -> excluded today
    _log(4, None)  # legacy row -> falls back to the created_at window

    body = client.get(
        "/api/v1/products/logs/all",
        params={"from_date": today.isoformat(), "to_date": today.isoformat()},
        headers=headers,
    ).json()
    ids = {item["id"] for item in body["items"]}
    assert today_log.id in ids
    assert body["total"] == 2


def test_server_print_endpoints_stream_html_without_a_row_cap(client, db_session):
    headers = _owner_headers(client, db_session)
    product = Product(
        name="Printed Shampoo",
        unit="ml",
        quantity=Decimal("250"),
        cost_price=Decimal("10"),
        sell_price=Decimal("20"),
        weight=Decimal("250"),
    )
    db_session.add(product)
    db_session.commit()
    db_session.refresh(product)
    _seed_log(db_session, product.id, 250, "add")

    ledger = client.get("/api/v1/exports/inventory-print", headers=headers)
    assert ledger.status_code == 200, ledger.text
    assert "text/html" in ledger.headers["content-type"]
    assert "Printed Shampoo" in ledger.text

    movements = client.get("/api/v1/exports/inventory-logs-print", headers=headers)
    assert movements.status_code == 200, movements.text
    assert "text/html" in movements.headers["content-type"]
    assert "Printed Shampoo" in movements.text
