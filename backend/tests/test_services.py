from app.models.activity_log import ActivityLog
from tests.helpers import auth_headers, make_user


def test_list_services_requires_auth(client):
    resp = client.get("/api/v1/services")
    assert resp.status_code in (401, 403)


def test_list_services_empty(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/services", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
    assert resp.json() == []


def test_get_service_not_found(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/services/999999", headers=auth_headers(client))
    assert resp.status_code == 404


def test_service_price_change_is_audited(client, db_session):
    make_user(db_session, username="svc_owner", role="owner")
    headers = auth_headers(client, "svc_owner")
    created = client.post(
        "/api/v1/services",
        json={"name": "Haircut", "price": "100", "duration_minutes": 30, "is_active": True},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    service_id = created.json()["id"]

    updated = client.put(
        f"/api/v1/services/{service_id}",
        json={
            "name": "Haircut",
            "price": "150",
            "duration_minutes": 30,
            "is_active": True,
            "version": created.json()["version"],
        },
        headers=headers,
    )
    assert updated.status_code == 200, updated.text

    entry = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "UPDATE_SERVICE", ActivityLog.entity_id == service_id)
        .order_by(ActivityLog.id.desc())
        .first()
    )
    assert entry is not None
    assert '"old"' in entry.description
    assert "150" in entry.description
