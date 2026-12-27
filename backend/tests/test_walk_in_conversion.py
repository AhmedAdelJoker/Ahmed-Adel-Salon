"""A converted walk-in ticket must land in the appointment world.

The queue is the walk-in's entry point; conversion used to open a bare
session (no appointment, no service line), so the ticket never appeared on
the board and POS loaded an empty cart.
"""

from decimal import Decimal

from app.models.appointment import Appointment
from app.models.appointment_service import AppointmentService
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.pos_shift import PosShift
from app.models.service import Service
from app.models.service_session import ServiceSession
from app.models.walk_in_queue import WalkInQueue
from tests.helpers import auth_headers, make_user


def _setup(client, db_session):
    cashier = make_user(db_session, username="wi_cashier", role="cashier")
    db_session.add(
        PosShift(user_id=cashier.id, status="open", opening_cash=Decimal("0"))
    )
    customer = Customer(first_name="Walk", last_name="In", phone="01006660001")
    barber = Employee(
        full_name="Walk Barber", phone_primary="01006660002", job_title="barber"
    )
    service = Service(name="Trim", price=Decimal("80"), duration_minutes=25)
    db_session.add_all([customer, barber, service])
    db_session.commit()
    for row in (customer, barber, service):
        db_session.refresh(row)
    return auth_headers(client, username="wi_cashier"), customer, barber, service


def _create_ticket(client, headers, customer, service, barber_id=None):
    payload = {
        "customer_id": customer.customer_id,
        "service_id": service.id,
        "estimated_wait_minutes": 0,
    }
    if barber_id:
        payload["assigned_barber_id"] = barber_id
    return client.post("/api/v1/walk-in-queue", json=payload, headers=headers)


def test_conversion_creates_appointment_and_linked_session(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    created = _create_ticket(client, headers, customer, service, barber.id)
    assert created.status_code == 200, created.text
    ticket_id = created.json()["id"]

    converted = client.post(
        f"/api/v1/walk-in-queue/{ticket_id}/convert", headers=headers
    )
    assert converted.status_code == 200, converted.text
    body = converted.json()

    appointment = (
        db_session.query(Appointment)
        .filter(Appointment.id == body["appointment_id"])
        .one()
    )
    assert appointment.booking_source == "walk_in"
    assert appointment.barber_id == barber.id
    assert appointment.session_id == body["session_id"]

    line = (
        db_session.query(AppointmentService)
        .filter(AppointmentService.appointment_id == appointment.id)
        .one()
    )
    assert line.service_id == service.id
    assert Decimal(str(line.price_snapshot)) == Decimal("80.00")

    session = (
        db_session.query(ServiceSession)
        .filter(ServiceSession.id == body["session_id"])
        .one()
    )
    assert session.appointment_id == appointment.id

    ticket = db_session.query(WalkInQueue).filter(WalkInQueue.id == ticket_id).one()
    assert ticket.status == "converted"
    assert ticket.converted_session_id == session.id


def test_conversion_needs_an_assigned_provider(client, db_session):
    headers, customer, _barber, service = _setup(client, db_session)
    created = _create_ticket(client, headers, customer, service)
    assert created.status_code == 200, created.text

    converted = client.post(
        f"/api/v1/walk-in-queue/{created.json()['id']}/convert", headers=headers
    )

    assert converted.status_code == 400, converted.text
