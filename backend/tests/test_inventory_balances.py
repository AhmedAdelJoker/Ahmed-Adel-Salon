"""The accounting invariants behind the inventory archive.

The archive screen shows a running balance per movement and a summary over
the whole filtered scope. Both are derived, not stored, so they are exactly
the kind of numbers that drift silently. These tests pin the invariants:

- before/after per row reconcile with the live shelf quantity, across pages;
- the summary describes the filtered scope, not the visible page;
- a movement can be found by its number, and a product by its id;
- a date filter means the SALON day, not the UTC day.
"""

from datetime import datetime, time, timedelta
from decimal import Decimal

from app.core.clock import salon_now, salon_to_utc_naive, utc_now_naive
from app.models.inventory_log import InventoryLog
from app.models.product import Product
from tests.helpers import auth_headers, make_user


def _owner_headers(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, username="owner1")


def _seed_product(db_session, name="Shampoo", quantity="0"):
    product = Product(
        name=name,
        category="Care",
        unit="ml",
        quantity=Decimal(str(quantity)),
    )
    db_session.add(product)
    db_session.commit()
    db_session.refresh(product)
    return product


def _seed_log(db_session, product_id, change, log_type="add", note="توريد", created_at=None):
    log = InventoryLog(
        product_id=product_id,
        change_amount=Decimal(str(change)),
        type=log_type,
        note=note,
        created_at=created_at or utc_now_naive(),
    )
    db_session.add(log)
    db_session.commit()
    db_session.refresh(log)
    return log


def test_balances_reconcile_with_the_live_shelf_across_pages(client, db_session):
    headers = _owner_headers(client, db_session)
    # The ledger sums to 80, which is what the shelf holds.
    product = _seed_product(db_session, quantity="80")
    oldest = _seed_log(db_session, product.id, 100, "add")
    middle = _seed_log(db_session, product.id, -30, "remove")
    newest = _seed_log(db_session, product.id, 10, "add")

    first_page = client.get(
        "/api/v1/products/logs/all",
        params={"page": 1, "page_size": 2},
        headers=headers,
    ).json()
    rows = {row["id"]: row for row in first_page["items"]}
    # Newest first: +10 then -30.
    assert Decimal(str(rows[newest.id]["stock_after"])) == Decimal("80")
    assert Decimal(str(rows[newest.id]["stock_before"])) == Decimal("70")
    assert Decimal(str(rows[middle.id]["stock_after"])) == Decimal("70")
    assert Decimal(str(rows[middle.id]["stock_before"])) == Decimal("100")

    second_page = client.get(
        "/api/v1/products/logs/all",
        params={"page": 2, "page_size": 2},
        headers=headers,
    ).json()
    old_row = second_page["items"][0]
    assert old_row["id"] == oldest.id
    # Everything after the oldest row (-30 + 10) is subtracted from the shelf.
    assert Decimal(str(old_row["stock_after"])) == Decimal("100")
    assert Decimal(str(old_row["stock_before"])) == Decimal("0")


def test_summary_covers_the_filtered_scope_not_the_page(client, db_session):
    headers = _owner_headers(client, db_session)
    product = _seed_product(db_session)
    for _ in range(5):
        _seed_log(db_session, product.id, 10, "add")

    body = client.get(
        "/api/v1/products/logs/all",
        params={"page": 1, "page_size": 2},
        headers=headers,
    ).json()

    assert body["total"] == 5
    assert len(body["items"]) == 2
    assert body["summary"]["total"] == 5
    assert body["summary"]["adds"] == 5
    assert body["summary"]["removes"] == 0
    assert Decimal(str(body["summary"]["net"])) == Decimal("50")


def test_logs_are_addressable_by_movement_number_and_product(client, db_session):
    headers = _owner_headers(client, db_session)
    first = _seed_product(db_session, name="AAA-first")
    second = _seed_product(db_session, name="BBB-second")
    log = _seed_log(db_session, first.id, 50, "add", "توريد")
    _seed_log(db_session, second.id, 10, "add", "توريد")

    by_number = client.get(
        "/api/v1/products/logs/all", params={"q": str(log.id)}, headers=headers
    ).json()
    assert by_number["total"] == 1
    assert by_number["items"][0]["id"] == log.id

    by_product = client.get(
        "/api/v1/products/logs/all", params={"product_id": second.id}, headers=headers
    ).json()
    assert by_product["total"] == 1
    assert by_product["items"][0]["product_id"] == second.id


def test_date_filter_means_the_salon_day(client, db_session):
    """Two movements on the same UTC day, on different salon days, split apart.

    Cairo is UTC+2 (UTC+3 in summer): 23:30 salon time is still the same UTC
    day, but 00:30 the next salon day is ALSO the same UTC day. A filter that
    bucketed by UTC would return both for either day.
    """
    headers = _owner_headers(client, db_session)
    product = _seed_product(db_session)
    day = salon_now().date() - timedelta(days=2)
    next_day = day + timedelta(days=1)

    late = _seed_log(
        db_session,
        product.id,
        11,
        created_at=salon_to_utc_naive(datetime.combine(day, time(23, 30))),
    )
    early = _seed_log(
        db_session,
        product.id,
        22,
        created_at=salon_to_utc_naive(datetime.combine(next_day, time(0, 30))),
    )

    body = client.get(
        "/api/v1/products/logs/all",
        params={"from_date": day.isoformat(), "to_date": day.isoformat()},
        headers=headers,
    ).json()
    ids = {row["id"] for row in body["items"]}
    assert ids == {late.id}, ids
    assert early.id not in ids
