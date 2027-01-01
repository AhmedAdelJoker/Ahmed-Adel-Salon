"""Saved service-bundle templates round-trip and validate at the boundary."""
from tests.test_appointments import _setup


def test_templates_round_trip(client, db_session):
    headers, *_ = _setup(client, db_session)

    empty = client.get("/api/v1/appointments/templates", headers=headers)
    assert empty.status_code == 200, empty.text
    assert empty.json()["items"] == []

    payload = {
        "items": [
            {"id": "cut-beard", "name": "قص + دقن", "service_ids": [1, 2]},
            {"id": "facial", "name": "تنظيف بشرة", "service_ids": [3]},
        ]
    }
    saved = client.put(
        "/api/v1/appointments/templates", json=payload, headers=headers
    )
    assert saved.status_code == 200, saved.text
    assert [item["id"] for item in saved.json()["items"]] == ["cut-beard", "facial"]

    again = client.get("/api/v1/appointments/templates", headers=headers)
    assert again.json()["items"][0]["name"] == "قص + دقن"


def test_duplicate_template_ids_are_rejected(client, db_session):
    headers, *_ = _setup(client, db_session)
    resp = client.put(
        "/api/v1/appointments/templates",
        json={
            "items": [
                {"id": "same", "name": "أ", "service_ids": [1]},
                {"id": "same", "name": "ب", "service_ids": [2]},
            ]
        },
        headers=headers,
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "DUPLICATE_TEMPLATE_ID"


def test_more_than_the_cap_is_rejected(client, db_session):
    headers, *_ = _setup(client, db_session)
    resp = client.put(
        "/api/v1/appointments/templates",
        json={
            "items": [
                {"id": f"t{i}", "name": f"قالب {i}", "service_ids": []}
                for i in range(51)
            ]
        },
        headers=headers,
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "TOO_MANY_TEMPLATES"
