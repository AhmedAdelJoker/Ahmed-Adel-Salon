"""POS-08: outside-hours override and salon-wide shift visibility.

The till blocked opening a shift outside official hours even though
POST /pos-shifts/open accepts a documented supervisor override, and
GET /pos-shifts/current only ever returned the caller's own shift -- so a
manager could not see or close a cashier's abandoned shift from the POS.
"""

from app.core.clock import salon_now
from app.core.working_hours import DAY_KEYS, day_key
from app.models.business_settings import BusinessSettings
from app.models.pos_shift import PosShift
from tests.helpers import auth_headers, make_user

MANAGER = ("manager1", "cashier1")  # username, password (make_user default)


def _closed_hours(db):
    """Working hours closed for every day, so `is_within_working_hours` is False."""
    row = db.query(BusinessSettings).first()
    if row is None:
        row = BusinessSettings(salon_name="SalonPro", currency="EGP")
        db.add(row)
    now = salon_now()
    today_key = day_key(now.date())
    row.working_hours = {
        today_key: {"is_open": False, "open_time": None, "close_time": None}
    }
    for day in DAY_KEYS:
        if day != today_key:
            row.working_hours[day] = {
                "is_open": False,
                "open_time": None,
                "close_time": None,
            }
    db.commit()
    db.refresh(row)
    return row


def _manager(db):
    return make_user(db, username="manager1", role="manager")


# --- opening outside official hours ---------------------------------------


def test_manager_opens_outside_hours_with_reason(client, db_session):
    _manager(db_session)
    _closed_hours(db_session)

    resp = client.post(
        "/api/v1/pos-shifts/open",
        json={
            "opening_cash": 150,
            "override_hours": True,
            "override_reason": "جرد نهاية الشهر",
        },
        headers=auth_headers(client, "manager1"),
    )

    assert resp.status_code == 200, resp.text
    shift = db_session.query(PosShift).one()
    assert "جرد نهاية الشهر" in (shift.opening_note or "")


def test_override_without_reason_is_rejected(client, db_session):
    _manager(db_session)
    _closed_hours(db_session)

    resp = client.post(
        "/api/v1/pos-shifts/open",
        json={"opening_cash": 0, "override_hours": True},
        headers=auth_headers(client, "manager1"),
    )

    assert resp.status_code == 400, resp.text
    assert "سبب" in resp.json()["detail"]


def test_cashier_cannot_override_outside_hours(client, db_session):
    make_user(db_session)  # default cashier1
    _closed_hours(db_session)

    resp = client.post(
        "/api/v1/pos-shifts/open",
        json={
            "opening_cash": 0,
            "override_hours": True,
            "override_reason": "أريد البيع",
        },
        headers=auth_headers(client),
    )

    assert resp.status_code == 403, resp.text
    assert db_session.query(PosShift).count() == 0


# --- salon-wide current shift --------------------------------------------


def test_manager_sees_and_closes_the_cashier_shift(client, db_session):
    make_user(db_session)  # cashier1
    _manager(db_session)
    opened = client.post(
        "/api/v1/pos-shifts/open",
        json={"opening_cash": 100},
        headers=auth_headers(client),
    )
    assert opened.status_code == 200, opened.text
    shift_id = opened.json()["id"]

    current = client.get(
        "/api/v1/pos-shifts/current", headers=auth_headers(client, "manager1")
    )
    assert current.status_code == 200, current.text
    assert current.json()["id"] == shift_id

    stats = client.get(
        "/api/v1/pos-shifts/current/stats", headers=auth_headers(client, "manager1")
    )
    assert stats.status_code == 200, stats.text
    assert stats.json()["shift_id"] == shift_id

    closed = client.post(
        f"/api/v1/pos-shifts/{shift_id}/close",
        json={"counted_cash": 100},
        headers=auth_headers(client, "manager1"),
    )
    assert closed.status_code == 200, closed.text


def test_cashier_cannot_see_or_close_another_cashiers_shift(client, db_session):
    make_user(db_session)  # cashier1
    make_user(db_session, username="cashier2", role="cashier")
    opened = client.post(
        "/api/v1/pos-shifts/open",
        json={"opening_cash": 100},
        headers=auth_headers(client),
    )
    assert opened.status_code == 200, opened.text
    shift_id = opened.json()["id"]

    current = client.get(
        "/api/v1/pos-shifts/current", headers=auth_headers(client, "cashier2")
    )
    assert current.status_code == 200, current.text
    assert current.json() is None

    closed = client.post(
        f"/api/v1/pos-shifts/{shift_id}/close",
        json={"counted_cash": 100},
        headers=auth_headers(client, "cashier2"),
    )
    assert closed.status_code == 403, closed.text
