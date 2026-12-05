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

from app.core.clock import salon_now
from app.models.employee import Employee
from app.models.employee_presence_log import EmployeePresenceLog
from tests.helpers import auth_headers, make_user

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
        work_days_json=[salon_now().date().weekday()],
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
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
