import pytest

from app.core.clock import utc_now_naive

from app.models.cash_transaction import CashTransaction
from tests.helpers import auth_headers, make_user


_counter = 0


def _seed_tx(db_session, direction, amount, payment_method="cash", tx_type=None, note=""):
    global _counter
    _counter += 1
    tx = CashTransaction(
        transaction_no=f"CASH-TEST-{_counter:06d}",
        type=tx_type or ("invoice_payment" if direction == "in" else "expense_payment"),
        direction=direction,
        amount=amount,
        payment_method=payment_method,
        notes=note,
        is_voided=0,
        # cash_transactions stores naive UTC, not the shop's wall clock.
        transaction_date=utc_now_naive(),
    )
    db_session.add(tx)
    db_session.commit()
    db_session.refresh(tx)
    return tx


def test_transactions_exposes_total_count_header(client, db_session):
    make_user(db_session, username="cashier1", role="cashier")
    headers = auth_headers(client, username="cashier1")
    for _ in range(3):
        _seed_tx(db_session, "in", 100)
    resp = client.get(
        "/api/v1/cashbox/transactions",
        params={"page": 1, "limit": 10, "is_voided": False},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("x-total-count") == "3"
    assert resp.headers.get("x-page") == "1"
    assert resp.headers.get("x-page-size") == "10"


def test_stats_breakdown_respects_period_filter(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    _seed_tx(db_session, "in", 1000)
    resp = client.get(
        "/api/v1/cashbox/stats",
        params={"period": "day"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    breakdown_total = sum(item["value"] for item in body["breakdown"])
    assert breakdown_total > 0
    resp_all = client.get(
        "/api/v1/cashbox/stats",
        params={"period": "all"},
        headers=headers,
    )
    assert resp_all.status_code == 200
    assert sum(item["value"] for item in resp_all.json()["breakdown"]) >= breakdown_total


def test_insights_reports_the_ledger(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    _seed_tx(db_session, "in", 5000, tx_type="invoice_payment")
    _seed_tx(db_session, "out", 1500, tx_type="expense_payment", note="توريد مخزون")

    resp = client.get(
        "/api/v1/cashbox/insights",
        params={"days": 30},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total_in"] == 5000
    assert body["total_out"] == 1500
    assert body["net"] == 3500
    assert body["active_days"] == 1
    assert body["top_expense_types"][0]["type"] == "expense_payment"
    assert body["top_expense_types"][0]["value"] == 1500
    assert body["largest_outflow"]["amount"] == 1500
    assert len(body["series"]) == 1


def test_insights_empty_database(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    resp = client.get(
        "/api/v1/cashbox/insights",
        params={"days": 30},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["net"] == 0
    assert body["top_expense_types"] == []
    assert body["largest_outflow"] is None
