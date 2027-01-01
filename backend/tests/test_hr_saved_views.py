"""HR roster saved views: the hr_roster kind on the shared /saved-views API."""

from tests.helpers import auth_headers, make_user

PAYLOAD = {
    "q": "احمد",
    "status": "suspended",
    "jobTitle": "barber",
    "department": "الصالون",
    "contractSoonOnly": True,
    "documentState": "expired",
    "view": "table",
}


def _headers(client, db_session, username, role="owner"):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def test_hr_roster_views_roundtrip_and_are_per_user(client, db_session):
    owner = _headers(client, db_session, "hrsv-owner")
    other = _headers(client, db_session, "hrsv-other")

    created = client.post(
        "/api/v1/saved-views",
        json={"kind": "hr_roster", "name": "Suspended barbers", "payload": PAYLOAD},
        headers=owner,
    )
    assert created.status_code == 201, created.text
    assert created.json()["payload"] == PAYLOAD
    view_id = created.json()["id"]

    duplicate = client.post(
        "/api/v1/saved-views",
        json={"kind": "hr_roster", "name": "Suspended barbers", "payload": {}},
        headers=owner,
    )
    assert duplicate.status_code == 409, duplicate.text

    mine = client.get("/api/v1/saved-views?kind=hr_roster", headers=owner)
    assert mine.status_code == 200, mine.text
    assert [row["id"] for row in mine.json()] == [view_id]

    theirs = client.get("/api/v1/saved-views?kind=hr_roster", headers=other)
    assert theirs.status_code == 200, theirs.text
    assert theirs.json() == []

    deleted = client.delete(f"/api/v1/saved-views/{view_id}", headers=owner)
    assert deleted.status_code == 204
    again = client.delete(f"/api/v1/saved-views/{view_id}", headers=owner)
    assert again.status_code == 404


def test_hr_roster_kind_is_gated_to_hr_roles(client, db_session):
    _headers(client, db_session, "hrsv-owner2")
    cashier = _headers(client, db_session, "hrsv-cashier", role="cashier")

    listed = client.get("/api/v1/saved-views?kind=hr_roster", headers=cashier)
    assert listed.status_code == 403

    created = client.post(
        "/api/v1/saved-views",
        json={"kind": "hr_roster", "name": "Nope", "payload": {}},
        headers=cashier,
    )
    assert created.status_code == 403
