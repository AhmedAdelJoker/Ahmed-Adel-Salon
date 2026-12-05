"""Wave-0 settings hardening (Dec 2026 owner-settings audit):

- managers write working hours only through /business-settings
- accountant/manager cannot publish the public site (owner/admin gate)
- every user-management mutation leaves an activity-log audit row
- the last active owner cannot be demoted/deactivated/deleted
- /owner/alerts limit is bounded
"""
from app.models.activity_log import ActivityLog
from app.models.user import User
from tests.helpers import auth_headers, make_user


def _owner(client, db_session, username="owner1", password="Owner123"):
    make_user(db_session, username=username, password=password, role="owner")
    return auth_headers(client, username, password)


def test_manager_can_write_hours_only_via_business_settings(client, db_session):
    make_user(db_session, username="mgr1", password="Manager123", role="manager")
    headers = auth_headers(client, "mgr1", "Manager123")

    hours_only = client.put(
        "/api/v1/business-settings",
        json={"workingHours": {"monday": {"is_open": True, "open_time": "09:00", "close_time": "17:00"}}},
        headers=headers,
    )
    assert hours_only.status_code == 200, hours_only.text

    identity = client.put(
        "/api/v1/business-settings",
        json={"salonName": "صالون المدير"},
        headers=headers,
    )
    assert identity.status_code == 403, identity.text


def test_manager_and_accountant_cannot_publish_site(client, db_session):
    make_user(db_session, username="mgr1", password="Manager123", role="manager")
    mgr = client.post(
        "/api/v1/business-settings/publish-site",
        headers=auth_headers(client, "mgr1", "Manager123"),
    )
    assert mgr.status_code == 403, mgr.text

    make_user(db_session, username="acc1", password="Accountant123", role="accountant")
    acc = client.post(
        "/api/v1/business-settings/publish-site",
        headers=auth_headers(client, "acc1", "Accountant123"),
    )
    assert acc.status_code == 403, acc.text


def test_create_user_writes_audit_row(client, db_session):
    headers = _owner(client, db_session)
    resp = client.post(
        "/api/v1/users",
        json={
            "username": "cashier9",
            "password": "Cashier123",
            "full_name": "كاشير جديد",
            "role": "cashier",
            "is_active": True,
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text

    row = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "CREATE_USER")
        .first()
    )
    assert row is not None
    assert row.entity_type == "User"


def test_role_change_writes_audit_row(client, db_session):
    headers = _owner(client, db_session)
    created = client.post(
        "/api/v1/users",
        json={"username": "barber9", "password": "Barber123", "role": "barber"},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    user_id = created.json()["id"]

    resp = client.patch(
        f"/api/v1/users/{user_id}/active",
        json={"is_active": False},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    row = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "DEACTIVATE_USER")
        .first()
    )
    assert row is not None


def test_last_active_owner_cannot_be_deactivated(client, db_session):
    headers = _owner(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()

    resp = client.patch(
        f"/api/v1/users/{owner.id}/active",
        json={"is_active": False},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text

    db_session.refresh(owner)
    assert owner.is_active is True


def test_security_settings_persist_db_backed_and_force_audit_on(client, db_session):
    headers = _owner(client, db_session)
    resp = client.put(
        "/api/v1/security/settings",
        json={
            "sessionTimeoutMinutes": 120,
            "maxFailedLoginAttempts": 3,
            "enableActivityLogs": False,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["sessionTimeoutMinutes"] == 120
    assert body["maxFailedLoginAttempts"] == 3
    # The audit trail is non-negotiable: the stored False is overridden.
    assert body["enableActivityLogs"] is True

    got = client.get("/api/v1/security/settings", headers=headers)
    assert got.status_code == 200, got.text
    assert got.json()["sessionTimeoutMinutes"] == 120


def test_security_settings_reject_out_of_range_numbers(client, db_session):
    headers = _owner(client, db_session)
    resp = client.put(
        "/api/v1/security/settings",
        json={"sessionTimeoutMinutes": 99999},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text


def test_alerts_limit_is_bounded(client, db_session):
    headers = _owner(client, db_session)
    too_big = client.get("/api/v1/owner/alerts?limit=100000", headers=headers)
    assert too_big.status_code == 422, too_big.text
    negative = client.get("/api/v1/owner/alerts?limit=-1", headers=headers)
    assert negative.status_code == 422, negative.text
