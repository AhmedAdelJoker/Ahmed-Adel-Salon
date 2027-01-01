"""Expiry sweep service: scheduler-owned auto-cancel of stale bookings.

The sweep used to live only behind POST /appointments/auto-cancel-expired,
which the bookings board fired on load. It now runs as a scheduled job
(`scheduled_appointment_expiry` in app/main.py); the endpoint delegates to
this service. These tests pin the sweep semantics directly.
"""
from datetime import time, timedelta
from decimal import Decimal

from app.core.clock import salon_now
from app.models.appointment import Appointment
from app.services.appointment_expiry_service import auto_cancel_expired_appointments
from tests.test_appointments import _seed_barber
from tests.test_dashboard import _seed_customer


def _booking(db_session, customer, barber, day, at, status="pending"):
    appt = Appointment(
        customer_id=customer.customer_id,
        barber_id=barber.id,
        appointment_date=day,
        appointment_time=at,
        status=status,
        total_estimated_price=Decimal("100"),
        total_estimated_duration_minutes=30,
    )
    db_session.add(appt)
    db_session.commit()
    db_session.refresh(appt)
    return appt


def test_sweep_cancels_stale_bookings_only(db_session):
    customer = _seed_customer(db_session, phone="01007770001")
    barber = _seed_barber(db_session)
    now = salon_now()
    today = now.date()
    stale_today_dt = now - timedelta(hours=2)

    previous_day = _booking(db_session, customer, barber, today - timedelta(days=1), time(10, 0))
    stale_today = _booking(db_session, customer, barber, stale_today_dt.date(), stale_today_dt.time())
    future = _booking(db_session, customer, barber, today + timedelta(days=1), time(10, 0))
    already_done = _booking(
        db_session, customer, barber, today - timedelta(days=1), time(12, 0), status="done"
    )

    cancelled = auto_cancel_expired_appointments(db_session)

    assert previous_day.id in cancelled
    assert stale_today.id in cancelled
    assert future.id not in cancelled
    assert already_done.id not in cancelled

    db_session.refresh(previous_day)
    db_session.refresh(customer)
    assert previous_day.status == "auto_cancelled"
    assert customer.cancellation_count == 2

    # Idempotent: a second sweep finds nothing left to cancel.
    assert auto_cancel_expired_appointments(db_session) == []
