"""Converting a waiting ticket is a booking write: same slot rules.

Before this, conversion created an appointment with no chair check, no shop
hours and no race handling, so a ticket could double-book a barber or 500.
"""

import json
from datetime import date, datetime, time, timedelta

from app.models.appointment import Appointment
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.waitlist_entry import WaitlistEntry
from tests.helpers import auth_headers, make_user
from tests.test_appointments import _seed_barber, _seed_service
from tests.test_dashboard import _seed_customer


def _tomorrow() -> date:
    return date.today() + timedelta(days=1)


def _setup(client, db_session):
    make_user(db_session, username="wl_cashier", role="cashier")
    customer = _seed_customer(db_session, phone="01004440001")
    barber = _seed_barber(db_session)
    service = _seed_service(db_session)
    entry = WaitlistEntry(
        customer_id=customer.customer_id,
        preferred_date=_tomorrow(),
        service_ids=json.dumps([service.id]),
        status="waiting",
    )
    db_session.add(entry)
    db_session.commit()
    db_session.refresh(entry)
    return auth_headers(client, username="wl_cashier"), entry, barber, customer


def _convert(client, headers, entry_id, barber_id, at="10:00"):
    return client.post(
        f"/api/v1/waitlist/{entry_id}/convert",
        json={
            "barber_id": barber_id,
            "appointment_date": _tomorrow().isoformat(),
            "appointment_time": at,
        },
        headers=headers,
    )


def test_conversion_creates_the_appointment(client, db_session):
    headers, entry, barber, _customer = _setup(client, db_session)

    resp = _convert(client, headers, entry.id, barber.id)

    assert resp.status_code == 200, resp.text
    appointment = db_session.query(Appointment).one()
    assert appointment.barber_id == barber.id
    db_session.refresh(entry)
    assert entry.status == "booked"


def test_conversion_refuses_an_overlapping_slot(client, db_session):
    headers, entry, barber, customer = _setup(client, db_session)
    db_session.add(
        Appointment(
            customer_id=customer.customer_id,
            barber_id=barber.id,
            appointment_date=_tomorrow(),
            appointment_time=time(10, 0),
            status="confirmed",
            total_estimated_duration_minutes=30,
        )
    )
    db_session.commit()

    # 10:15 overlaps 10:00-10:30 even though it is not the same start time,
    # so only the under-lock interval check can catch it.
    resp = _convert(client, headers, entry.id, barber.id, at="10:15")

    assert resp.status_code == 409, resp.text
    assert db_session.query(Appointment).count() == 1
    db_session.refresh(entry)
    assert entry.status == "waiting"


def test_conversion_refuses_a_non_provider(client, db_session):
    headers, entry, _barber, _customer = _setup(client, db_session)
    desk = Employee(
        full_name="Front Desk",
        phone_primary="01003334444",
        job_title="cashier",
    )
    db_session.add(desk)
    db_session.commit()
    db_session.refresh(desk)

    resp = _convert(client, headers, entry.id, desk.id)

    assert resp.status_code == 400, resp.text
    assert db_session.query(Appointment).count() == 0
