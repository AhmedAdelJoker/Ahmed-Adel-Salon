"""Bulk actions share the single-write rules instead of forking them.

Pinned here: a whole selection is updated in one call, an unknown id is
reported per row (not a 500), the cancellation reason is stored, and an
illegal transition is skipped rather than partially applied.
"""
from datetime import timedelta

from app.core.clock import salon_now
from app.models.appointment import Appointment
from tests.test_appointments import _payload, _setup


def _day(offset: int = 1) -> str:
    return (salon_now().date() + timedelta(days=offset)).isoformat()


def _create(client, headers, customer, barber, service, at="10:00"):
    payload = _payload(customer.customer_id, barber.id, service.id, at)
    payload["appointment_date"] = _day(1)
    resp = client.post("/api/v1/appointments", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


def _bulk(client, headers, ids, action, reason=None):
    return client.post(
        "/api/v1/appointments/bulk-action",
        json={"ids": ids, "action": action, **({"reason": reason} if reason else {})},
        headers=headers,
    )


def _get(client, headers, appointment_id):
    resp = client.get(f"/api/v1/appointments/{appointment_id}", headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_bulk_activate_updates_every_selected_row(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    first = _create(client, headers, customer, barber, service, at="10:00")
    second = _create(client, headers, customer, barber, service, at="11:00")

    resp = _bulk(client, headers, [first["id"], second["id"]], "activate")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert sorted(body["updated"]) == sorted([first["id"], second["id"]])
    assert body["skipped"] == []
    assert _get(client, headers, first["id"])["status"] == "waiting"
    assert _get(client, headers, second["id"])["status"] == "waiting"


def test_bulk_cancel_records_reason_and_reports_missing_ids(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    booking = _create(client, headers, customer, barber, service)

    resp = _bulk(client, headers, [booking["id"], 999999], "cancel", reason="سبب تجريبي")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["updated"] == [booking["id"]]
    assert [row["id"] for row in body["skipped"]] == [999999]
    assert body["skipped"][0]["code"] == "NOT_FOUND"

    stored = _get(client, headers, booking["id"])
    assert stored["status"] == "cancelled"
    assert stored["cancellation_reason"] == "سبب تجريبي"


def test_bulk_skips_illegal_transitions_without_touching_others(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    finished = _create(client, headers, customer, barber, service, at="10:00")
    open_booking = _create(client, headers, customer, barber, service, at="11:00")

    # Put the first row in a finished state directly: the API intentionally
    # forbids a cashier from jumping an open booking straight to `done`, and
    # this test is about the bulk writer skipping it, not about that gate.
    row = (
        db_session.query(Appointment)
        .filter(Appointment.id == finished["id"])
        .first()
    )
    row.status = "done"
    db_session.commit()

    resp = _bulk(client, headers, [finished["id"], open_booking["id"]], "cancel")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["updated"] == [open_booking["id"]]
    assert body["skipped"][0]["id"] == finished["id"]
    assert body["skipped"][0]["code"] == "INVALID_TRANSITION"
    # The finished row kept its status; the open one was cancelled.
    assert _get(client, headers, finished["id"])["status"] == "done"
    assert _get(client, headers, open_booking["id"])["status"] == "cancelled"
