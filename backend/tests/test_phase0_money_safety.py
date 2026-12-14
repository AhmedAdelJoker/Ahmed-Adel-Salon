"""Phase 0 money-safety regressions for the five finance pages.

Covers: locked vault balances (no balance_after race / no NULL
correction rows), idempotent creates, month-lock on manual cash
movements, loud 400s for bad dates and over-cap ranges, Maker-Checker
at SELF_APPROVAL_LIMIT, manual-movement voiding, and atomic audits.
"""
from datetime import datetime, timezone
from decimal import Decimal

from app.core.clock import salon_now
from app.models.activity_log import ActivityLog
from app.models.cash_transaction import CashTransaction
from app.models.cashbox_account import CashboxAccount
from app.models.expense import Expense
from app.models.month_closure import MonthClosure
from app.models.pos_shift import PosShift
from tests.helpers import auth_headers, make_user


def _headers(client, db_session, username, role):
    user = make_user(db_session, username=username, role=role)
    return user, auth_headers(client, username=username)


def _deposit(client, headers, amount, key=None):
    payload = {"direction": "in", "amount": amount, "payment_method": "cash"}
    if key:
        payload["idempotency_key"] = key
    return client.post("/api/v1/cashbox/transactions", json=payload, headers=headers)


def _vault_balance(db_session, method="cash"):
    account = (
        db_session.query(CashboxAccount)
        .filter(CashboxAccount.payment_method == method)
        .first()
    )
    return Decimal(str(account.balance)) if account else Decimal("0")


# ---------------------------------------------------------------- vault lock

