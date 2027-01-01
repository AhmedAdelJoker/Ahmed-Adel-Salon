"""Range-scoped analytics aggregates.

Pinned here: the date vocabulary is shared with the list/summary, the no-show
rate is over the whole range, and the breakdowns are grouped from real rows
(peak hours, service popularity, barber load).
"""
from datetime import timedelta

from app.core.clock import salon_now
from app.models.appointment import Appointment
from tests.test_appointments import _payload, _setup


def _day(offset: int = 1) -> str:
    return (salon_now().date() + timedelta(days=offset)).isoformat()


def _create(client, headers, customer, barber, service, at):
    payload = _payload(customer.customer_id, barber.id, service.id, at)
    payload["appointment_date"] = _day(1)
    resp = client.post("/api/v1/appointments", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_analytics_aggregates_the_requested_range(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    _create(client, headers, customer, barber, service, "10:00")
    _create(client, headers, customer, barber, service, "14:30")
    third = _create(client, headers, customer, barber, service, "15:00")

    # Put one row in a terminal no-show state directly: the point here is the
    # aggregate, not the transition gate.
    row = (
        db_session.query(Appointment)
        .filter(Appointment.id == third["id"])
        .first()
    )
    row.status = "no_show"
    db_session.commit()

    resp = client.get(
        "/api/v1/appointments/analytics",
        params={"date_filter": "tomorrow"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["total"] == 3
    assert body["no_show"] == 1
    assert body["no_show_rate"] == round(100 / 3, 1)
    assert [bucket["hour"] for bucket in body["peak_hours"]] == [10, 14, 15]
    assert body["top_services"][0]["name"] == "Cut"
    assert body["top_services"][0]["count"] == 3
    assert body["barber_load"][0]["count"] == 3
    # 3 × 100 estimated, minus the no-show row.
    assert float(body["estimated_revenue"]) == 200.0


def test_analytics_shares_the_date_filter_validation(client, db_session):
    headers, *_ = _setup(client, db_session)
    resp = client.get(
        "/api/v1/appointments/analytics",
        params={"date_filter": "nope"},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "INVALID_DATE_FILTER"
