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

    hours_only = client.patch(
        "/api/v1/business-settings/working-hours",
        json={"workingHours": {"monday": {"is_open": True, "open_time": "09:00", "close_time": "17:00"}}},
        headers=headers,
    )
    assert hours_only.status_code == 200, hours_only.text

    identity = client.patch(
        "/api/v1/business-settings/shop",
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


def test_shop_settings_mirror_stays_in_sync_both_ways(client, db_session):
    headers = _owner(client, db_session)

    # Canonical write (owner settings UI) mirrors into the legacy shop row
    # that the cashbox overdraft check still reads.
    put = client.patch(
        "/api/v1/business-settings/shop",
        json={"salonName": "صالون المرآة", "taxRate": 7.5},
        headers=headers,
    )
    assert put.status_code == 200, put.text

    shop = client.get("/api/v1/shop-settings/", headers=headers)
    assert shop.status_code == 200, shop.text
    assert shop.json()["shop_name"] == "صالون المرآة"
    assert float(shop.json()["tax_rate"]) == 7.5
    assert shop.json()["tax_enabled"] == 1

    # Legacy write mirrors back into the canonical row.
    legacy = client.put(
        "/api/v1/shop-settings/",
        headers=headers,
        json={"shop_name": "اسم من المسار القديم", "tax_rate": 5},
    )
    assert legacy.status_code == 200, legacy.text

    canonical = client.get("/api/v1/business-settings", headers=headers)
    assert canonical.json()["salonName"] == "اسم من المسار القديم"
    assert float(canonical.json()["taxRate"]) == 5


def _revoke(db_session, username, *paths):
    user = db_session.query(User).filter(User.username == username).first()
    perms = dict(user.permissions or {})
    for path in paths:
        perms[path] = False
    user.permissions = perms
    db_session.commit()


def test_page_revocation_is_enforced_on_settings_api(client, db_session):
    headers = _owner(client, db_session)
    _revoke(db_session, "owner1", "/owner/settings")

    got = client.get("/api/v1/business-settings", headers=headers)
    assert got.status_code == 403, got.text

    put = client.patch(
        "/api/v1/business-settings/shop",
        json={"salonName": "محظور"},
        headers=headers,
    )
    assert put.status_code == 403, put.text


def test_page_revocation_is_enforced_on_activity_logs(client, db_session):
    make_user(db_session, username="mgr1", password="Manager123", role="manager")
    _revoke(db_session, "mgr1", "/activity-logs")

    resp = client.get(
        "/api/v1/activity-logs",
        headers=auth_headers(client, "mgr1", "Manager123"),
    )
    assert resp.status_code == 403, resp.text


def _login(client, username, password):
    resp = client.post(
        "/api/v1/auth/login",
        data={"username": username, "password": password},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def test_sessions_are_real_and_revocable(client, db_session):
    from app.core.security import decode_token

    make_user(db_session, username="cashier1", password="Cashier123", role="cashier")
    token1 = _login(client, "cashier1", "Cashier123")
    token2 = _login(client, "cashier1", "Cashier123")
    sid1 = decode_token(token1).get("sid")
    sid2 = decode_token(token2).get("sid")
    assert sid1 and sid2 and sid1 != sid2

    headers1 = {"Authorization": f"Bearer {token1}"}
    sessions = client.get("/api/v1/auth/sessions", headers=headers1)
    assert sessions.status_code == 200, sessions.text
    ids = {s["id"] for s in sessions.json()}
    assert ids == {sid1, sid2}
    current = [s for s in sessions.json() if s["is_current"]]
    assert [s["id"] for s in current] == [sid1]

    revoked = client.delete(f"/api/v1/auth/sessions/{sid2}", headers=headers1)
    assert revoked.status_code == 200, revoked.text

    after = client.get("/api/v1/auth/sessions", headers=headers1)
    assert [s["id"] for s in after.json()] == [sid1]

    # The revoked session's access token no longer authenticates.
    denied = client.get("/api/v1/auth/sessions", headers={"Authorization": f"Bearer {token2}"})
    assert denied.status_code == 401, denied.text


def test_settings_revisions_record_and_restore(client, db_session):
    headers = _owner(client, db_session)

    first = client.patch(
        "/api/v1/business-settings/shop",
        json={"salonName": "الاسم الأول"},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    v2 = first.json()["version"]

    second = client.patch(
        "/api/v1/business-settings/shop",
        json={"salonName": "الاسم الثاني"},
        headers=headers,
    )
    assert second.status_code == 200, second.text

    revisions = client.get("/api/v1/business-settings/revisions?limit=10", headers=headers)
    assert revisions.status_code == 200, revisions.text
    items = revisions.json()["items"]
    assert len(items) >= 2
    target = next(i for i in items if i["version"] == v2)
    assert target["id"]

    restored = client.post(
        f"/api/v1/business-settings/revisions/{target['id']}/restore",
        headers=headers,
    )
    assert restored.status_code == 200, restored.text
    # Restoring v2 undoes the v3 change: salon_name returns to the pre-v2
    # value is NOT the point — restoring revision v2 applies ITS old values,
    # i.e. the value before v2 was saved. The current name must therefore
    # no longer be the v3 name, and a new version is minted.
    assert restored.json()["salonName"] != "الاسم الثاني"
    assert restored.json()["version"] > second.json()["version"]

    missing = client.post(
        "/api/v1/business-settings/revisions/999999/restore",
        headers=headers,
    )
    assert missing.status_code == 404, missing.text


def test_manager_cannot_restore_revision(client, db_session):
    headers = _owner(client, db_session)
    put = client.patch(
        "/api/v1/business-settings/shop",
        json={"salonName": "قابل للاسترجاع"},
        headers=headers,
    )
    assert put.status_code == 200, put.text
    revs = client.get("/api/v1/business-settings/revisions", headers=headers).json()["items"]
    assert revs

    make_user(db_session, username="mgr1", password="Manager123", role="manager")
    resp = client.post(
        f"/api/v1/business-settings/revisions/{revs[0]['id']}/restore",
        headers=auth_headers(client, "mgr1", "Manager123"),
    )
    assert resp.status_code == 403, resp.text


def test_alert_ack_and_snooze_hide_then_resurface(client, db_session):
    from app.models.notification import Notification

    headers = _owner(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    note = Notification(user_id=owner.id, title="تنبيه اختبار", message="رسالة", is_read=False)
    db_session.add(note)
    db_session.commit()
    key = f"notification-{note.id}"

    before = client.get("/api/v1/owner/alerts", headers=headers).json()
    assert any(a["key"] == key for a in before["alerts"])

    acked = client.post(
        "/api/v1/owner/alerts/ack",
        json={"key": key, "snoozeMinutes": 1440},
        headers=headers,
    )
    assert acked.status_code == 200, acked.text
    assert acked.json()["snoozed_until"]

    hidden = client.get("/api/v1/owner/alerts", headers=headers).json()
    assert all(a["key"] != key for a in hidden["alerts"])
    assert hidden["counts"]["total"] == before["counts"]["total"] - 1

    removed = client.delete(f"/api/v1/owner/alerts/ack/{key}", headers=headers)
    assert removed.json()["removed"] is True

    back = client.get("/api/v1/owner/alerts", headers=headers).json()
    assert any(a["key"] == key for a in back["alerts"])


def test_legacy_audit_writer_lands_in_canonical_log(client, db_session):
    from app.crud.core_business import create_audit_log
    from app.models.activity_log import ActivityLog as CanonicalLog

    headers = _owner(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    create_audit_log(
        db_session,
        action="TEST_LEGACY_AUDIT",
        entity_name="Widget",
        entity_id="7",
        user_id=owner.id,
        new_values={"status": "ok"},
    )
    row = (
        db_session.query(CanonicalLog)
        .filter(CanonicalLog.action == "TEST_LEGACY_AUDIT")
        .first()
    )
    assert row is not None
    assert row.entity_type == "Widget"
    assert row.entity_id == 7

    listed = client.get("/api/v1/audit/", headers=headers)
    assert listed.status_code == 200, listed.text
    mapped = [r for r in listed.json() if r["action"] == "TEST_LEGACY_AUDIT"]
    assert mapped and mapped[0]["entity_name"] == "Widget"


def test_activity_logs_export_csv(client, db_session):
    from app.services.activity_log_service import log_activity

    headers = _owner(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    log_activity(
        db_session,
        user_id=owner.id,
        action="create",
        entity_type="invoice",
        entity_id="42",
        description="export me",
    )

    resp = client.get("/api/v1/activity-logs/export?locale=en", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("text/csv")
    assert int(resp.headers["x-export-total"]) >= 1
    body = resp.text
    assert "User,Action,Entity,Description,Timestamp" in body
    assert "export me" in body


def test_loyalty_preview_quantifies_balance_impact(client, db_session):
    from datetime import timedelta
    from decimal import Decimal

    from app.core.clock import utc_now_naive
    from app.models.business_settings import BusinessSettings
    from app.models.customer import Customer

    headers = _owner(client, db_session)
    row = db_session.query(BusinessSettings).first()
    if row is None:
        row = BusinessSettings(id=1, salon_name="SalonPro")
        db_session.add(row)
    row.loyalty_settings = {
        "enabled": True,
        "points_per_egp": 0.1,
        "redemption_rate": 0.5,
        "points_expiry_months": 12,
        "tiers": [{"name": "Bronze", "min_visits": 0, "discount_percent": 0, "color": "x"}],
    }
    db_session.commit()

    db_session.add(
        Customer(
            first_name="نقاط",
            last_name="اختبار",
            phone="01099998888",
            loyalty_points=Decimal("100"),
            loyalty_points_earned_at=utc_now_naive() - timedelta(days=90),
        )
    )
    db_session.commit()

    resp = client.get(
        "/api/v1/business-settings/loyalty/preview"
        "?redemption_rate=1.0&points_per_egp=0.2&points_expiry_months=1",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["customersWithPoints"] >= 1
    assert body["currentValueEgp"] == "50.00"
    assert body["newValueEgp"] == "100.00"
    assert body["valueDeltaEgp"] == "50.00"
    assert body["pointsExpiringCustomers"] >= 1


def test_holiday_override_wins_over_weekday_pattern():
    from datetime import date, timedelta

    import pytest

    from app.core.working_hours import (
        WorkingHoursError,
        resolve_window,
        validate_working_hours,
    )

    today = date.today()
    saturday = today + timedelta(days=(5 - today.weekday()) % 7)
    iso = saturday.isoformat()

    closed = validate_working_hours(
        {
            "saturday": {"is_open": True, "open_time": "09:00", "close_time": "17:00"},
            "holidays": {iso: {"is_open": False}},
        }
    )
    assert resolve_window(closed, saturday) is None

    custom = validate_working_hours(
        {
            "saturday": {"is_open": True, "open_time": "09:00", "close_time": "17:00"},
            "holidays": {
                iso: {"is_open": True, "open_time": "12:00", "close_time": "14:00", "label": "دوام مخفف"}
            },
        }
    )
    resolved = resolve_window(custom, saturday)
    assert resolved is not None
    assert resolved[0]["open_time"] == "12:00"

    with pytest.raises(WorkingHoursError):
        validate_working_hours({"holidays": {"2026-13-40": {"is_open": False}}})


def test_holiday_invalid_date_rejected_by_api(client, db_session):
    headers = _owner(client, db_session)
    resp = client.patch(
        "/api/v1/business-settings/working-hours",
        json={
            "workingHours": {
                "monday": {"is_open": True, "open_time": "09:00", "close_time": "17:00"},
                "holidays": {"25/12/2026": {"is_open": False}},
            }
        },
        headers=headers,
    )
    assert resp.status_code == 422, resp.text


def test_alerts_limit_is_bounded(client, db_session):
    headers = _owner(client, db_session)
    too_big = client.get("/api/v1/owner/alerts?limit=100000", headers=headers)
    assert too_big.status_code == 422, too_big.text
    negative = client.get("/api/v1/owner/alerts?limit=-1", headers=headers)
    assert negative.status_code == 422, negative.text
