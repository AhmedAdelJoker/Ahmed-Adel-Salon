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


def test_stats_drawer_expected_cash_tracks_open_shift(client, db_session):
    """Phase 3: with a shift open, the drawer figure is the expected cash
    from shift_window_totals (opening + cash sales - cash expenses), not
    the dashboard approximation. Zero invoices → expected == opening."""
    from decimal import Decimal

    from app.models.pos_shift import PosShift

    user = make_user(db_session, username="cashier1", role="cashier")
    headers = auth_headers(client, username="cashier1")
    db_session.add(
        PosShift(
            user_id=user.id,
            status="open",
            opening_cash=Decimal("500"),
            opened_at=utc_now_naive(),
        )
    )
    db_session.commit()

    resp = client.get("/api/v1/cashbox/stats", params={"period": "all"}, headers=headers)
    assert resp.status_code == 200, resp.text
    drawer = resp.json()["drawer"]
    assert drawer["open_shifts"] == 1
    assert drawer["expected_cash"] == 500
    assert drawer["opening_cash"] == 500
    assert drawer["balance"] == 500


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
    assert body["anomalies"] == []


def _seed_manual(db_session, direction, amount, tx_type, *, when, creator_id=None,
                 payment_method="cash", is_voided=0, voided_by=None, voided_at=None):
    global _counter
    _counter += 1
    tx = CashTransaction(
        transaction_no=f"CASH-TEST-{_counter:06d}",
        type=tx_type,
        direction=direction,
        amount=amount,
        payment_method=payment_method,
        created_by_user_id=creator_id,
        is_voided=is_voided,
        voided_by=voided_by,
        voided_at=voided_at,
        transaction_date=when,
    )
    db_session.add(tx)
    db_session.commit()
    db_session.refresh(tx)
    return tx


def test_anomalies_flag_duplicate_and_large_withdraw(client, db_session):
    """Defaults: same creator+amount+direction+method within 60s is a
    possible duplicate; a manual withdrawal over 10,000 is danger."""
    from datetime import timedelta

    user = make_user(db_session, username="cashier1", role="cashier")
    headers = auth_headers(client, username="cashier1")
    base = utc_now_naive()
    first = _seed_manual(db_session, "in", 500, "manual_deposit", when=base, creator_id=user.id)
    second = _seed_manual(
        db_session, "in", 500, "manual_deposit",
        when=base + timedelta(seconds=30), creator_id=user.id,
    )
    # Same amount 10 minutes later: outside the window, must not flag.
    _seed_manual(
        db_session, "in", 500, "manual_deposit",
        when=base + timedelta(minutes=10), creator_id=user.id,
    )
    big = _seed_manual(
        db_session, "out", 15000, "manual_withdraw",
        when=base + timedelta(minutes=20), creator_id=user.id,
    )

    resp = client.get("/api/v1/cashbox/insights", params={"days": 30}, headers=headers)
    assert resp.status_code == 200, resp.text
    anomalies = resp.json()["anomalies"]
    duplicates = [a for a in anomalies if a["kind"] == "possible_duplicate"]
    assert len(duplicates) == 1
    assert duplicates[0]["transaction_ids"] == [first.id, second.id]
    assert duplicates[0]["window_seconds"] == 30
    assert duplicates[0]["amount"] == 500

    large = [a for a in anomalies if a["kind"] == "large_manual_withdraw"]
    assert len(large) == 1
    assert large[0]["severity"] == "danger"
    assert large[0]["transaction_ids"] == [big.id]
    assert large[0]["amount"] == 15000


def test_anomalies_flag_repeated_voids_per_actor_per_day(client, db_session):
    """Default: more than 3 voids by one person in a salon day flags."""
    user = make_user(db_session, username="cashier1", role="cashier")
    other = make_user(db_session, username="cashier2", role="cashier")
    headers = auth_headers(client, username="cashier1")
    now = utc_now_naive()
    for _ in range(4):
        _seed_manual(
            db_session, "out", 100, "manual_withdraw", when=now,
            creator_id=user.id, is_voided=1, voided_by=user.id, voided_at=now,
        )
    for _ in range(2):
        _seed_manual(
            db_session, "out", 100, "manual_withdraw", when=now,
            creator_id=other.id, is_voided=1, voided_by=other.id, voided_at=now,
        )

    resp = client.get("/api/v1/cashbox/insights", params={"days": 30}, headers=headers)
    assert resp.status_code == 200, resp.text
    repeated = [a for a in resp.json()["anomalies"] if a["kind"] == "repeated_voids"]
    assert len(repeated) == 1
    assert repeated[0]["count"] == 4
    assert repeated[0]["actor_user_id"] == user.id
