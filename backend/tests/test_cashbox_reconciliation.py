"""Cashbox integrity (Phase 3 items 1+5): vault reconciliation + daily
aggregates maintained by every movement writer."""

from decimal import Decimal

from app.models.cashbox_account import CashboxAccount
from app.models.cashbox_daily_aggregate import CashboxDailyAggregate
from tests.test_cashbox_insights import _seed_tx
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, username="owner1")


def test_consistent_after_api_create(client, db_session):
    headers = _owner(client, db_session)
    resp = client.post(
        "/api/v1/cashbox/transactions",
        json={"direction": "in", "amount": 250, "payment_method": "cash", "notes": "دفعة"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    fetched = client.get("/api/v1/cashbox/reconciliation", headers=headers)
    assert fetched.status_code == 200, fetched.text
    body = fetched.json()
    assert body["all_ok"] is True
    assert body["aggregates_ok"] is True
    assert body["aggregates_movements"] == body["ledger_movements"] == 1
    cash = [a for a in body["accounts"] if a["payment_method"] == "cash"][0]
    assert cash["ok"] is True
    assert cash["cached_balance"] == 250
    assert cash["ledger_balance"] == 250


def test_drift_detected_and_rebuild_fixes_aggregates(client, db_session):
    headers = _owner(client, db_session)
    # Direct ledger inserts bypass the vault delta + aggregates on purpose:
    # this is exactly the drift the reconciliation exists to catch.
    _seed_tx(db_session, "in", 300)
    _seed_tx(db_session, "out", 100)
    db_session.add(CashboxAccount(payment_method="cash", balance=Decimal("999")))
    db_session.commit()

    body = client.get("/api/v1/cashbox/reconciliation", headers=headers).json()
    assert body["all_ok"] is False
    assert body["aggregates_ok"] is False
    cash = [a for a in body["accounts"] if a["payment_method"] == "cash"][0]
    assert cash["ok"] is False
    assert cash["delta"] == 799

    rebuilt = client.post("/api/v1/cashbox/reconciliation/rebuild", headers=headers)
    assert rebuilt.status_code == 200, rebuilt.text
    rebuilt_body = rebuilt.json()
    assert rebuilt_body["movements"] == 2
    assert rebuilt_body["reconciliation"]["aggregates_ok"] is True
    # The wrong cached balance still drifts until a human fixes the vault.
    assert rebuilt_body["reconciliation"]["all_ok"] is False

    account = db_session.query(CashboxAccount).filter_by(payment_method="cash").one()
    account.balance = Decimal("200")
    db_session.commit()
    fixed = client.get("/api/v1/cashbox/reconciliation", headers=headers).json()
    assert fixed["all_ok"] is True


def test_void_rolls_back_aggregate(client, db_session):
    headers = _owner(client, db_session)
    make_user(db_session, username="manager1", role="manager")
    manager_headers = auth_headers(client, username="manager1")

    created = client.post(
        "/api/v1/cashbox/transactions",
        json={"direction": "in", "amount": 400, "payment_method": "cash", "notes": "x"},
        headers=headers,
    )
    assert created.status_code == 200, created.text
    tx_id = created.json()["id"]
    agg = db_session.query(CashboxDailyAggregate).one()
    assert agg.movement_count == 1
    assert agg.total_amount == Decimal("400")

    voided = client.post(
        f"/api/v1/cashbox/transactions/{tx_id}/void",
        json={"reason": "إدخال خاطئ"},
        headers=manager_headers,
    )
    assert voided.status_code == 200, voided.text
    db_session.refresh(agg)
    assert agg.movement_count == 0
    assert agg.total_amount == Decimal("0")


def test_reconciliation_requires_approver(client, db_session):
    make_user(db_session, username="cashier1", role="cashier")
    headers = auth_headers(client, username="cashier1")
    resp = client.get("/api/v1/cashbox/reconciliation", headers=headers)
    assert resp.status_code == 403
