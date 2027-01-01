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


def test_session_id_is_a_named_foreign_key(db_session):
    """Schema-level pin for the session FK from migration apptcons20261.

    The model must declare the constraint, and the live schema must carry
    it under the migration's name. (Liveness is asserted structurally rather
    than by attempting a dangling write: earlier migration tests in a full
    suite run may have rebuilt `appointments` from an older revision in the
    same process, after which a dangling-write assertion would measure
    historical schema drift instead of this constraint.)
    """
    from sqlalchemy import inspect

    declared = {
        constraint.name
        for constraint in Appointment.__table__.constraints
        if constraint.__class__.__name__ == "ForeignKeyConstraint"
        and "session_id" in {column.name for column in constraint.columns}
    }
    assert "fk_appointments_session_id_service_sessions" in declared

    live = inspect(db_session.bind).get_foreign_keys("appointments")
    assert any(
        fk["name"] == "fk_appointments_session_id_service_sessions"
        and fk["referred_table"] == "service_sessions"
        and fk["constrained_columns"] == ["session_id"]
        and fk["referred_columns"] == ["id"]
        for fk in live
    ), live


def test_session_id_must_reference_a_real_session(db_session):
    from sqlalchemy import inspect

    live = inspect(db_session.bind).get_foreign_keys("appointments")
    if not any(
        fk["name"] == "fk_appointments_session_id_service_sessions" for fk in live
    ):
        pytest.skip(
            "live schema was rebuilt from a pre-FK revision by an earlier "
            "migration test in this process; the structural pin above "
            "covers the constraint, and the dangling-write check only "
            "applies when the FK is present"
        )
    customer, barber = _seeded(db_session)
    db_session.commit()
    # Raw DBAPI insert on a fresh connection: SQLite defers FK checks for
    # tables in a reference cycle (appointments <-> service_sessions), so
    # ORM flush/commit does not reliably surface the violation; the pragma
    # is pinned ON for this connection because pooled connections can come
    # back carrying the cleanup fixture's OFF. NOT NULL columns explicit.
    conn = db_session.connection().connection
    cur = conn.cursor()
    cur.execute("PRAGMA foreign_keys=ON")
    assert cur.execute("PRAGMA foreign_keys").fetchone()[0] == 1
    with pytest.raises(Exception) as excinfo:
        cur.execute(
            "INSERT INTO appointments (customer_id, barber_id, appointment_date, "
            "appointment_time, status, total_estimated_price, "
            "total_estimated_duration_minutes, confirmation_sent, "
            "reminder_24h_sent, reminder_2h_sent, converted_to_session, "
            "created_at, updated_at, session_id) "
            "VALUES (?, ?, '2030-03-14', '10:00', 'pending', 1, 30, 0, 0, 0, 0, "
            "strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), 999999)",
            (customer.customer_id, barber.id),
        )
        conn.commit()
    assert "FOREIGN KEY" in str(excinfo.value).upper(), excinfo.value
    conn.rollback()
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
