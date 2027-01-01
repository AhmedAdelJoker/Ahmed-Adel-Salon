"""A public booking that loses the race must read as a 409, never a 500.

The availability probe is read-only, so two public requests can both see the
chair as free. The write path locks the candidate chairs before deciding and
translates the slot unique-violation at flush time. This test simulates the
stale read (the probe still says "free" while the slot is taken) and pins the
backstop: a structured APPOINTMENT_SLOT_CONFLICT, and no second row.
"""

from datetime import date, datetime, timedelta
from decimal import Decimal

from app.models.appointment import Appointment
from app.models.business_settings import BusinessSettings
from app.models.customer import Customer
from tests.test_appointments import _seed_barber, _seed_service


def _publish_site(db_session):
    db_session.add(
        BusinessSettings(
            salon_name="Race Salon",
            currency="EGP",
            public_slug="race-salon",
            public_site_published_at=datetime.now(),
            public_site_snapshot={
                "salon_name": "Race Salon",
                "shop_phone": "01000000000",
                "public_slug": "race-salon",
            },
        )
    )
    db_session.commit()


def _booking_day():
    day = date.today() + timedelta(days=2)
    while day.weekday() == 4:  # Friday: the scheduler treats it as closed
        day += timedelta(days=1)
    return day


def test_stale_probe_on_public_booking_returns_409_and_writes_nothing(
    client, db_session, monkeypatch
):
    barber = _seed_barber(db_session)
    service = _seed_service(db_session)
    _publish_site(db_session)
    day = _booking_day()

    customer = Customer(first_name="Already", last_name="Booked", phone="01001112233")
    db_session.add(customer)
    db_session.flush()
    # The chair is already taken at 12:00 by a live appointment.
    db_session.add(
        Appointment(
            customer_id=customer.customer_id,
            barber_id=barber.id,
            appointment_date=day,
            appointment_time=datetime.strptime("12:00", "%H:%M").time(),
            status="confirmed",
            total_estimated_duration_minutes=30,
        )
    )
    db_session.commit()

    # Simulate the race window: the probe still believes the chair is free.
    monkeypatch.setattr(
        "app.services.booking_scheduler.get_available_barbers_for_slot",
        lambda *args, **kwargs: [barber],
    )

    response = client.post(
        "/api/v1/public/booking",
        json={
            "salon_slug": "race-salon",
            "first_name": "Race",
            "last_name": "Client",
            "phone": "01001234000",
            "appointment_date": day.isoformat(),
            "appointment_time": "12:00",
            "barber_id": barber.id,
            "services": [{"service_id": service.id, "quantity": 1}],
        },
    )

    assert response.status_code == 409, response.text
    assert response.json()["detail"]["code"] == "APPOINTMENT_SLOT_CONFLICT"
    db_session.expire_all()
    assert db_session.query(Appointment).count() == 1
