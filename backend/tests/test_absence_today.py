"""Contract tests for the live absence endpoints.

The clock is the shop's wall clock; the tests must not pin it (it depends on
Africa/Cairo local time). What is pinned here is the state machine:

* an employee who punched today is `present`, always;
* an employee who did nothing is either `pending` (before closing) or
  `absent` (after closing) depending on the hour — never an error;
* the month register returns one row per calendar day of the month, with
  future days marked so the calendar can render them greyed out.
"""

import calendar
import datetime as dt
import itertools

from app.core.clock import salon_now, salon_to_utc_naive
from app.models.activity_log import ActivityLog
from app.models.employee import Employee
from app.models.employee_presence_log import EmployeePresenceLog
from app.models.employee_working_hour import EmployeeWorkingHour
from app.models.notification import Notification
from app.models.user import User
from tests.helpers import auth_headers, make_user
from tests.test_attendance_engine import _seed_settings

_PHONES = itertools.count(11_000_000)


def _create_employee(db_session, full_name: str) -> Employee:
    # The employee's own schedule decides whether today is a working day, and
    # the default schedule is "every day except Friday". Pinning the day makes
    # this contract test independent of the weekday it happens to run on:
    # without it, the whole file failed every Friday while passing the rest of
    # the week.
    emp = Employee(
        full_name=full_name,
        phone_primary=str(next(_PHONES)),
        is_active=True,
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    db_session.add(
        EmployeeWorkingHour(
            employee_id=emp.id,
            day_of_week=salon_now().date().weekday(),
            start_time=dt.time(9, 0),
            end_time=dt.time(22, 0),
            is_active=True,
        )
    )
    db_session.commit()
    return emp


def test_absence_today_lists_the_employee(client, db_session):
    make_user(db_session, username="owner_a", password="Ownera123", role="owner")
    _create_employee(db_session, "غائب الفرع")
    headers = auth_headers(client, "owner_a", "Ownera123")

    resp = client.get("/api/v1/barber-presence/absence-today", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["day_open"] in (True, False)
    assert len(body["rows"]) >= 1
    states = {r["state"] for r in body["rows"]}
    assert states <= {"present", "pending", "absent", "leave", "off"}


def test_punch_flips_absent_to_present(client, db_session):
    make_user(db_session, username="owner_b", password="Ownerb123", role="owner")
    target = _create_employee(db_session, "حضور الاختبار")
    headers = auth_headers(client, "owner_b", "Ownerb123")

    resp = client.get("/api/v1/barber-presence/absence-today", headers=headers)
    assert resp.status_code == 200, resp.text
    emp_row = next(r for r in resp.json()["rows"] if r["employee_id"] == target.id)
    assert emp_row["state"] in ("pending", "absent")

    # Punch in for that employee — the endpoint reads query parameters.
    resp = client.post(
        f"/api/v1/barber-presence/register?employee_id={target.id}&status_type=in&source=manual",
        headers=headers,
    )
    assert resp.status_code in (200, 201), resp.text

    resp = client.get("/api/v1/barber-presence/absence-today", headers=headers)
    assert resp.status_code == 200, resp.text
    emp_row = next(r for r in resp.json()["rows"] if r["employee_id"] == target.id)
    assert emp_row["state"] == "present"


def test_month_register_shape(client, db_session):
    make_user(db_session, username="owner_c", password="Ownerc123", role="owner")
    _create_employee(db_session, "سجل الشهر")
    headers = auth_headers(client, "owner_c", "Ownerc123")

    today = dt.date.today()
    resp = client.get(
        f"/api/v1/barber-presence/month-register?year={today.year}&month={today.month}",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["year"] == today.year
    assert body["month"] == today.month
    assert len(body["days"]) == calendar.monthrange(today.year, today.month)[1]
    for day in body["days"]:
        assert day["date"].startswith(f"{today.year}-{today.month:02d}")
        assert "closed" in day and "future" in day
        assert day["present"] >= 0
    past_days = [d for d in body["days"] if not d["future"]]
    assert past_days, "at least one day of the month must exist"


def test_earliest_date_reports_first_recorded_salon_day(client, db_session):
    make_user(db_session, username="owner_earliest", password="Ownere123", role="owner")
    emp = _create_employee(db_session, "أول سجل")
    headers = auth_headers(client, "owner_earliest", "Ownere123")

    resp = client.get("/api/v1/barber-presence/earliest-date", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["earliest_date"] is None

    # created_at is naive UTC; 08:00 UTC on Mar 5 is 10:00 in Cairo — the
    # same salon day, so the earliest recorded day reads 2026-03-05.
    db_session.add(
        EmployeePresenceLog(
            employee_id=emp.id,
            status="in",
            source="manual",
            created_at=dt.datetime(2026, 3, 5, 8, 0, 0),
        )
    )
    db_session.commit()

    resp = client.get("/api/v1/barber-presence/earliest-date", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["earliest_date"] == "2026-03-05"


def test_month_register_reports_locked_past_month(client, db_session):
    make_user(db_session, username="owner_locked", password="Ownerl123", role="owner")
    _create_employee(db_session, "شهر مقفول")
    headers = auth_headers(client, "owner_locked", "Ownerl123")

    today = salon_now().date()
    prev_last = today.replace(day=1) - dt.timedelta(days=1)
    resp = client.get(
        f"/api/v1/barber-presence/month-register?year={prev_last.year}&month={prev_last.month}",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["month_locked"] is True
    assert body["earliest_date"] is None

    resp = client.get(
        f"/api/v1/barber-presence/month-register?year={today.year}&month={today.month}",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["month_locked"] is False


def test_history_filters_by_salon_day_not_utc_day(client, db_session):
    """A 01:00 salon punch is still the previous UTC day.

    /history used to filter with naive salon midnights against the naive
    UTC column, so the first hours of a salon day vanished from the
    requested date. The window must be the salon day in UTC terms.
    """
    make_user(db_session, username="owner_hist", password="Ownerh123", role="owner")
    emp = _create_employee(db_session, "حدود اليوم")
    headers = auth_headers(client, "owner_hist", "Ownerh123")

    log = EmployeePresenceLog(
        employee_id=emp.id,
        status="in",
        source="manual",
        created_at=salon_to_utc_naive(dt.datetime(2026, 3, 5, 1, 0)),
    )
    db_session.add(log)
    db_session.commit()
    db_session.refresh(log)

    resp = client.get(
        "/api/v1/barber-presence/history?start_date=2026-03-05&end_date=2026-03-05",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert log.id in {row["id"] for row in resp.json()}

    resp = client.get(
        "/api/v1/barber-presence/history?start_date=2026-03-04&end_date=2026-03-04",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert log.id not in {row["id"] for row in resp.json()}


def test_manual_register_writes_activity_log(client, db_session):
    """A hand-made punch must be attributable: actor, employee, type, stamp."""
    make_user(db_session, username="owner_audit", password="Ownera1234", role="owner")
    target = _create_employee(db_session, "بصمة يدوية")
    headers = auth_headers(client, "owner_audit", "Ownera1234")

    resp = client.post(
        f"/api/v1/barber-presence/register?employee_id={target.id}&status_type=in",
        headers=headers,
    )
    assert resp.status_code in (200, 201), resp.text

    rows = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "MANUAL_ATTENDANCE")
        .all()
    )
    assert len(rows) == 1
    assert str(rows[0].entity_id) == str(target.id)
    assert "بصمة يدوية" in (rows[0].description or "")


def test_compute_absence_today_marks_absent_after_close(db_session, monkeypatch):
    import app.services.attendance_service as attendance_service

    make_user(db_session, username="owner-abs-today", role="owner")
    _seed_settings(db_session)  # open 09:00-22:00 every day
    emp = _create_employee(db_session, "غائب اليوم")

    fixed = dt.datetime.combine(salon_now().date(), dt.time(23, 0))
    monkeypatch.setattr(attendance_service, "salon_now", lambda: fixed)

    payload = attendance_service.compute_absence_today(db_session)
    assert payload["day_open"] is True
    assert payload["day_ended"] is True
    row = next(r for r in payload["rows"] if r["employee_id"] == emp.id)
    assert row["scheduled"] is True
    assert row["state"] == "absent"


def test_notify_todays_absent_once_per_day(db_session, monkeypatch):
    import app.services.attendance_service as attendance_service

    make_user(db_session, username="owner-abs-notify2", role="owner")
    make_user(db_session, username="mgr-abs-notify2", role="manager")
    _seed_settings(db_session)
    emp = _create_employee(db_session, "غائب الإشعار")

    fixed = dt.datetime.combine(salon_now().date(), dt.time(23, 0))
    monkeypatch.setattr(attendance_service, "salon_now", lambda: fixed)

    result = attendance_service.notify_todays_absent(db_session)
    assert result["notified"] is True
    assert "غائب الإشعار" in result["absent"]

    manager = db_session.query(User).filter(User.username == "mgr-abs-notify2").first()
    rows = (
        db_session.query(Notification)
        .filter(Notification.user_id == manager.id, Notification.title == "غياب اليوم")
        .all()
    )
    assert len(rows) == 1
    assert emp.full_name in rows[0].message

    again = attendance_service.notify_todays_absent(db_session)
    assert again["notified"] is False
    rows = (
        db_session.query(Notification)
        .filter(Notification.user_id == manager.id, Notification.title == "غياب اليوم")
        .all()
    )
    assert len(rows) == 1


def test_notify_open_shifts_after_close(db_session, monkeypatch):
    import app.services.attendance_service as attendance_service

    make_user(db_session, username="owner-open-shifts", role="owner")
    make_user(db_session, username="mgr-open-shifts", role="manager")
    _seed_settings(db_session)  # salon day 09:00-22:00
    still_in = _create_employee(db_session, "وردية مفتوحة")
    left = _create_employee(db_session, "انصرف اليوم")
    today = salon_now().date()

    def punch(emp, hhmm, status):
        db_session.add(
            EmployeePresenceLog(
                employee_id=emp.id,
                status=status,
                source="manual",
                created_at=salon_to_utc_naive(
                    dt.datetime.combine(today, dt.time(int(hhmm[:2]), int(hhmm[3:])))
                ),
            )
        )

    punch(still_in, "09:05", "in")  # forgot to check out
    punch(left, "09:00", "in")
    punch(left, "17:00", "out")
    db_session.commit()

    fixed = dt.datetime.combine(today, dt.time(23, 0))
    monkeypatch.setattr(attendance_service, "salon_now", lambda: fixed)

    result = attendance_service.notify_open_shifts(db_session)
    assert result["notified"] is True
    assert result["open"] == ["وردية مفتوحة"]

    manager = db_session.query(User).filter(User.username == "mgr-open-shifts").first()
    rows = (
        db_session.query(Notification)
        .filter(Notification.user_id == manager.id, Notification.title == "ورديات مفتوحة")
        .all()
    )
    assert len(rows) == 1
    assert "وردية مفتوحة" in rows[0].message

    again = attendance_service.notify_open_shifts(db_session)
    assert again["notified"] is False
    rows = (
        db_session.query(Notification)
        .filter(Notification.user_id == manager.id, Notification.title == "ورديات مفتوحة")
        .all()
    )
    assert len(rows) == 1
