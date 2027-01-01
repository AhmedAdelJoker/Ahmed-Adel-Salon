"""Optimistic locking for appointments (migration apptver20261).

Contract: every appointment carries a `version` starting at 1, bumped by
each mutation. Staff endpoints accept the version the client read; a stale
expectation is rejected with a structured 409 APPOINTMENT_VERSION_CONFLICT
instead of overwriting a concurrent edit. Omitting the version keeps the
previous behaviour for older clients (the counter still advances).
"""
from decimal import Decimal

from app.models.employee import Employee
from tests.test_appointments import _payload, _setup, _tomorrow


def _create(client, headers, customer, barber, service, at="10:00"):
    resp = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id, at),
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _code(resp):
    detail = resp.json().get("detail")
    return detail.get("code") if isinstance(detail, dict) else None


def test_created_appointment_starts_at_version_1(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    created = _create(client, headers, customer, barber, service)
    assert created["version"] == 1


def test_put_with_stale_version_is_409_and_correct_version_advances(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    created = _create(client, headers, customer, barber, service)

    payload = _payload(customer.customer_id, barber.id, service.id, "12:00")
    payload["version"] = 1
    updated = client.put(f"/api/v1/appointments/{created['id']}", json=payload, headers=headers)
    assert updated.status_code == 200, updated.text
    assert updated.json()["version"] == 2

    stale = client.put(f"/api/v1/appointments/{created['id']}", json=payload, headers=headers)
    assert stale.status_code == 409, stale.text
    assert _code(stale) == "APPOINTMENT_VERSION_CONFLICT"
    assert stale.json()["detail"]["current_version"] == 2


def test_put_without_version_still_works_and_advances(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    created = _create(client, headers, customer, barber, service)

    updated = client.put(
        f"/api/v1/appointments/{created['id']}",
        json=_payload(customer.customer_id, barber.id, service.id, "12:00"),
        headers=headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["version"] == 2


def test_status_patch_enforces_version(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    created = _create(client, headers, customer, barber, service)

    stale = client.patch(
        f"/api/v1/appointments/{created['id']}/status",
        json={"status": "waiting", "version": 99},
        headers=headers,
    )
    assert stale.status_code == 409, stale.text
    assert _code(stale) == "APPOINTMENT_VERSION_CONFLICT"

    ok = client.patch(
        f"/api/v1/appointments/{created['id']}/status",
        json={"status": "waiting", "version": 1},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["version"] == 2


def test_generic_patch_enforces_version_and_rejects_garbage(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    created = _create(client, headers, customer, barber, service)

    stale = client.patch(
        f"/api/v1/appointments/{created['id']}",
        json={"notes": "x", "version": 42},
        headers=headers,
    )
    assert stale.status_code == 409, stale.text
    assert _code(stale) == "APPOINTMENT_VERSION_CONFLICT"

    garbage = client.patch(
        f"/api/v1/appointments/{created['id']}",
        json={"notes": "x", "version": "soon"},
        headers=headers,
    )
    assert garbage.status_code == 422, garbage.text

    ok = client.patch(
        f"/api/v1/appointments/{created['id']}",
        json={"notes": "x", "version": 1},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["version"] == 2
    assert ok.json()["notes"] == "x"


def test_assign_barber_enforces_version(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    created = _create(client, headers, customer, barber, service)
    other = Employee(
        full_name="Barber Two",
        phone_primary="01009998889",
        job_title="barber",
        commission_rate=Decimal("15"),
    )
    db_session.add(other)
    db_session.commit()
    db_session.refresh(other)

    stale = client.patch(
        f"/api/v1/appointments/{created['id']}/assign-barber",
        json={"employee_id": other.id, "version": 7},
        headers=headers,
    )
    assert stale.status_code == 409, stale.text
    assert _code(stale) == "APPOINTMENT_VERSION_CONFLICT"

    ok = client.patch(
        f"/api/v1/appointments/{created['id']}/assign-barber",
        json={"employee_id": other.id, "version": 1},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["version"] == 2
    assert ok.json()["barber_id"] == other.id
