"""Contract tests for the appointment list filters and the summary aggregate.

The board's date presets used to reach the API as `tomorrow` / `this_week` /
`all` while the backend understood only `today` and `custom`. It returned the
whole table and the browser filtered it. These tests pin the server-side
behaviour, the 422s for unknown values, the sort allowlist, and the summary
counts that the KPI strip now reads instead of deriving from the client list.
"""
from datetime import timedelta

from app.core.clock import salon_now
from tests.test_appointments import _payload, _setup


def _day(offset: int) -> str:
    return (salon_now().date() + timedelta(days=offset)).isoformat()


def _create(client, headers, customer, barber, service, day_offset=1, at="10:00"):
    payload = _payload(customer.customer_id, barber.id, service.id, at)
    payload["appointment_date"] = _day(day_offset)
    resp = client.post("/api/v1/appointments", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


def _ids(resp):
    assert resp.status_code == 200, resp.text
    return {row["id"] for row in resp.json()}


def test_date_filter_presets_are_applied_server_side(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    first = _create(client, headers, customer, barber, service, day_offset=1)
    second = _create(client, headers, customer, barber, service, day_offset=2)
    third = _create(client, headers, customer, barber, service, day_offset=3)

    assert _ids(
        client.get(
            "/api/v1/appointments",
            params={"date_filter": "tomorrow"},
            headers=headers,
        )
    ) == {first["id"]}
    assert _ids(
        client.get(
            "/api/v1/appointments",
            params={"date_filter": "after_tomorrow"},
            headers=headers,
        )
    ) == {second["id"]}
    assert _ids(
        client.get(
            "/api/v1/appointments",
            params={"date_filter": "this_week"},
            headers=headers,
        )
    ) == {first["id"], second["id"], third["id"]}
    assert _ids(
        client.get(
            "/api/v1/appointments",
            params={"date_filter": "all"},
            headers=headers,
        )
    ) == {first["id"], second["id"], third["id"]}
    assert _ids(
        client.get(
            "/api/v1/appointments",
            params={
                "date_filter": "custom",
                "start_date": _day(1),
                "end_date": _day(2),
            },
            headers=headers,
        )
    ) == {first["id"], second["id"]}


def test_unknown_date_filter_is_rejected_instead_of_ignored(client, db_session):
    headers, *_ = _setup(client, db_session)
    resp = client.get(
        "/api/v1/appointments",
        params={"date_filter": "yesterday"},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "INVALID_DATE_FILTER"


def test_custom_range_requires_both_dates_and_ordered_range(client, db_session):
    headers, *_ = _setup(client, db_session)

    missing = client.get(
        "/api/v1/appointments",
        params={"date_filter": "custom", "start_date": _day(1)},
        headers=headers,
    )
    assert missing.status_code == 422, missing.text
    assert missing.json()["detail"]["code"] == "INVALID_DATE_RANGE"

    reversed_range = client.get(
        "/api/v1/appointments",
        params={
            "date_filter": "custom",
            "start_date": _day(3),
            "end_date": _day(1),
        },
        headers=headers,
    )
    assert reversed_range.status_code == 422, reversed_range.text
    assert reversed_range.json()["detail"]["code"] == "INVALID_DATE_RANGE"


def test_sort_is_restricted_to_real_columns(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    _create(client, headers, customer, barber, service)

    rejected = client.get(
        "/api/v1/appointments",
        params={"sort": "not_a_column"},
        headers=headers,
    )
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["detail"]["code"] == "INVALID_SORT_FIELD"

    accepted = client.get(
        "/api/v1/appointments",
        params={"sort": "-appointment_date"},
        headers=headers,
    )
    assert accepted.status_code == 200, accepted.text


def test_summary_counts_match_the_board_vocabulary(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    waiting = _create(client, headers, customer, barber, service, at="10:00")
    cancelled = _create(client, headers, customer, barber, service, at="11:00")

    assert (
        client.patch(
            f"/api/v1/appointments/{waiting['id']}/status",
            json={"status": "waiting"},
            headers=headers,
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/appointments/{cancelled['id']}/status",
            json={"status": "cancelled", "cancellation_reason": "test"},
            headers=headers,
        ).status_code
        == 200
    )

    resp = client.get(
        "/api/v1/appointments/summary",
        params={"date_filter": "tomorrow"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 2
    assert body["waiting"] == 1
    assert body["cancelled"] == 1
    assert body["online"] == 0
    assert body["late"] == 0
    assert body["by_status"] == {"waiting": 1, "cancelled": 1}


def test_summary_shares_the_date_filter_validation(client, db_session):
    headers, *_ = _setup(client, db_session)
    resp = client.get(
        "/api/v1/appointments/summary",
        params={"date_filter": "nope"},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "INVALID_DATE_FILTER"
