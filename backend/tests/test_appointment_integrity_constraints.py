"""DB-level integrity for appointments (migration apptcons20261).

The test database is built from the models via create_all, so these tests
pin the model-side constraints the migration mirrors: the session FK, the
booking_source vocabulary, and the appointment-service line floors.
"""
from datetime import date, time
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.appointment import Appointment
from app.models.appointment_service import AppointmentService
from tests.test_appointments import _seed_barber
from tests.test_dashboard import _seed_customer

DAY = date(2030, 3, 14)


def _seeded(db_session):
    customer = _seed_customer(db_session, phone="01007770003")
    barber = _seed_barber(db_session)
    return customer, barber


def _appointment(db_session, customer, barber, *, at="10:00", **overrides):
    appt = Appointment(
        customer_id=customer.customer_id,
        barber_id=barber.id,
        appointment_date=DAY,
        appointment_time=time.fromisoformat(at),
        status="pending",
        total_estimated_price=Decimal("100"),
        total_estimated_duration_minutes=30,
        **overrides,
    )
    db_session.add(appt)
    return appt


def test_session_id_must_reference_a_real_session(db_session):
    customer, barber = _seeded(db_session)
    _appointment(db_session, customer, barber, session_id=999999)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_session_id_none_and_valid_values_are_accepted(db_session):
    customer, barber = _seeded(db_session)
    _appointment(db_session, customer, barber, at="10:00", session_id=None)
    db_session.commit()

    for index, source in enumerate(("shop", "online", "walk_in")):
        appt = _appointment(
            db_session,
            customer,
            barber,
            at=f"11:{index:02d}",
            booking_source=source,
        )
        db_session.commit()
        assert appt.id is not None
        db_session.delete(appt)
        db_session.commit()


def test_booking_source_outside_vocabulary_is_rejected(db_session):
    customer, barber = _seeded(db_session)
    _appointment(db_session, customer, barber, booking_source="carrier_pigeon")
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()
    assert db_session.query(Appointment).count() == 0


def test_service_line_floors_are_enforced(db_session):
    customer, barber = _seeded(db_session)
    appt = _appointment(db_session, customer, barber)
    db_session.commit()
    db_session.refresh(appt)

    base = dict(
        appointment_id=appt.id,
        service_name_snapshot="Cut",
        price_snapshot=Decimal("100"),
        duration_snapshot_minutes=30,
        quantity=1,
    )

    for mutation in (
        {"quantity": 0},
        {"price_snapshot": Decimal("-1")},
        {"duration_snapshot_minutes": -5},
    ):
        db_session.add(AppointmentService(**{**base, **mutation}))
        with pytest.raises(IntegrityError):
            db_session.commit()
        db_session.rollback()

    db_session.add(AppointmentService(**base))
    db_session.commit()
    assert db_session.query(AppointmentService).count() == 1
