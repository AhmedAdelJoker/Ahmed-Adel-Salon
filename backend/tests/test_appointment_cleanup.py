"""The cancelled-appointments purge is owner-only, confirmed and reference-safe.

Hard delete is irreversible: an appointment carrying an invoice, a session or
a converted waitlist entry must survive even when old and cancelled, while a
truly orphaned one is removed together with its service lines and history.
"""

from datetime import datetime, timedelta

from app.core.clock import utc_now_naive
from app.models.activity_log import ActivityLog
from app.models.appointment import Appointment
from app.models.appointment_service import AppointmentService
from app.models.appointment_status_history import AppointmentStatusHistory
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.service_session import ServiceSession
from tests.helpers import auth_headers, make_user

OLD = utc_now_naive() - timedelta(days=40)


def _seed(db_session):
    cashier = make_user(db_session, username="clean_cashier", role="cashier")
    owner = make_user(db_session, username="clean_owner", role="owner")
    customer = Customer(first_name="Clean", last_name="Up", phone="01005550001")
    barber = Employee(full_name="Clean Barber", phone_primary="01005550002", job_title="barber")
    db_session.add_all([customer, barber])
    db_session.commit()
    db_session.refresh(customer)
    db_session.refresh(barber)

    def appt(hour: int) -> Appointment:
        row = Appointment(
            customer_id=customer.customer_id,
            barber_id=barber.id,
            appointment_date=OLD.date(),
            appointment_time=datetime(2026, 1, 1, hour).time(),
            status="cancelled",
            updated_at=OLD,
        )
        db_session.add(row)
        db_session.commit()
        db_session.refresh(row)
        return row

    orphan = appt(9)
    invoiced = appt(10)
    with_session = appt(11)

    db_session.add_all(
        [
            AppointmentService(
                appointment_id=orphan.id,
                service_name_snapshot="Cut",
                price_snapshot=100,
                duration_snapshot_minutes=30,
            ),
            AppointmentStatusHistory(
                appointment_id=orphan.id,
                from_status="waiting",
                to_status="cancelled",
                changed_by_user_id=cashier.id,
            ),
            Invoice(
                invoice_no="INV-CLEAN-1",
                customer_id=customer.customer_id,
                appointment_id=invoiced.id,
                subtotal_amount=100,
                total_amount=100,
            ),
            ServiceSession(
                appointment_id=with_session.id,
                customer_id=customer.customer_id,
                barber_id=barber.id,
            ),
        ]
    )
    db_session.commit()
    return {
        "cashier": cashier,
        "owner": owner,
        "orphan": orphan.id,
        "invoiced": invoiced.id,
        "with_session": with_session.id,
    }


def test_cleanup_is_owner_only(client, db_session):
    seeded = _seed(db_session)

    response = client.post(
        "/api/v1/appointments/cleanup-cancelled?confirm=true",
        headers=auth_headers(client, username="clean_cashier"),
    )

    assert response.status_code == 403, response.text
    assert db_session.get(Appointment, seeded["orphan"]) is not None


def test_cleanup_requires_confirmation(client, db_session):
    seeded = _seed(db_session)

    response = client.post(
        "/api/v1/appointments/cleanup-cancelled",
        headers=auth_headers(client, username="clean_owner"),
    )

    assert response.status_code == 400, response.text
    assert db_session.get(Appointment, seeded["orphan"]) is not None


def test_cleanup_deletes_only_orphans_and_audits(client, db_session):
    seeded = _seed(db_session)

    response = client.post(
        "/api/v1/appointments/cleanup-cancelled?confirm=true",
        headers=auth_headers(client, username="clean_owner"),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["deleted"] == 1
    assert body["skipped"] == 2

    db_session.expire_all()
    assert db_session.get(Appointment, seeded["orphan"]) is None
    # The children of the deleted row went with it.
    assert (
        db_session.query(AppointmentService)
        .filter(AppointmentService.appointment_id == seeded["orphan"])
        .count()
        == 0
    )
    assert (
        db_session.query(AppointmentStatusHistory)
        .filter(AppointmentStatusHistory.appointment_id == seeded["orphan"])
        .count()
        == 0
    )
    # Financial / operational references keep their appointment.
    assert db_session.get(Appointment, seeded["invoiced"]) is not None
    assert db_session.get(Appointment, seeded["with_session"]) is not None
    assert db_session.query(Invoice).filter(Invoice.appointment_id == seeded["invoiced"]).count() == 1
    assert (
        db_session.query(ServiceSession)
        .filter(ServiceSession.appointment_id == seeded["with_session"])
        .count()
        == 1
    )
    assert (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "CLEANUP_CANCELLED_APPOINTMENTS")
        .count()
        == 1
    )
