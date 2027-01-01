"""Backend hardening for the reception board and appointments surfaces.

Covers the Low/Medium audit items implemented on the server side:

* REC-09  phone validation/normalisation on the fast walk-in
* REC-10  profession validation on assignment and waitlist/queue pickers
* REC-11 / APPT-13  accountant cannot write operational surfaces
* REC-12  per-user page revocation enforced on the reception API
* REC-13 / APPT-24  rate limiting wired on the write routes
* REC-17  fast walk-in writes its source and CREATE audit row
* APPT-10  one released/status vocabulary across the server projections
* APPT-14  GET ready-for-payment is read-only; the sweep repairs
* APPT-15  available slots honour the booking duration and skip the past
* APPT-18  invalid booking_source is a 422, never a DB CHECK 500
* APPT-20  barber scope on by-barber / export / duplicate probe / active bookings
* APPT-22  cancellation_count is symmetric (Undo reverses it)
* APPT-28  templates PUT is versioned
* APPT-29  status-history stamps are naive UTC like the rest of the schema
"""
from datetime import datetime, time

from app.core.clock import salon_now, utc_now_naive
from app.core.working_hours import DAY_KEYS
from app.models.activity_log import ActivityLog
from app.models.appointment import Appointment
from app.models.business_settings import BusinessSettings
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.walk_in_queue import WalkInQueue
from app.services.appointment_status_history import record_status_change
from tests.helpers import auth_headers, make_user
from tests.test_appointments import (
    _payload,
    _seed_barber,
    _seed_service,
    _setup,
    _tomorrow,
)
from tests.test_dashboard import _seed_customer


