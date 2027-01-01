"""Recurring generation must never write into an approved (closed) month.

Regression for the gap where ``generate_due_expenses`` bypassed the month
lock: a due date inside a closed month could still produce an approved
expense - and its outgoing cash movement - after the owner had approved the
month, so the closure's totals stopped describing the month.
"""
from datetime import date, datetime, timezone

import pytest
from fastapi import HTTPException

from app.models.month_closure import MonthClosure
from app.services.expense_recurring import generate_due_expenses
from tests.helpers import auth_headers, make_user


def _headers(client, db_session, username, role):
    user = make_user(db_session, username=username, role=role)
    return user, auth_headers(client, username=username)


def _create_template(client, headers):
    created = client.post(
        "/api/v1/expenses/recurring",
        json={
            "title": "إيجار دوري",
            "amount": 300,
            "category": "إيجار",
            "recipient_name": "المالك",
            "payment_method": "cash",
            "frequency": "monthly",
            "day_of_month": 5,
            "start_date": "2026-01-05",
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    return created.json()["id"]


def _close_month(db_session, owner, year: int, month: int):
    db_session.add(
        MonthClosure(
            year=year,
            month=month,
            closed_at=datetime.now(timezone.utc),
            closed_by_user_id=owner.id,
            invoice_count=0,
            total_amount=0,
        )
    )
    db_session.commit()


def test_scheduler_skips_due_dates_in_approved_month(client, db_session):
    owner, headers = _headers(client, db_session, "rclock1", "owner")
    assert (
        client.post(
            "/api/v1/cashbox/transactions",
            json={"direction": "in", "amount": 5000, "payment_method": "cash"},
            headers=headers,
        ).status_code
        == 200
    )
    _create_template(client, headers)
    _close_month(db_session, owner, 2026, 1)

    made = generate_due_expenses(db_session, today=date(2026, 2, 10))
    db_session.commit()

    # January is closed: only the February occurrence is written.
    assert [e.business_date.isoformat() for e in made] == ["2026-02-05"]


def test_manual_generate_raises_for_approved_month(client, db_session):
    owner, headers = _headers(client, db_session, "rclock2", "owner")
    assert (
        client.post(
            "/api/v1/cashbox/transactions",
            json={"direction": "in", "amount": 5000, "payment_method": "cash"},
            headers=headers,
        ).status_code
        == 200
    )
    template_id = _create_template(client, headers)
    _close_month(db_session, owner, 2026, 1)

    # The scheduler path skips; the manual button path must say why.
    with pytest.raises(HTTPException) as excinfo:
        generate_due_expenses(db_session, today=date(2026, 2, 10), on_locked="raise")
    assert excinfo.value.status_code == 400
    db_session.rollback()

    resp = client.post(
        f"/api/v1/expenses/recurring/{template_id}/generate", headers=headers
    )
    assert resp.status_code == 400
    assert "معتمد" in resp.json()["detail"]
