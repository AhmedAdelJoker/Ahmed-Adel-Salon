"""Phase 1 foundation regressions for the finance pages.

Covers: the single-call archive month buckets (replacing 13 requests),
the cashbox /overview aggregate, DB CHECK constraints on the money
tables, recipient_name as a real column, payment-method normalisation,
and Decimal summary responses staying numeric on the wire.
"""
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.cash_transaction import CashTransaction
from app.models.expense import Expense
from tests.helpers import auth_headers, make_user


def _headers(client, db_session, username, role):
    user = make_user(db_session, username=username, role=role)
    return user, auth_headers(client, username=username)


def _deposit(client, headers, amount, **extra):
    payload = {"direction": "in", "amount": amount, "payment_method": "cash"}
    payload.update(extra)
    return client.post("/api/v1/cashbox/transactions", json=payload, headers=headers)


# ---------------------------------------------------------------- archive months

def test_archive_months_aggregates_one_year_in_one_call(client, db_session):
    _, headers = _headers(client, db_session, "archowner", "owner")
    assert _deposit(client, headers, 5000).status_code == 200

    seeds = [
        ("2026-01-10T00:00:00", 100),
        ("2026-01-20T00:00:00", 50),
        ("2026-03-05T00:00:00", 200),
    ]
    for expense_date, amount in seeds:
        resp = client.post(
            "/api/v1/expenses",
            json={
                "title": "مصروف اختبار",
                "amount": amount,
                "category": "مستلزمات",
                "payment_method": "cash",
                "expense_date": expense_date,
            },
            headers=headers,
        )
        assert resp.status_code == 201, resp.text

    resp = client.get("/api/v1/expenses/archive/months?year=2026", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["year"] == 2026
    assert len(body["months"]) == 12
    jan, feb, mar = body["months"][0], body["months"][1], body["months"][2]
    assert jan == {"month": 1, "key": "2026-01", "count": 2, "total": 150.0}
    assert feb["count"] == 0 and feb["total"] == 0.0
    assert mar["count"] == 1 and mar["total"] == 200.0
    assert body["total_count"] == 3
    assert body["total_amount"] == 350.0
    assert body["prev_year_total"] == 0.0

    # Cross-check against the per-month archive endpoint it replaces.
    archive = client.get(
        "/api/v1/expenses/archive?start_date=2026-01-01&end_date=2026-01-31",
        headers=headers,
    )
    assert archive.status_code == 200
    assert float(archive.json()["total_amount"]) == jan["total"]
    assert archive.json()["total"] == jan["count"]


# ---------------------------------------------------------------- cashbox overview

def test_cashbox_overview_matches_summary_stats_insights(client, db_session):
    _, headers = _headers(client, db_session, "ovowner", "owner")
    assert _deposit(client, headers, 1000).status_code == 200
    out = client.post(
        "/api/v1/cashbox/transactions",
        json={"direction": "out", "amount": 250, "payment_method": "cash"},
        headers=headers,
    )
    assert out.status_code == 200, out.text

    overview = client.get(
        "/api/v1/cashbox/overview?insights_days=365", headers=headers
    )
    assert overview.status_code == 200, overview.text
    body = overview.json()
    assert float(body["summary"]["cash_balance"]) == 750.0
    assert len(body["trend"]) == 7
    assert float(body["insights"]["total_in"]) == 1000.0
    assert float(body["insights"]["total_out"]) == 250.0
    assert float(body["insights"]["net"]) == 750.0

    summary = client.get("/api/v1/cashbox/summary", headers=headers)
    assert summary.status_code == 200
    assert float(summary.json()["cash_balance"]) == float(body["summary"]["cash_balance"])


# ---------------------------------------------------------------- DB constraints

def test_cash_transaction_checks_reject_bad_rows(db_session):
    bad_amount = CashTransaction(
        direction="in", type="manual_deposit", amount=Decimal("-5"), payment_method="cash"
    )
    db_session.add(bad_amount)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    bad_direction = CashTransaction(
        direction="sideways", type="manual_deposit", amount=Decimal("5"), payment_method="cash"
    )
    db_session.add(bad_direction)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_expense_checks_reject_bad_status(db_session):
    bad = Expense(
        amount=Decimal("10"),
        category="مستلزمات",
        status="maybe_approved",
        payment_method="cash",
    )
    db_session.add(bad)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


# ---------------------------------------------------------------- recipient + methods

def test_manual_deposit_stores_recipient_as_column(client, db_session):
    _, headers = _headers(client, db_session, "recowner", "owner")
    resp = _deposit(client, headers, 300, recipient_name="مورد الورق")
    assert resp.status_code == 200, resp.text
    assert resp.json()["recipient_name"] == "مورد الورق"
    row = db_session.query(CashTransaction).filter(CashTransaction.id == resp.json()["id"]).first()
    assert row.recipient_name == "مورد الورق"


def test_payment_method_normalised_and_aggregate_rejected(client, db_session):
    _, headers = _headers(client, db_session, "pmowner", "owner")
    resp = client.post(
        "/api/v1/cashbox/transactions",
        json={"direction": "in", "amount": 10, "payment_method": "WALLET"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["payment_method"] == "wallet"

    bad = client.post(
        "/api/v1/cashbox/transactions",
        json={"direction": "in", "amount": 10, "payment_method": "non_cash"},
        headers=headers,
    )
    assert bad.status_code == 400
