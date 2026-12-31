"""business_date normalization to salon calendar day (Africa/Cairo).

The expense `business_date` must be the salon's calendar day, not the write
instant or the client's timezone. A timezone-aware `expense_date` from a
client in a negative-offset zone (e.g. UTC-5) must not slip the row into the
previous salon day.
"""

from datetime import datetime, timedelta, timezone

from app.crud.core_business import create_cash_transaction
from app.models.expense import Expense
from tests.helpers import auth_headers, make_user


def _owner(client, db_session, username="bizdate-owner"):
    user = make_user(db_session, username=username, password="Ownerpass1", role="owner")
    # Owner-created expenses are auto-approved and move cash out: fund the vault.
    create_cash_transaction(
        db_session, direction="in", amount=50000.0,
        transaction_type="opening_balance", user_id=user.id,
    )
    return auth_headers(client, username=username, password="Ownerpass1")


def _employee(db_session, phone="01007776655"):
    from app.models.employee import Employee
    employee = Employee(
        full_name="BizDate Employee",
        phone_primary=phone,
        job_title="barber",
        is_active=True,
    )
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def test_create_expense_business_date_is_salon_day_not_client_tz(client, db_session):
    """A UTC-5 client sending 2026-12-15T22:00:00-05:00 (client's local date 15,
    but 2026-12-16 03:00 UTC = 2026-12-16 05:00 Africa/Cairo) must land on the
    salon day 2026-12-16, NOT the client's 2026-12-15 — this discriminates
    against the old `.date()` on the raw client stamp."""
    headers = _owner(client, db_session)
    employee = _employee(db_session)

    aware_utc_minus_5 = datetime(2026, 12, 15, 22, 0, tzinfo=timezone(timedelta(hours=-5)))
    payload = {
        "title": "أدوات",
        "amount": 250.0,
        "category": "أخرى",
        "expense_date": aware_utc_minus_5.isoformat(),
        "recipient_name": "Test Vendor",
    }
    resp = client.post("/api/v1/expenses", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    assert resp.json()["business_date"] == "2026-12-16"


def test_create_expense_utc_aware_midnight_utc_is_next_salon_day(client, db_session):
    """UTC midnight 2026-12-15T00:00:00Z = 2026-12-15 03:00 Africa/Cairo (winter).
    Must land on salon day 2026-12-15."""
    headers = _owner(client, db_session)
    employee = _employee(db_session)

    aware_utc = datetime(2026, 12, 15, 0, 0, tzinfo=timezone.utc)
    payload = {
        "title": "إيجار",
        "amount": 5000.0,
        "category": "إيجار",
        "expense_date": aware_utc.isoformat(),
        "recipient_name": "Landlord",
    }
    resp = client.post("/api/v1/expenses", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    assert resp.json()["business_date"] == "2026-12-15"


def test_create_expense_naive_utc_midnight_is_same_day_salon(client, db_session):
    """Naive UTC midnight is treated as UTC, not salon local.
    2026-12-15T00:00:00 (naive) -> UTC midnight -> 2026-12-15 03:00 Cairo -> business_date 2026-12-15."""
    headers = _owner(client, db_session)
    employee = _employee(db_session)

    naive_utc = datetime(2026, 12, 15, 0, 0)  # naive, treated as UTC
    payload = {
        "title": "كهرباء",
        "amount": 1200.0,
        "category": "خدمات",
        "expense_date": naive_utc.isoformat(),
    }
    resp = client.post("/api/v1/expenses", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    assert resp.json()["business_date"] == "2026-12-15"


def test_create_expense_no_expense_date_uses_salon_today(client, db_session):
    """Omitting expense_date uses aware utc_now() -> normalized to salon today."""
    headers = _owner(client, db_session)
    employee = _employee(db_session)

    # No expense_date in payload
    payload = {
        "title": "مصاريف",
        "amount": 100.0,
        "category": "أخرى",
    }
    resp = client.post("/api/v1/expenses", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    from app.core.clock import salon_now
    expected = salon_now().date().isoformat()
    assert resp.json()["business_date"] == expected


def test_create_expense_naive_non_utc_treated_as_utc(client, db_session):
    """Naive non-UTC (e.g., 2026-12-15T23:00:00 with no tzinfo) is treated as UTC per storage convention.
    2026-12-15T23:00:00 naive -> UTC 23:00 -> salon 2026-12-16 02:00 -> business_date 2026-12-16."""
    headers = _owner(client, db_session)
    employee = _employee(db_session)

    naive_late = datetime(2026, 12, 15, 23, 0, 0)  # naive, treated as UTC
    payload = {
        "title": "مصاريف ليلية",
        "amount": 100.0,
        "category": "أخرى",
        "expense_date": naive_late.isoformat(),
    }
    resp = client.post("/api/v1/expenses", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    assert resp.json()["business_date"] == "2026-12-16"


def test_create_expense_omitted_date_at_late_cairo_evening_stays_salon_day(client, db_session, monkeypatch):
    """When expense_date is omitted, the stored instant must stay aware UTC and
    business_date must be the salon day even at 22:30 Cairo on a month's last day
    (20:30 UTC). Passing naive salon_now() into utc_to_salon_naive would add the
    Cairo offset twice and slip the row into the next month."""
    headers = _owner(client, db_session)
    _employee(db_session)
    monkeypatch.setattr(
        "app.api.v1.endpoints.expenses.ledger.utc_now",
        lambda: datetime(2026, 12, 31, 20, 30, tzinfo=timezone.utc),
    )
    resp = client.post(
        "/api/v1/expenses",
        json={"title": "مصاريف ليلة رأس السنة", "amount": 100.0, "category": "أخرى"},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["business_date"] == "2026-12-31"
    # Stored instant is UTC (20:30), which salonDayKey reads back as 22:30 Cairo on Dec 31.
    assert body["expense_date"].startswith("2026-12-31T20:30:00")