def test_vault_balance_tracks_movements_and_refuses_overdraft(client, db_session):
    _, headers = _headers(client, db_session, "vaultcash", "cashier")
    dep = _deposit(client, headers, 100)
    assert dep.status_code == 200, dep.text
    assert float(dep.json()["balance_after"]) == 100

    ok = client.post(
        "/api/v1/cashbox/transactions",
        json={"direction": "out", "amount": 60, "payment_method": "cash"},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert float(ok.json()["balance_after"]) == 40

    refused = client.post(
        "/api/v1/cashbox/transactions",
        json={"direction": "out", "amount": 60, "payment_method": "cash"},
        headers=headers,
    )
    assert refused.status_code == 400
    assert _vault_balance(db_session) == Decimal("40.00")


def test_manual_create_is_idempotent_per_creator(client, db_session):
    _, headers = _headers(client, db_session, "idemcash", "cashier")
    first = _deposit(client, headers, 100, key="dep-key-1")
    second = _deposit(client, headers, 100, key="dep-key-1")
    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert second.json()["id"] == first.json()["id"]
    # The money moved once.
    assert _vault_balance(db_session) == Decimal("100.00")
    rows = db_session.query(CashTransaction).filter(
        CashTransaction.idempotency_key == "dep-key-1"
    ).all()
    assert len(rows) == 1


# ---------------------------------------------------------------- month lock

def test_manual_cash_movement_refused_in_closed_month(client, db_session):
    _, headers = _headers(client, db_session, "monthcash", "cashier")
    today = salon_now().date()
    db_session.add(
        MonthClosure(
            year=today.year,
            month=today.month,
            closed_at=datetime.now(timezone.utc),
            invoice_count=0,
            total_amount=Decimal("0"),
        )
    )
    db_session.commit()
    resp = _deposit(client, headers, 50)
    assert resp.status_code == 400
    assert "الشهر معتمد" in resp.json()["detail"]


# ---------------------------------------------------------------- voiding

def test_manager_can_void_manual_movement_with_reason(client, db_session):
    _, cashier_headers = _headers(client, db_session, "voidcash", "cashier")
    _, manager_headers = _headers(client, db_session, "voidmgr", "manager")
    dep = _deposit(client, cashier_headers, 100)
    assert dep.status_code == 200, dep.text
    tx_id = dep.json()["id"]

    voided = client.post(
        f"/api/v1/cashbox/transactions/{tx_id}/void",
        json={"reason": "إيداع خاطئ — مبلغ مكرر"},
        headers=manager_headers,
    )
    assert voided.status_code == 200, voided.text
    assert voided.json()["is_voided"] in (True, 1)
    assert _vault_balance(db_session) == Decimal("0.00")

    again = client.post(
        f"/api/v1/cashbox/transactions/{tx_id}/void",
        json={"reason": "محاولة ثانية"},
        headers=manager_headers,
    )
    assert again.status_code == 409


def test_void_refuses_linked_expense_movement(client, db_session):
    owner, owner_headers = _headers(client, db_session, "voidowner", "owner")
    _, manager_headers = _headers(client, db_session, "voidmgr2", "manager")
    assert _deposit(client, owner_headers, 500).status_code == 200
    created = client.post(
        "/api/v1/expenses",
        json={"title": "ورق مطبعة", "amount": 50, "category": "مستلزمات", "payment_method": "cash"},
        headers=owner_headers,
    )
    assert created.status_code in (200, 201), created.text
    cash_tx_id = created.json()["cash_transaction_id"]
    assert cash_tx_id

    refused = client.post(
        f"/api/v1/cashbox/transactions/{cash_tx_id}/void",
        json={"reason": "إلغاء من الخزنة"},
        headers=manager_headers,
    )
    assert refused.status_code == 400
    assert "مصدرها" in refused.json()["detail"]


# ---------------------------------------------------------------- dates

def test_cashbox_list_rejects_unparseable_date(client, db_session):
    _, headers = _headers(client, db_session, "datecash", "cashier")
    resp = client.get("/api/v1/cashbox/transactions?from_date=garbage", headers=headers)
    assert resp.status_code == 400


def test_financial_summary_rejects_bad_date_and_huge_range(client, db_session):
    _, headers = _headers(client, db_session, "dateowner", "owner")
    bad = client.get("/api/v1/reports/financial-summary?from_date=garbage", headers=headers)
    assert bad.status_code == 400
    huge = client.get(
        "/api/v1/reports/financial-summary?from_date=2020-01-01&to_date=2022-01-01",
        headers=headers,
    )
    assert huge.status_code == 400
    assert "366" in huge.json()["detail"]


# ---------------------------------------------------------------- expenses

def test_expense_create_is_idempotent_and_audited(client, db_session):
    owner, headers = _headers(client, db_session, "expowner", "owner")
    assert _deposit(client, headers, 1000).status_code == 200
    payload = {
        "title": "مستلزمات",
        "amount": 120,
        "category": "مستلزمات",
        "payment_method": "cash",
        "idempotency_key": "exp-key-1",
    }
    first = client.post("/api/v1/expenses", json=payload, headers=headers)
    second = client.post("/api/v1/expenses", json=payload, headers=headers)
    assert first.status_code == 201, first.text
    assert second.status_code == 201, second.text
    assert second.json()["id"] == first.json()["id"]
    rows = db_session.query(Expense).filter(Expense.idempotency_key == "exp-key-1").all()
    assert len(rows) == 1
    # Money moved exactly once: 1000 deposit - 120 expense.
    assert _vault_balance(db_session) == Decimal("880.00")
    audit = db_session.query(ActivityLog).filter(ActivityLog.action == "expense_created").all()
    assert len(audit) == 1


def test_maker_checker_blocks_self_approval_at_limit(client, db_session):
    owner, owner_headers = _headers(client, db_session, "mcowner", "owner")
    _, admin_headers = _headers(client, db_session, "mcadmin", "admin")
    assert _deposit(client, owner_headers, 20000).status_code == 200

    # Below the limit the owner still auto-approves as before.
    small = client.post(
        "/api/v1/expenses",
        json={"title": "صغير", "amount": 500, "category": "مستلزمات", "payment_method": "cash"},
        headers=owner_headers,
    )
    assert small.status_code == 201, small.text
    assert small.json()["status"] == "approved"

    # At/above the limit the owner's own expense waits for a checker.
    big = client.post(
        "/api/v1/expenses",
        json={"title": "إيجار", "amount": 15000, "category": "إيجار", "recipient_name": "المالك", "payment_method": "cash"},
        headers=owner_headers,
    )
    assert big.status_code == 201, big.text
    assert big.json()["status"] == "pending_audit"
    big_id = big.json()["id"]

    self_approve = client.post(f"/api/v1/expenses/{big_id}/approve", headers=owner_headers)
    assert self_approve.status_code == 403

    checked = client.post(f"/api/v1/expenses/{big_id}/approve", headers=admin_headers)
    assert checked.status_code == 200, checked.text
    assert checked.json()["status"] == "approved"


# ---------------------------------------------------------------- settlement

def test_settlement_correction_carries_balance_after(client, db_session):
    from app.services.cash_settlement_service import record_shift_settlement as _record_shift_settlement

    owner, _ = _headers(client, db_session, "settleowner", "owner")
    shift = PosShift(user_id=owner.id, status="closed", opened_at=datetime.now(timezone.utc))
    db_session.add(shift)
    db_session.flush()

    _record_shift_settlement(
        db_session,
        shift=shift,
        expected=Decimal("100"),
        counted=Decimal("80"),
        note="عجز وردية",
        variance_reason=None,
        actor=owner,
        occurred_at=datetime.now(timezone.utc),
    )
    db_session.commit()

    correction = db_session.query(CashTransaction).filter(
        CashTransaction.type == "settlement_correction"
    ).first()
    assert correction is not None
    assert correction.balance_after is not None
    assert Decimal(str(correction.balance_after)) == Decimal("-20.00")
    assert _vault_balance(db_session) == Decimal("-20.00")