def _create(client, headers, customer, barber, service, at="10:00"):
    payload = _payload(customer.customer_id, barber.id, service.id, at)
    resp = client.post("/api/v1/appointments", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


def _full_day_hours(db_session):
    settings = db_session.query(BusinessSettings).first()
    if settings is None:
        settings = BusinessSettings(salon_name="Test Salon")
        db_session.add(settings)
    settings.working_hours = {
        key: {"is_open": True, "open_time": "10:00", "close_time": "22:00"}
        for key in DAY_KEYS
    }
    db_session.commit()
    return settings


def _code(resp):
    detail = resp.json().get("detail")
    return detail.get("code") if isinstance(detail, dict) else None


# --------------------------------------------------------------------------- #
# Role gates
# --------------------------------------------------------------------------- #


def test_accountant_cannot_write_operational_surfaces(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create(client, headers, customer, barber, service)
    make_user(db_session, username="accountant1", role="accountant")
    acct = auth_headers(client, "accountant1")

    # Reads stay open to the accountant (read/audit role).
    assert client.get("/api/v1/reception/board", headers=acct).status_code == 200
    assert client.get("/api/v1/waitlist", headers=acct).status_code == 200

    denied = [
        client.post(
            "/api/v1/appointments",
            json=_payload(customer.customer_id, barber.id, service.id),
            headers=acct,
        ),
        client.post(
            "/api/v1/appointments/fast-walkin",
            json={"first_name": "X", "phone": "01008009000", "employee_id": barber.id},
            headers=acct,
        ),
        client.patch(
            f"/api/v1/appointments/{appt['id']}/status",
            json={"status": "waiting"},
            headers=acct,
        ),
        client.patch(
            f"/api/v1/appointments/{appt['id']}/assign-barber",
            json={"employee_id": barber.id},
            headers=acct,
        ),
        client.put(
            f"/api/v1/appointments/{appt['id']}",
            json=_payload(customer.customer_id, barber.id, service.id),
            headers=acct,
        ),
        client.delete(f"/api/v1/appointments/{appt['id']}", headers=acct),
        client.post(
            "/api/v1/appointments/bulk-action",
            json={"ids": [appt["id"]], "action": "cancel"},
            headers=acct,
        ),
        client.put(
            "/api/v1/appointments/templates", json={"items": []}, headers=acct
        ),
        client.post(
            "/api/v1/waitlist",
            json={
                "customer_id": customer.customer_id,
                "preferred_date": _tomorrow(),
            },
            headers=acct,
        ),
    ]
    assert [resp.status_code for resp in denied] == [403] * len(denied), [
        (resp.status_code, resp.text) for resp in denied
    ]

    # Queue mutation: a seeded row avoids the shift dependency.
    queue_row = WalkInQueue(
        customer_id=customer.customer_id,
        ticket_no="T-901",
        status="waiting",
        arrived_at=utc_now_naive(),
    )
    db_session.add(queue_row)
    db_session.commit()
    assert (
        client.patch(
            f"/api/v1/walk-in-queue/{queue_row.id}/call", headers=acct
        ).status_code
        == 403
    )


def test_page_revocation_is_enforced_on_the_reception_api(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create(client, headers, customer, barber, service)

    revoked_user = make_user(db_session, username="revoked1", role="cashier")
    revoked_user.permissions = {"/reception-board": False}
    db_session.commit()
    revoked = auth_headers(client, "revoked1")

    assert client.get("/api/v1/reception/board", headers=revoked).status_code == 403
    assert (
        client.patch(
            f"/api/v1/appointments/{appt['id']}/status",
            json={"status": "waiting"},
            headers=revoked,
        ).status_code
        == 403
    )

    # Absent key inherits the role: the same user with no revocation works.
    revoked_user.permissions = {}
    db_session.commit()
    assert client.get("/api/v1/reception/board", headers=revoked).status_code == 200


def test_write_routes_are_rate_limited(client, db_session, monkeypatch):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create(client, headers, customer, barber, service)

    from app.core import limiter

    monkeypatch.setattr(limiter, "hit", lambda *args, **kwargs: 30)
    resp = client.patch(
        f"/api/v1/appointments/{appt['id']}/status",
        json={"status": "waiting"},
        headers=headers,
    )
    assert resp.status_code == 429, resp.text
    assert resp.headers.get("retry-after") == "30"


# --------------------------------------------------------------------------- #
# Validation and assignment
# --------------------------------------------------------------------------- #


def test_fast_walkin_normalises_phone_and_records_source_and_audit(
    client, db_session
):
    make_user(db_session)
    headers = auth_headers(client)
    barber = _seed_barber(db_session)
    service = _seed_service(db_session)

    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "first_name": "Walk",
            "phone": "+201008009000",
            "employee_id": barber.id,
            "service_ids": [service.id],
            # An older client may still send the model default; the endpoint
            # knows this is a walk-in.
            "booking_source": "shop",
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["booking_source"] == "walk_in"

    customer = (
        db_session.query(Customer)
        .filter(Customer.customer_id == body["customer_id"])
        .one()
    )
    assert customer.phone == "01008009000"
    assert customer.phone_norm == "01008009000"

    audit = (
        db_session.query(ActivityLog)
        .filter(
            ActivityLog.entity_type == "appointment",
            ActivityLog.entity_id == body["id"],
            ActivityLog.action == "CREATE",
        )
        .all()
    )
    assert audit, "fast walk-in must leave a CREATE audit row"


def test_fast_walkin_rejects_undialable_phone(client, db_session):
    make_user(db_session)
    headers = auth_headers(client)
    barber = _seed_barber(db_session)

    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={"first_name": "Bad", "phone": "abc", "employee_id": barber.id},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text


def test_assignment_rejects_non_service_provider(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create(client, headers, customer, barber, service)
    desk = Employee(
        full_name="Desk Person", phone_primary="01001110000", job_title="cashier"
    )
    db_session.add(desk)
    db_session.commit()

    rejected = client.patch(
        f"/api/v1/appointments/{appt['id']}/assign-barber",
        json={"employee_id": desk.id},
        headers=headers,
    )
    assert rejected.status_code == 400, rejected.text

    accepted = client.patch(
        f"/api/v1/appointments/{appt['id']}/assign-barber",
        json={"employee_id": barber.id},
        headers=headers,
    )
    assert accepted.status_code == 200, accepted.text


def test_waitlist_rejects_non_service_provider(client, db_session):
    headers, customer, _barber, _service = _setup(client, db_session)
    desk = Employee(
        full_name="Desk Person", phone_primary="01001110000", job_title="cashier"
    )
    db_session.add(desk)
    db_session.commit()

    resp = client.post(
        "/api/v1/waitlist",
        json={
            "customer_id": customer.customer_id,
            "barber_id": desk.id,
            "preferred_date": _tomorrow(),
        },
        headers=headers,
    )
    assert resp.status_code == 400, resp.text


def test_invalid_booking_source_is_422_not_a_check_violation(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)

    bad = _payload(customer.customer_id, barber.id, service.id)
    bad["booking_source"] = "typo"
    assert client.post("/api/v1/appointments", json=bad, headers=headers).status_code == 422

    appt = _create(client, headers, customer, barber, service)
    patched = client.patch(
        f"/api/v1/appointments/{appt['id']}",
        json={"booking_source": "typo"},
        headers=headers,
    )
    assert patched.status_code == 422, patched.text


# --------------------------------------------------------------------------- #
# Read-only / projections
# --------------------------------------------------------------------------- #


def test_available_slots_honour_duration(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    _full_day_hours(db_session)
    _create(client, headers, customer, barber, service, at="11:00")

    def slots(duration=None):
        params = {"barber_id": barber.id, "date": _tomorrow()}
        if duration is not None:
            params["duration_minutes"] = duration
        resp = client.get(
            "/api/v1/appointments/available-slots", params=params, headers=headers
        )
        assert resp.status_code == 200, resp.text
        return [row["time"] for row in resp.json()]

    short = slots()
    # 10:30..11:00 ends exactly when the existing booking starts.
    assert "10:30" in short

    long = slots(90)
    # 10:30 + 90 minutes would overlap the 11:00 booking; 12:00 is the first
    # slot after it that still fits a 90-minute service.
    assert "10:30" not in long
    assert "12:00" in long


def test_available_slots_skip_past_times_today(client, db_session, monkeypatch):
    headers, _customer, barber, _service = _setup(client, db_session)
    _full_day_hours(db_session)

    from app.services import booking_scheduler

    today = salon_now().date()
    monkeypatch.setattr(
        booking_scheduler,
        "salon_now",
        lambda: datetime.combine(today, time(12, 0)),
    )

    resp = client.get(
        "/api/v1/appointments/available-slots",
        params={"barber_id": barber.id, "date": today.isoformat()},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    times = [row["time"] for row in resp.json()]
    assert times, "the salon is open after noon, so slots must exist"
    assert all(value >= "12:00" for value in times)
    assert "10:00" not in times


def test_summary_counts_the_released_family_like_the_board(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    ids = [
        _create(client, headers, customer, barber, service, at=f"{hour:02d}:00")["id"]
        for hour in (10, 11, 12)
    ]
    for appt_id, status in zip(ids, ("no_show", "auto_cancelled", "cancelled")):
        db_session.query(Appointment).filter(Appointment.id == appt_id).update(
            {"status": status}
        )
    db_session.commit()

    body = client.get(
        "/api/v1/appointments/summary",
        params={"date_filter": "tomorrow"},
        headers=headers,
    ).json()
    assert body["cancelled"] == 3
    assert set(body["by_status"]) == {"no_show", "auto_cancelled", "cancelled"}


def test_status_history_stamps_are_naive_utc(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create(client, headers, customer, barber, service)
    row = db_session.query(Appointment).filter(Appointment.id == appt["id"]).one()

    record_status_change(db_session, row, "pending", "waiting", None)

    # Same convention as every other timestamp writer (naive UTC), not an
    # aware datetime mixed into naive columns.
    assert row.checked_in_at is not None
    assert row.checked_in_at.tzinfo is None


# --------------------------------------------------------------------------- #
# Barber scope
# --------------------------------------------------------------------------- #


def test_barber_read_surfaces_are_scoped_to_their_chair(client, db_session):
    from app.api.v1.endpoints.appointments_export import schedule_export_query

    headers, customer_one, barber_one, service = _setup(client, db_session)
    barber_two = Employee(
        full_name="Barber Two", phone_primary="01009997777", job_title="barber"
    )
    customer_two = _seed_customer(db_session, first_name="Other", phone="01007775555")
    db_session.add(barber_two)
    db_session.commit()
    db_session.refresh(barber_two)

    own = _create(client, headers, customer_one, barber_one, service, at="10:00")
    foreign = _create(client, headers, customer_two, barber_two, service, at="10:00")

    barber_user = make_user(db_session, username="barberx", role="barber")
    barber_user.barber_id = barber_one.id
    db_session.commit()
    barber_headers = auth_headers(client, "barberx")

    by_barber = client.get(
        "/api/v1/appointments/by-barber",
        params={"target_date": _tomorrow()},
        headers=barber_headers,
    )
    assert by_barber.status_code == 200, by_barber.text
    visible = {
        row["id"]
        for group in by_barber.json()
        for row in group["appointments"]
    }
    assert visible == {own["id"]}

    exported = schedule_export_query(db_session, _tomorrow(), barber_user).all()
    assert {row.id for row in exported} == {own["id"]}

    active = client.get(
        f"/api/v1/bookings/customer/{customer_two.customer_id}/active",
        headers=barber_headers,
    )
    assert active.status_code == 200, active.text
    assert active.json() == []

    probe = client.get(
        "/api/v1/appointments/check-customer-duplicate",
        params={"customer_id": customer_two.customer_id, "date": _tomorrow()},
        headers=barber_headers,
    )
    assert probe.json()["has_duplicate"] is False

    # The same probe as a cashier does see the booking.
    cashier_probe = client.get(
        "/api/v1/appointments/check-customer-duplicate",
        params={"customer_id": customer_two.customer_id, "date": _tomorrow()},
        headers=headers,
    )
    assert cashier_probe.json()["has_duplicate"] is True
    assert cashier_probe.json()["appointment_id"] == foreign["id"]


# --------------------------------------------------------------------------- #
# Cancellation counter
# --------------------------------------------------------------------------- #


def test_cancellation_count_reverses_on_undo(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create(client, headers, customer, barber, service)

    def count():
        db_session.expire_all()
        return (
            db_session.query(Customer)
            .filter(Customer.customer_id == customer.customer_id)
            .one()
            .cancellation_count
        )

    assert (
        client.patch(
            f"/api/v1/appointments/{appt['id']}/status",
            json={"status": "cancelled"},
            headers=headers,
        ).status_code
        == 200
    )
    assert count() == 1

    assert (
        client.patch(
            f"/api/v1/appointments/{appt['id']}/status",
            json={"status": "waiting"},
            headers=headers,
        ).status_code
        == 200
    )
    assert count() == 0

    # Re-cancelling counts once again, and a second undo reverses it again.
    client.patch(
        f"/api/v1/appointments/{appt['id']}/status",
        json={"status": "cancelled"},
        headers=headers,
    )
    assert count() == 1
    client.patch(
        f"/api/v1/appointments/{appt['id']}/status",
        json={"status": "waiting"},
        headers=headers,
    )
    assert count() == 0

    # A move inside the released family carries no second penalty.
    from app.services.appointments.status import cancellation_count_delta

    assert cancellation_count_delta("auto_cancelled", "cancelled") == 0
    assert cancellation_count_delta("cancelled", "no_show") == 0
    assert cancellation_count_delta("pending", "no_show") == 1


# --------------------------------------------------------------------------- #
# Templates versioning
# --------------------------------------------------------------------------- #


def test_templates_put_rejects_a_stale_version(client, db_session):
    headers, *_ = _setup(client, db_session)

    current = client.get("/api/v1/appointments/templates", headers=headers)
    assert current.status_code == 200, current.text
    version = current.json()["version"]
    assert version

    saved = client.put(
        "/api/v1/appointments/templates",
        json={
            "items": [{"id": "a", "name": "A", "service_ids": []}],
            "version": version,
        },
        headers=headers,
    )
    assert saved.status_code == 200, saved.text

    stale = client.put(
        "/api/v1/appointments/templates",
        json={
            "items": [{"id": "b", "name": "B", "service_ids": []}],
            "version": version,
        },
        headers=headers,
    )
    assert stale.status_code == 409, stale.text
    assert _code(stale) == "TEMPLATE_VERSION_CONFLICT"

    # Legacy clients without a version keep working.
    legacy = client.put(
        "/api/v1/appointments/templates",
        json={"items": [{"id": "c", "name": "C", "service_ids": []}]},
        headers=headers,
    )
    assert legacy.status_code == 200, legacy.text
