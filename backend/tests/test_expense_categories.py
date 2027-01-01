"""Phase 2: category catalog endpoint, recipient rule by code, list envelope."""

import pytest
from tests.helpers import auth_headers, make_user


def _headers(client, db_session, username="owner_cat", role="owner"):
    make_user(
        db_session,
        username=username,
        password="Ownerpass1",
        role=role,
    )
    return auth_headers(client, username, "Ownerpass1")


def test_categories_endpoint_seeds_canonical_catalog(client, db_session):
    headers = _headers(client, db_session)

    resp = client.get("/api/v1/expenses/categories", headers=headers)
    assert resp.status_code == 200, resp.text
    rows = resp.json()
    codes = [row["code"] for row in rows]
    assert codes[:3] == ["salaries", "rent", "purchases"]
    assert "other" in codes
    assert len(rows) >= 13
    by_code = {row["code"]: row for row in rows}
    assert by_code["salaries"]["label_ar"] == "رواتب"
    assert by_code["rent"]["label_en"] == "Rent"

    # Idempotent: a second read neither duplicates nor reorders.
    again = client.get("/api/v1/expenses/categories", headers=headers)
    assert [row["code"] for row in again.json()] == codes


def test_categories_include_legacy_custom_texts(client, db_session):
    headers = _headers(client, db_session, username="cashier_cat", role="cashier")
    created = client.post(
        "/api/v1/expenses",
        headers=headers,
        json={"title": "مخصص", "amount": 10.0, "category": "تصنيف خاص"},
    )
    assert created.status_code == 201, created.text

    resp = client.get("/api/v1/expenses/categories", headers=headers)
    codes = [row["code"] for row in resp.json()]
    assert "تصنيف خاص" in codes


def test_recipient_required_for_rent_code_and_arabic_label(client, db_session):
    headers = _headers(client, db_session, username="cashier_rent", role="cashier")

    for category in ("rent", "إيجار", "purchases", "مشتريات"):
        resp = client.post(
            "/api/v1/expenses",
            headers=headers,
            json={"title": "بدون مستفيد", "amount": 100.0, "category": category},
        )
        assert resp.status_code == 400, (category, resp.text)

    ok = client.post(
        "/api/v1/expenses",
        headers=headers,
        json={
            "title": "إيجار محل",
            "amount": 100.0,
            "category": "rent",
            "recipient_name": "المالك",
        },
    )
    assert ok.status_code == 201, ok.text
    assert ok.json()["category"] == "rent"


def test_list_envelope_carries_items_total_and_amount(client, db_session):
    headers = _headers(client, db_session, username="cashier_env", role="cashier")
    for amount, category in ((100.0, "salaries"), (250.0, "salaries"), (40.0, "rent")):
        resp = client.post(
            "/api/v1/expenses",
            headers=headers,
            json={
                "title": "سجل",
                "amount": amount,
                "category": category,
                **({"recipient_name": "المالك"} if category == "rent" else {}),
            },
        )
        assert resp.status_code == 201, resp.text

    resp = client.get(
        "/api/v1/expenses",
        headers=headers,
        params={"category": "salaries"},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 2
    assert float(body["total_amount"]) == pytest.approx(350.0)
    assert len(body["items"]) == 2
    # Back-compat headers still describe the same page.
    assert resp.headers["X-Total-Count"] == "2"
