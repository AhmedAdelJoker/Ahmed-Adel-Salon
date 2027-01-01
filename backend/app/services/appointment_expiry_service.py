"""Auto-cancel sweep for expired bookings.

Extracted from the `POST /appointments/auto-cancel-expired` endpoint so the
APScheduler job in `app/main.py` owns the sweep. The bookings board used to
fire this mutation merely by being opened with the "today" filter — viewing
the page changed data. The sweep now runs on the scheduler every 15 minutes;
the endpoint remains as a manual trigger with the same semantics.
"""
import logging
from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.booking_status import bump_appointment_version
from app.core.clock import salon_now
from app.models.appointment import Appointment
from app.models.customer import Customer
from app.services.appointments.status import apply_cancellation_count

logger = logging.getLogger("app.appointment_expiry")


def repair_unpayable_ready_appointments(db: Session) -> list[int]:
    """Return legacy empty sessions from `ready_for_payment` to `waiting`.

    A ready row with no active service line cannot produce an invoice: the POS
    opens an empty cart and the cashier is stuck on a card with nothing to
    charge. This repair used to run inside `GET /appointments/ready-for-payment`,
    so merely opening the payment queue mutated appointments (and any staff
    member, including a barber, could flip them for everyone). It now runs as
    part of the scheduled maintenance sweep; the GET is read-only and simply
    hides rows that cannot be charged.

    Returns the repaired appointment ids.
    """
    from app.models.appointment_service import AppointmentService

    rows = (
        db.query(Appointment)
        .filter(Appointment.status == "ready_for_payment")
        .all()
    )
    repaired: list[int] = []
    for row in rows:
        # Same predicate the GET used: a NULL flag counts as active, only an
        # explicit False means the line was removed.
        service_rows = (
            db.query(AppointmentService)
            .filter(AppointmentService.appointment_id == row.id)
            .all()
        )
        if any(svc.is_active is not False for svc in service_rows):
            continue
        row.status = "waiting"
        bump_appointment_version(row)
        repaired.append(row.id)
    if repaired:
        db.commit()
        logger.info(
            "returned %s empty ready-for-payment appointments to reception: %s",
            len(repaired),
            repaired,
        )
    return repaired


def auto_cancel_expired_appointments(db: Session) -> list[int]:
    """Cancel expired bookings and return their ids.

    - Bookings from previous days with status pending/confirmed/waiting
    - Bookings today (pending/confirmed) more than 1 hour past schedule

    Updates each affected customer's `cancellation_count` through the shared
    transition delta (entering the released family is +1), matching the
    manual cancel path's bookkeeping. Also runs the legacy ready-for-payment
    repair, so the read endpoint no longer has to mutate data.
    """
    today = salon_now().date()
    now = salon_now()
    one_hour_ago = now - timedelta(hours=1)

    expired_previous = db.query(Appointment).filter(
        Appointment.appointment_date < today,
        Appointment.status.in_(["pending", "confirmed", "waiting"]),
    ).all()

    expired_today = db.query(Appointment).filter(
        Appointment.appointment_date == today,
        Appointment.status.in_(["pending", "confirmed"]),
        Appointment.appointment_time < one_hour_ago.strftime("%H:%M:%S"),
    ).all()

    all_expired = expired_previous + expired_today

    # Fetch the distinct customer set once (identity map gives the same
    # instance back for repeated ids, which the counter increment relies on).
    customer_ids = {a.customer_id for a in all_expired if a.customer_id is not None}
    customers_by_id = {}
    if customer_ids:
        customers_by_id = {
            c.customer_id: c
            for c in db.query(Customer).filter(Customer.customer_id.in_(customer_ids)).all()
        }

    cancelled_ids: list[int] = []
    for appt in all_expired:
        previous_status = appt.status
        appt.status = "auto_cancelled"
        bump_appointment_version(appt)
        customer = customers_by_id.get(appt.customer_id)
        if customer:
            apply_cancellation_count(customer, previous_status, "auto_cancelled")
        cancelled_ids.append(appt.id)

    db.commit()
    repair_unpayable_ready_appointments(db)
    return cancelled_ids
