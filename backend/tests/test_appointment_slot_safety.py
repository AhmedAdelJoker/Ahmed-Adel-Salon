"""S1 slot safety for the internal appointments API.

Covers the four data-safety fixes on the staff-facing paths:
  * overlap conflicts are structured 409s (stable `code`, not Arabic text
    the client must substring-match),
  * the partial-unique violation a lost race produces at commit time is
    translated to the same structured 409 instead of a 500,
  * fast-walkin rejects malformed date/time with 422 instead of silently
    booking "today at now",
  * appointment creation is a single transaction (booking + audit row
    commit or roll back together),
  * a status-only PATCH cannot reactivate a cancelled booking into an
    occupied slot without a slot check.
"""
from datetime import date, time, timedelta
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError

from app.api.v1.endpoints.appointments import _is_slot_unique_violation
from app.models.activity_log import ActivityLog
from app.models.appointment import Appointment
from tests.test_appointments import _payload, _setup, _tomorrow


def _detail_code(resp):
    detail = resp.json().get("detail")
    return detail.get("code") if isinstance(detail, dict) else None


def test_overlap_conflict_returns_structured_409(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    first = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id, "10:00"),
        headers=headers,
    )
    assert first.status_code == 201, first.text

    second = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id, "10:15"),
        headers=headers,
    )
    assert second.status_code == 409
    assert _detail_code(second) == "APPOINTMENT_SLOT_CONFLICT"
    detail = second.json()["detail"]
    assert detail["conflicting_appointment_id"] == first.json()["id"]


def test_adjacent_slot_boundary_is_not_a_conflict(client, db_session):
    """10:00 + 30min ends at 10:30; a 10:30 start is adjacent, not overlapping."""
    headers, customer, barber, service = _setup(client, db_session)
    first = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id, "10:00"),
        headers=headers,
    )
    assert first.status_code == 201, first.text

    second = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id, "10:30"),
        headers=headers,
    )
    assert second.status_code == 201, second.text


def test_update_into_occupied_slot_returns_structured_409(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    first = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id, "10:00"),
        headers=headers,
    )
    assert first.status_code == 201, first.text
    second = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id, "12:00"),
        headers=headers,
    )
    assert second.status_code == 201, second.text

    moved = client.put(
        f"/api/v1/appointments/{second.json()['id']}",
        json=_payload(customer.customer_id, barber.id, service.id, "10:15"),
        headers=headers,
    )
    assert moved.status_code == 409
    assert _detail_code(moved) == "APPOINTMENT_SLOT_CONFLICT"


def test_fast_walkin_invalid_date_is_422_and_books_nothing(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "customer_id": customer.customer_id,
            "employee_id": barber.id,
            "service_id": service.id,
            "appointment_date": "32-13-40",
            "appointment_time": "10:00",
        },
        headers=headers,
    )
    assert resp.status_code == 422, resp.text
    assert db_session.query(Appointment).count() == 0


def test_fast_walkin_invalid_time_is_422_and_books_nothing(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "customer_id": customer.customer_id,
            "employee_id": barber.id,
            "service_id": service.id,
            "appointment_date": _tomorrow(),
            "appointment_time": "25:99",
        },
        headers=headers,
    )
    assert resp.status_code == 422, resp.text
    assert db_session.query(Appointment).count() == 0


