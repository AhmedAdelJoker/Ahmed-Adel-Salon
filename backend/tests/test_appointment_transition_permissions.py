"""Granular status-transition permissions (P2-10).

Routine desk work stays open to cashier/barber; the destructive or
financial shortcuts need elevation:
  * cancelling a service already under way (in_progress/ready_for_payment
    -> cancelled/no_show) is manager-only, on every surface (appointments
    status PATCH, generic PATCH, DELETE, and the barber board endpoint);
  * closing straight to `done` from an early state skips the service —
    manager-only (`completed` stays open to the desk);
  * a barber may not reactivate a released booking (desk correction).
"""
from app.models.appointment import Appointment
from app.models.user import User
from tests.helpers import auth_headers, make_user
from tests.test_appointments import _payload, _setup


def _create_with_status(client, db_session, headers, customer, barber, service, status):
    created = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id),
        headers=headers,
    )
    assert created.status_code == 201, created.text
    appt_id = created.json()["id"]
    appt = db_session.query(Appointment).filter(Appointment.id == appt_id).first()
    appt.status = status
    db_session.commit()
    db_session.refresh(appt)
    return appt


def _manager_headers(client, db_session):
    make_user(db_session, username="manager1", role="manager")
    return auth_headers(client, username="manager1")


def _barber_headers(client, db_session, barber):
    user = make_user(db_session, username="barber1", role="barber")
    user.barber_id = barber.id
    db_session.commit()
    return auth_headers(client, username="barber1")


def _code(resp):
    detail = resp.json().get("detail")
    return detail.get("code") if isinstance(detail, dict) else None


def test_cashier_still_cancels_a_pending_booking(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create_with_status(client, db_session, headers, customer, barber, service, "pending")

    resp = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "cancelled"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text


def test_cashier_cannot_abort_a_service_under_way(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create_with_status(client, db_session, headers, customer, barber, service, "in_progress")

    resp = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "cancelled"},
        headers=headers,
    )
    assert resp.status_code == 403, resp.text
    assert _code(resp) == "APPOINTMENT_TRANSITION_FORBIDDEN"
    db_session.refresh(appt)
    assert appt.status == "in_progress"


def test_manager_can_abort_a_service_under_way(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create_with_status(client, db_session, headers, customer, barber, service, "in_progress")

    resp = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "cancelled"},
        headers=_manager_headers(client, db_session),
    )
    assert resp.status_code == 200, resp.text


def test_generic_patch_cancel_also_requires_elevation(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create_with_status(client, db_session, headers, customer, barber, service, "ready_for_payment")

    resp = client.patch(
        f"/api/v1/appointments/{appt.id}",
        json={"status": "no_show"},
        headers=headers,
    )
    assert resp.status_code == 403, resp.text
    assert _code(resp) == "APPOINTMENT_TRANSITION_FORBIDDEN"


def test_early_to_done_needs_elevation_but_completed_is_open(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create_with_status(client, db_session, headers, customer, barber, service, "waiting")

    done = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "done"},
        headers=headers,
    )
    assert done.status_code == 403, done.text
    assert _code(done) == "APPOINTMENT_TRANSITION_FORBIDDEN"

    completed = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "completed"},
        headers=headers,
    )
    assert completed.status_code == 200, completed.text

    done_by_manager = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "done"},
        headers=_manager_headers(client, db_session),
    )
    assert done_by_manager.status_code == 200, done_by_manager.text


def test_completed_hands_back_to_cashier_but_does_not_reopen_service(client, db_session):
    """REC-01: the financial-review column is not a dead end.

    `completed` means "service finished, awaiting payment", so the desk can
    hand it to the cashier. Reopening the service itself stays refused.
    """
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create_with_status(client, db_session, headers, customer, barber, service, "completed")

    to_cashier = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "ready_for_payment"},
        headers=headers,
    )
    assert to_cashier.status_code == 200, to_cashier.text

    back_to_review = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "completed"},
        headers=headers,
    )
    assert back_to_review.status_code == 200, back_to_review.text

    reopen = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "in_progress"},
        headers=headers,
    )
    assert reopen.status_code == 409, reopen.text


def test_barber_cannot_reactivate_but_cashier_can(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create_with_status(client, db_session, headers, customer, barber, service, "cancelled")
    barber_headers = _barber_headers(client, db_session, barber)

    denied = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "waiting"},
        headers=barber_headers,
    )
    assert denied.status_code == 403, denied.text
    assert _code(denied) == "APPOINTMENT_TRANSITION_FORBIDDEN"

    ok = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "waiting"},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text


def test_delete_of_service_under_way_needs_elevation(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create_with_status(client, db_session, headers, customer, barber, service, "in_progress")

    denied = client.delete(f"/api/v1/appointments/{appt.id}", headers=headers)
    assert denied.status_code == 403, denied.text
    assert _code(denied) == "APPOINTMENT_TRANSITION_FORBIDDEN"

    ok = client.delete(
        f"/api/v1/appointments/{appt.id}",
        headers=_manager_headers(client, db_session),
    )
    assert ok.status_code == 204, ok.text


def test_barber_board_cannot_abort_own_service_under_way(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    appt = _create_with_status(client, db_session, headers, customer, barber, service, "in_progress")
    barber_headers = _barber_headers(client, db_session, barber)

    denied = client.post(
        f"/api/v1/barber/update-status/{appt.id}",
        params={"status": "cancelled"},
        headers=barber_headers,
    )
    assert denied.status_code == 403, denied.text

    ok = client.post(
        f"/api/v1/barber/update-status/{appt.id}",
        params={"status": "cancelled"},
        headers=_manager_headers(client, db_session),
    )
    assert ok.status_code == 200, ok.text
