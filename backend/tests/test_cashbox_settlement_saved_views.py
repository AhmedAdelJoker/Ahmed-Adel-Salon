"""Drawer settlement saved views: the cashbox_settlement kind."""

from tests.helpers import auth_headers, make_user

PAYLOAD = {
    "view": "day",
    "status": "shortage",
    "sort": "shortage",
    "q": "احمد",
    "shift": 42,
    "archiveMonth": "2026-12",
}


def _headers(client, db_session, username, role="owner"):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def test_cashbox_settlement_views_roundtrip_and_are_per_user(client, db_session):
    owner = _headers(client, db_session, "setsv-owner")
    other = _headers(client, db_session, "setsv-other")

    created = client.post(
        "/api/v1/saved-views",
        json={"kind": "cashbox_settlement", "name": "Shortages only", "payload": PAYLOAD},
        headers=owner,
    )
    assert created.status_code == 201, created.text
    assert created.json()["payload"] == PAYLOAD
    view_id = created.json()["id"]

    mine = client.get("/api/v1/saved-views?kind=cashbox_settlement", headers=owner)
    assert mine.status_code == 200, mine.text
    assert [row["id"] for row in mine.json()] == [view_id]

    theirs = client.get("/api/v1/saved-views?kind=cashbox_settlement", headers=other)
    assert theirs.status_code == 200, theirs.text
    assert theirs.json() == []

    deleted = client.delete(f"/api/v1/saved-views/{view_id}", headers=owner)
    assert deleted.status_code == 204


def test_cashbox_settlement_payload_validation_and_roles(client, db_session):
    owner = _headers(client, db_session, "setsv-owner2")
    accountant = _headers(client, db_session, "setsv-accountant", role="accountant")
    cashier = _headers(client, db_session, "setsv-cashier", role="cashier")

    bad_status = client.post(
        "/api/v1/saved-views",
        json={"kind": "cashbox_settlement", "name": "Bad", "payload": {"status": "bogus"}},
        headers=owner,
    )
    assert bad_status.status_code == 422, bad_status.text

    bad_month = client.post(
        "/api/v1/saved-views",
        json={
            "kind": "cashbox_settlement",
            "name": "Bad month",
            "payload": {"archiveMonth": "2026-13-01"},
        },
        headers=owner,
    )
    assert bad_month.status_code == 422, bad_month.text

    allowed = client.post(
        "/api/v1/saved-views",
        json={
            "kind": "cashbox_settlement",
            "name": "Accountant view",
            "payload": {"view": "archive"},
        },
        headers=accountant,
    )
    assert allowed.status_code == 201, allowed.text

    forbidden = client.get("/api/v1/saved-views?kind=cashbox_settlement", headers=cashier)
    assert forbidden.status_code == 403