def test_fast_walkin_explicit_date_time_are_honored(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "customer_id": customer.customer_id,
            "employee_id": barber.id,
            "service_id": service.id,
            "appointment_date": _tomorrow(),
            "appointment_time": "08:00",
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["appointment_date"] == _tomorrow()
    assert body["appointment_time"].startswith("08:00")


def test_create_rolls_back_when_audit_write_fails(client, db_session, monkeypatch):
    """Booking + audit row are one transaction: kill the audit write and the
    booking must not survive on its own (the old two-commit flow kept it)."""
    headers, customer, barber, service = _setup(client, db_session)

    def boom(*args, **kwargs):
        raise RuntimeError("audit sink down")

    monkeypatch.setattr(
        "app.api.v1.endpoints.appointments.log_booking_change", boom
    )
    resp = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id, "10:00"),
        headers=headers,
    )
    assert resp.status_code == 500
    db_session.rollback()
    assert db_session.query(Appointment).count() == 0
    # No CREATE audit row for an appointment survived either (the login used
    # by auth_headers writes its own unrelated activity row).
    assert (
        db_session.query(ActivityLog)
        .filter(ActivityLog.entity_type == "appointment")
        .count()
        == 0
    )


def _direct_booking(db_session, customer, barber, *, status, at="10:00"):
    appt = Appointment(
        customer_id=customer.customer_id,
        barber_id=barber.id,
        appointment_date=date.today() + timedelta(days=1),
        appointment_time=time.fromisoformat(at),
        status=status,
        total_estimated_price=Decimal("100"),
        total_estimated_duration_minutes=30,
    )
    db_session.add(appt)
    db_session.commit()
    db_session.refresh(appt)
    return appt


def test_check_conflict_probe_matches_enforcement_semantics(client, db_session):
    """GET /check-conflict now shares `_find_slot_conflict` with the write
    paths: same overlap rule, same released-status blindness, same
    adjacency boundary — the probe and the save can no longer disagree."""
    headers, customer, barber, service = _setup(client, db_session)
    live = _direct_booking(db_session, customer, barber, status="pending")
    _direct_booking(db_session, customer, barber, status="cancelled", at="12:00")
    day = (date.today() + timedelta(days=1)).isoformat()

    def probe(at, **extra):
        resp = client.get(
            "/api/v1/appointments/check-conflict",
            params={"barber_id": barber.id, "date": day, "time": at, **extra},
            headers=headers,
        )
        assert resp.status_code == 200, resp.text
        return resp.json()

    assert probe("10:15")["has_conflict"] is True
    assert probe("10:30")["has_conflict"] is False  # adjacent, not overlapping
    assert probe("12:00")["has_conflict"] is False  # cancelled holds no chair time
    assert probe("10:15", exclude_id=live.id)["has_conflict"] is False


def test_patch_reactivating_cancelled_into_occupied_slot_is_409(client, db_session):
    """Status-only PATCH (no slot fields) must still slot-check a released
    booking coming back onto a chair someone else now owns."""
    headers, customer, barber, service = _setup(client, db_session)
    cancelled = _direct_booking(db_session, customer, barber, status="cancelled")
    live = _direct_booking(db_session, customer, barber, status="pending")

    resp = client.patch(
        f"/api/v1/appointments/{cancelled.id}",
        json={"status": "waiting"},
        headers=headers,
    )
    assert resp.status_code == 409, resp.text
    assert _detail_code(resp) == "APPOINTMENT_SLOT_CONFLICT"

    # Once the chair is free again, the same reactivation succeeds.
    live.status = "cancelled"
    db_session.commit()
    ok = client.patch(
        f"/api/v1/appointments/{cancelled.id}",
        json={"status": "waiting"},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["status"] == "waiting"


def test_slot_unique_violation_predicate():
    """Only the slot index violation becomes a 409; other integrity errors
    (FK, checks) must not be mislabeled as slot conflicts."""
    slot_error = IntegrityError(
        "INSERT INTO appointments (barber_id, appointment_date, appointment_time) VALUES (?, ?, ?)",
        {},
        Exception("UNIQUE constraint failed: index 'uq_appointments_barber_slot'"),
    )
    assert _is_slot_unique_violation(slot_error) is True

    fk_error = IntegrityError(
        "INSERT INTO appointments (customer_id) VALUES (?)",
        {},
        Exception("FOREIGN KEY constraint failed"),
    )
    assert _is_slot_unique_violation(fk_error) is False
