"""Phase 3 dashboard features: real-hours occupancy, drill-down ids, saved views.

- Occupancy capacity comes from `employee_working_hours` (one slot per worked
  hour on the weekdays present), not providers × 8 × days.
- `/owner/operating-summary` top barbers carry `id` so the cockpit can
  drill into that barber's scoped dashboard.
- The per-user saved-views store accepts kind `dashboards` for owner/admin/
  manager/accountant.
"""

from datetime import time, timedelta
from decimal import Decimal

from app.core.clock import salon_now, utc_now_naive
from app.models.appointment import Appointment
from app.models.employee_working_hour import EmployeeWorkingHour
from app.models.invoice import Invoice
from tests.test_dashboard_phase0_contracts import _customer, _employee, _headers


def _appointment(db_session, customer, employee, day, status="completed"):
    appt = Appointment(
        customer_id=customer.customer_id,
        barber_id=employee.id,
        appointment_date=day,
        appointment_time=time(10, 0),
        status=status,
        total_estimated_price=Decimal("100"),
        total_estimated_duration_minutes=30,
    )
    db_session.add(appt)
    db_session.flush()
    return appt


def test_occupancy_uses_real_working_hours(client, db_session):
    headers = _headers(client, db_session, "own_p3occ", "owner")
    barber = _employee(db_session, "Half Day Barber", "01092000001")
    yesterday = salon_now().date() - timedelta(days=1)
    # Works only yesterday's weekday, 09:00-13:00 -> 4 one-hour slots.
    db_session.add(
        EmployeeWorkingHour(
            employee_id=barber.id,
            day_of_week=yesterday.weekday(),
            start_time=time(9, 0),
            end_time=time(13, 0),
            is_active=True,
        )
    )
    customer = _customer(db_session, "01092000002")
    _appointment(db_session, customer, barber, yesterday)
    db_session.commit()

    stats = client.get(
        "/api/v1/owner/dashboard-stats", params={"period": "yesterday"}, headers=headers
    ).json()["stats"]
    # 1 booked appointment against 4 real slots (not providers*8=8).
    assert stats["occupancy"] == 25


def test_top_barbers_carry_employee_id(client, db_session):
    headers = _headers(client, db_session, "own_p3id", "owner")
    barber = _employee(db_session, "Ranked Barber", "01092000011")
    customer = _customer(db_session, "01092000012")
    db_session.add(
        Invoice(
            invoice_no="PH3-RANK",
            customer_id=customer.customer_id,
            barber_id=barber.id,
            payment_method="cash",
            subtotal_amount=Decimal("300"),
            total_amount=Decimal("300"),
            is_draft=False,
            created_at=utc_now_naive(),
        )
    )
    db_session.commit()

    body = client.get("/api/v1/owner/operating-summary", headers=headers).json()
    assert body["top_barbers"][0]["id"] == barber.id
    assert body["top_barbers"][0]["name"] == "Ranked Barber"


def test_saved_views_accept_dashboards_kind(client, db_session):
    headers = _headers(client, db_session, "own_p3sv", "owner")

    created = client.post(
        "/api/v1/saved-views",
        json={"kind": "dashboards", "name": "أسبوعي", "payload": {"period": "week"}},
        headers=headers,
    )
    assert created.status_code == 201, created.text

    listed = client.get("/api/v1/saved-views", params={"kind": "dashboards"}, headers=headers)
    assert listed.status_code == 200, listed.text
    names = [row["name"] for row in listed.json()]
    assert "أسبوعي" in names
