"""Contract tests for the appointment list filters and the summary aggregate.

The board's date presets used to reach the API as `tomorrow` / `this_week` /
`all` while the backend understood only `today` and `custom`. It returned the
whole table and the browser filtered it. These tests pin the server-side
behaviour, the 422s for unknown values, the sort allowlist, and the summary
counts that the KPI strip now reads instead of deriving from the client list.
"""
from datetime import timedelta

from app.core.clock import salon_now
from app.core.working_hours import DAY_KEYS
from app.models.business_settings import BusinessSettings
from app.models.employee import Employee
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


def test_this_week_is_a_calendar_week(client, db_session, monkeypatch):
    """`this_week` is Monday..Sunday, not today..today+7 (eight days).

    The clock is pinned to a Wednesday so the assertion is independent of the
    day the suite runs, and rows are seeded directly (the HTTP create path
    refuses past dates, and a calendar week may include them).
    """
    from datetime import datetime, time

    from app.models.appointment import Appointment
    from app.services.appointments import date_filters

    headers, customer, barber, _service = _setup(client, db_session)
    fixed_now = datetime(2026, 1, 7, 12, 0)  # Wednesday; week = Jan 5..11
    monkeypatch.setattr(date_filters, "salon_now", lambda: fixed_now)

    rows = {}
    for offset in (-4, -2, 0, 4, 5):  # Sun (prev week), Mon, Wed, Sun, Mon (next)
        appt = Appointment(
            customer_id=customer.customer_id,
            barber_id=barber.id,
            appointment_date=(fixed_now.date() + timedelta(days=offset)),
            appointment_time=time(10 + abs(offset), 0),
            status="pending",
        )
        db_session.add(appt)
        db_session.flush()
        rows[offset] = appt.id
    db_session.commit()

    resp = client.get(
        "/api/v1/appointments",
        params={"date_filter": "this_week"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert {row["id"] for row in resp.json()} == {rows[-2], rows[0], rows[4]}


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


def test_envelope_opt_in_keeps_the_legacy_list_shape(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    first = _create(client, headers, customer, barber, service, day_offset=1, at="10:00")
    second = _create(client, headers, customer, barber, service, day_offset=1, at="11:00")

    legacy = client.get(
        "/api/v1/appointments",
        params={"date_filter": "tomorrow"},
        headers=headers,
    )
    assert legacy.status_code == 200, legacy.text
    assert isinstance(legacy.json(), list)
    assert legacy.headers["x-total-count"] == "2"

    envelope = client.get(
        "/api/v1/appointments",
        params={
            "date_filter": "tomorrow",
            "envelope": True,
            "page": 1,
            "page_size": 1,
        },
        headers=headers,
    )
    assert envelope.status_code == 200, envelope.text
    body = envelope.json()
    assert body["total"] == 2
    assert body["page"] == 1
    assert body["page_size"] == 1
    assert body["total_pages"] == 2
    assert len(body["items"]) == 1
    assert body["items"][0]["id"] in {first["id"], second["id"]}


def test_summary_capacity_comes_from_real_working_hours(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    settings = db_session.query(BusinessSettings).first()
    if not settings:
        settings = BusinessSettings(salon_name="Test Salon")
        db_session.add(settings)
    settings.working_hours = {
        key: {"is_open": True, "open_time": "10:00", "close_time": "22:00"}
        for key in DAY_KEYS
    }
    db_session.commit()

    _create(client, headers, customer, barber, service, at="10:00")

    resp = client.get(
        "/api/v1/appointments/summary",
        params={"date_filter": "tomorrow"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    # 12 working hours per provider; the exact total scales with however many
    # active providers the fixture has, so assert against the reported capacity.
    assert body["capacity_minutes"] >= 720
    assert body["booked_minutes"] == 30
    assert body["utilization_percent"] == round(
        body["booked_minutes"] * 100 / body["capacity_minutes"]
    )

    # A second provider doubles the default capacity; one chair caps it back.
    db_session.add(
        Employee(
            full_name="Barber Two",
            phone_primary="01009998889",
            job_title="barber",
        )
    )
    settings.chairs_count = None
    db_session.commit()
    two_providers = client.get(
        "/api/v1/appointments/summary",
        params={"date_filter": "tomorrow"},
        headers=headers,
    ).json()["capacity_minutes"]
    assert two_providers == body["capacity_minutes"] * 2

    settings.chairs_count = 1
    db_session.commit()
    one_chair = client.get(
        "/api/v1/appointments/summary",
        params={"date_filter": "tomorrow"},
        headers=headers,
    ).json()["capacity_minutes"]
    assert one_chair == body["capacity_minutes"]

    wide = client.get(
        "/api/v1/appointments/summary",
        params={"date_filter": "all"},
        headers=headers,
    )
    assert wide.status_code == 200, wide.text
    assert wide.json()["capacity_minutes"] is None
