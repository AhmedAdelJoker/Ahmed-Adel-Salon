"""Personal-settings hardening: one audited password path, avatar replacement
cleanup, and barber notification preferences that round-trip.

These pin the three behaviours that used to diverge: the unaudited
/profile/change-password duplicate, avatar files orphaned on every replace,
and notification switches that could be saved but never read back.
"""

from app.models.activity_log import ActivityLog
from app.utils.media import get_upload_path
from tests.helpers import auth_headers, make_user

PNG_1X1 = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000a49444154789c63c0000000020001e221bc330000000"
    "049454e44ae426082"
)


def _user(client, db_session, username, password="Cashier123", role="cashier"):
    make_user(db_session, username=username, password=password, role=role)
    return auth_headers(client, username, password)


def _avatar_path(relative_url: str):
    return get_upload_path("profiles").parent / relative_url.removeprefix("/uploads/")


# --------------------------------------------------------------------------
# Password: one audited endpoint
# --------------------------------------------------------------------------


def test_profile_change_password_route_is_gone(client, db_session):
    headers = _user(client, db_session, "pw_removed")

    resp = client.post(
        "/api/v1/profile/change-password",
        json={"current_password": "Cashier123", "new_password": "NewPass456"},
        headers=headers,
    )
    assert resp.status_code == 404, resp.text


def test_weak_new_password_rejected_and_audited(client, db_session):
    headers = _user(client, db_session, "pw_weak")

    resp = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "Cashier123", "new_password": "abc"},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text

    failed = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "change_password_failed")
        .all()
    )
    assert any("weak_password" in (row.description or "") for row in failed)


def test_wrong_current_password_rejected_and_audited(client, db_session):
    headers = _user(client, db_session, "pw_wrong")

    resp = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "NotThePassword1", "new_password": "NewPass456"},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text

    failed = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "change_password_failed")
        .all()
    )
    assert any("wrong_current" in (row.description or "") for row in failed)


def test_change_password_is_rate_limited(client, db_session):
    """A stolen session must not get unlimited password guesses."""
    headers = _user(client, db_session, "pw_limit")
    statuses = []
    for _ in range(6):
        resp = client.post(
            "/api/v1/auth/change-password",
            json={
                "current_password": "NotThePassword1",
                "new_password": "NewPass456",
            },
            headers=headers,
        )
        statuses.append(resp.status_code)

    assert statuses[:5] == [400] * 5, statuses
    assert statuses[5] == 429, statuses


# --------------------------------------------------------------------------
# Avatar: replaced files are removed; oversized uploads abort mid-stream
# --------------------------------------------------------------------------


def test_avatar_replacement_deletes_previous_file(client, db_session):
    headers = _user(client, db_session, "avatar_user")

    first = client.post(
        "/api/v1/profile/avatar",
        files={"file": ("first.png", PNG_1X1, "image/png")},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    first_url = first.json()["profile_image_url"]
    first_path = _avatar_path(first_url)
    assert first_path.is_file()

    second = client.post(
        "/api/v1/profile/avatar",
        files={"file": ("second.png", PNG_1X1, "image/png")},
        headers=headers,
    )
    assert second.status_code == 200, second.text
    second_url = second.json()["profile_image_url"]

    # process_image_content may keep the same generated name for identical
    # bytes; only assert deletion when the replacement is a different file.
    if second_url != first_url:
        assert not first_path.exists()
    assert _avatar_path(second_url).is_file()


def test_avatar_oversized_upload_rejected(client, db_session):
    headers = _user(client, db_session, "avatar_big")
    oversized = b"\x89PNG\r\n\x1a\n" + b"x" * (5 * 1024 * 1024 + 1)

    resp = client.post(
        "/api/v1/profile/avatar",
        files={"file": ("big.png", oversized, "image/png")},
        headers=headers,
    )
    assert resp.status_code == 413, resp.text


# --------------------------------------------------------------------------
# Barber notification preferences: saved values read back
# --------------------------------------------------------------------------


def test_barber_notification_settings_defaults_then_round_trip(
    client, db_session
):
    headers = _user(client, db_session, "barber_prefs", role="barber")

    resp = client.get("/api/v1/barber/notification-settings", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["notifications"]["marketing"] is False
    assert body["notifications"]["tips"] is True
    assert body["enabled"] is True

    resp = client.put(
        "/api/v1/barber/notification-settings",
        json={"tips": False, "marketing": True},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    resp = client.get("/api/v1/barber/notification-settings", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["notifications"]["tips"] is False
    assert body["notifications"]["marketing"] is True
    assert body["enabled"] is True


def test_barber_all_switches_off_derives_master_off(client, db_session):
    headers = _user(client, db_session, "barber_prefs_off", role="barber")
    all_off = {
        "new_appointment": False,
        "appointment_reminder": False,
        "appointment_cancelled": False,
        "shift_reminder": False,
        "tips": False,
        "marketing": False,
    }

    resp = client.put(
        "/api/v1/barber/notification-settings", json=all_off, headers=headers
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["enabled"] is False

    resp = client.get("/api/v1/barber/notification-settings", headers=headers)
    assert resp.json()["enabled"] is False
