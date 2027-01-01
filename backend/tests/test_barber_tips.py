"""The barber's tip is a financial record, not a note.

The tip endpoint used to append a text line to `appointments.notes`: a second
tap added a second line, nothing could query or report the total, and the
field every board renders collected free text. It now upserts one row per
appointment in `appointment_tips`, and `/barber/earnings-summary` reports the
period totals from that table.
"""
from datetime import datetime
from decimal import Decimal

from app.core.clock import salon_now, salon_to_utc_naive
from app.models.appointment import Appointment
from app.models.appointment_tip import AppointmentTip
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.user import User
from tests.helpers import auth_headers, make_user

from fastapi import status as http_status


def _barber(db_session, username):
    make_user(db_session, username=username, role="barber")
    user = db_session.query(User).filter(User.username == username).first()
    employee = Employee(
        full_name=f"Barber {username}",
        phone_primary=f"010{abs(hash(username)) % 10**10:010d}",
        job_title="barber",
        commission_rate=Decimal("15"),
    )
    db_session.add(employee)
    db_session.commit()
    user.barber_id = employee.id
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user, employee


def _appointment(db_session, employee, status="waiting"):
    customer = Customer(
        first_name="Tip", last_name="Customer", phone=f"010{abs(hash(str(employee.id))) % 10**8:08d}"
    )
    db_session.add(customer)
    db_session.commit()
    apt = Appointment(
        customer_id=customer.customer_id,
        barber_id=employee.id,
        appointment_date=salon_now().date(),
        appointment_time=datetime.strptime("12:00", "%H:%M").time(),
        status=status,
        notes="",
        total_estimated_price=Decimal("100"),
    )
    db_session.add(apt)
    db_session.commit()
    db_session.refresh(apt)
    return apt


def _tip(db_session, apt, employee, amount, when=None):
    now = salon_now()
    tip = AppointmentTip(
        appointment_id=apt.id,
        employee_id=employee.id,
        amount=Decimal(str(amount)),
        created_at=salon_to_utc_naive(when or datetime(now.year, now.month, now.day, 13)),
    )
    db_session.add(tip)
    db_session.commit()
    db_session.refresh(tip)
    return tip


# --------------------------------------------------------------------------
# the tip endpoint: upsert, not append
# --------------------------------------------------------------------------

def test_tip_is_recorded_once_and_updated_not_duplicated(client, db_session):
    user, employee = _barber(db_session, "tip_once")
    apt = _appointment(db_session, employee)
    headers = auth_headers(client, "tip_once")

    first = client.post(
        f"/api/v1/barber/appointments/{apt.id}/tip", json={"amount": 20}, headers=headers
    )
    assert first.status_code == http_status.HTTP_200_OK, first.text

    # A double tap (or a re-submitted dialog) must update, not append a row.
    second = client.post(
        f"/api/v1/barber/appointments/{apt.id}/tip", json={"amount": 35}, headers=headers
    )
    assert second.status_code == http_status.HTTP_200_OK, second.text

    rows = db_session.query(AppointmentTip).all()
    assert len(rows) == 1, resp_text(db_session)
    assert rows[0].amount == Decimal("35")


def test_tip_does_not_touch_appointment_notes(client, db_session):
    user, employee = _barber(db_session, "tip_notes")
    apt = _appointment(db_session, employee)
    headers = auth_headers(client, "tip_notes")

    client.post(
        f"/api/v1/barber/appointments/{apt.id}/tip", json={"amount": 15}, headers=headers
    )
    db_session.refresh(apt)
    # The notes field belonged to reception; the tip has its own row now.
    assert apt.notes == ""


def test_tip_on_another_barbers_appointment_is_refused(client, db_session):
    _, owner = _barber(db_session, "tip_owner")
    _barber(db_session, "tip_stranger")
    apt = _appointment(db_session, owner)
    headers = auth_headers(client, "tip_stranger")

    resp = client.post(
        f"/api/v1/barber/appointments/{apt.id}/tip", json={"amount": 50}, headers=headers
    )
    assert resp.status_code == http_status.HTTP_403_FORBIDDEN
    assert db_session.query(AppointmentTip).count() == 0


def test_read_tip_returns_zero_when_none_and_amount_when_set(client, db_session):
    user, employee = _barber(db_session, "tip_read")
    apt = _appointment(db_session, employee)
    headers = auth_headers(client, "tip_read")

    empty = client.get(f"/api/v1/barber/appointments/{apt.id}/tip", headers=headers)
    assert empty.status_code == http_status.HTTP_200_OK, empty.text
    assert empty.json()["tip"] == 0

    client.post(
        f"/api/v1/barber/appointments/{apt.id}/tip", json={"amount": 12.5}, headers=headers
    )
    filled = client.get(f"/api/v1/barber/appointments/{apt.id}/tip", headers=headers)
    assert filled.json()["tip"] == 12.5


# --------------------------------------------------------------------------
# the earnings summary reports tips from the table
# --------------------------------------------------------------------------

def test_earnings_summary_reports_tip_totals(client, db_session):
    user, employee = _barber(db_session, "tip_summary")
    apt = _appointment(db_session, employee)
    _tip(db_session, apt, employee, 40)
    headers = auth_headers(client, "tip_summary")

    resp = client.get("/api/v1/barber/earnings-summary", headers=headers)

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    body = resp.json()
    assert body["tips_today"] == 40.0
    assert body["tips_week"] == 40.0
    assert body["tips_month"] == 40.0


def test_earnings_summary_tips_exclude_other_barbers(client, db_session):
    _, mine = _barber(db_session, "tip_mine")
    _, theirs = _barber(db_session, "tip_theirs")
    _tip(db_session, _appointment(db_session, mine), mine, 10)
    _tip(db_session, _appointment(db_session, theirs), theirs, 500)
    headers = auth_headers(client, "tip_mine")

    resp = client.get("/api/v1/barber/earnings-summary", headers=headers)

    assert resp.json()["tips_today"] == 10.0


def resp_text(db_session) -> str:
    rows = db_session.query(AppointmentTip).all()
    return str([(r.appointment_id, str(r.amount)) for r in rows])