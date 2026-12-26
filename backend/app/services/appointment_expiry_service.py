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

logger = logging.getLogger("app.appointment_expiry")


def auto_cancel_expired_appointments(db: Session) -> list[int]:
    """Cancel expired bookings and return their ids.

    - Bookings from previous days with status pending/confirmed/waiting
    - Bookings today (pending/confirmed) more than 1 hour past schedule

    Increments each affected customer's `cancellation_count`, matching the
    manual cancel path's bookkeeping.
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
        appt.status = "auto_cancelled"
        bump_appointment_version(appt)
        customer = customers_by_id.get(appt.customer_id)
        if customer:
            current_count = getattr(customer, "cancellation_count", 0) or 0
            customer.cancellation_count = current_count + 1
        cancelled_ids.append(appt.id)

    db.commit()
    return cancelled_ids
