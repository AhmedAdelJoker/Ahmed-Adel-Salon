"""Contract tests for the security-hub suggestions endpoint.

Suggestions are append-only audit-log entries (`action="suggestion"`) so the
security hub can list them with the existing GET filter (`?action=suggestion`)
without a second storage mechanism to keep in sync.
"""

from tests.helpers import auth_headers, make_user


def test_create_suggestion_persists_and_returns_row(client, db_session):
    make_user(db_session, username="owner_sug", password="OwnerSug123", role="owner")
    headers = auth_headers(client, "owner_sug", "OwnerSug123")

    resp = client.post(
        "/api/v1/activity-logs/suggestions",
        json={"category": "اقتراح", "message": "أضيفوا تصدير سجل الجلسات PDF"},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["action"] == "suggestion"
    assert body["entity_type"] == "suggestion"
    assert body["description"].startswith("[اقتراح]")
    assert "تصدير سجل الجلسات" in body["description"]

    listed = client.get(
        "/api/v1/activity-logs",
        params={"action": "suggestion", "page_size": 10},
        headers=headers,
    )
    assert listed.status_code == 200, listed.text
    items = listed.json()["items"]
    assert any(item["id"] == body["id"] for item in items)


def test_create_suggestion_requires_auth(client, db_session):
    resp = client.post(
        "/api/v1/activity-logs/suggestions",
        json={"category": "اقتراح", "message": "بدون توكن"},
    )
    assert resp.status_code in (401, 403), resp.text


def test_create_suggestion_validates_payload(client, db_session):
    make_user(db_session, username="owner_sug2", password="OwnerSug223", role="owner")
    headers = auth_headers(client, "owner_sug2", "OwnerSug223")

    empty = client.post(
        "/api/v1/activity-logs/suggestions",
        json={"category": "", "message": "رسالة قصيرة"},
        headers=headers,
    )
    assert empty.status_code == 422, empty.text

    short = client.post(
        "/api/v1/activity-logs/suggestions",
        json={"category": "اقتراح", "message": "قص"},
        headers=headers,
    )
    assert short.status_code == 422, short.text
