"""Phase 3 regressions: needs-attention board, category budgets,
recurring expense generation.
"""
from datetime import date, datetime, timezone
from decimal import Decimal

from app.core.clock import salon_now
from app.models.cash_transaction import CashTransaction
from app.models.expense import Expense
from app.models.pos_shift import PosShift
from app.services.expense_recurring import generate_due_expenses
from tests.helpers import auth_headers, make_user


def _headers(client, db_session, username, role):
    user = make_user(db_session, username=username, role=role)
    return user, auth_headers(client, username=username)


def _deposit(client, headers, amount):
    return client.post(
        "/api/v1/cashbox/transactions",
        json={"direction": "in", "amount": amount, "payment_method": "cash"},
        headers=headers,
    )


def _items_by_key(body):
    return {item["key"]: item for item in body["items"]}


# ---------------------------------------------------------------- needs attention

def test_needs_attention_surfaces_pending_and_settlement_gaps(client, db_session):
    owner, owner_headers = _headers(client, db_session, "naowner", "owner")
    _, cashier_headers = _headers(client, db_session, "nacash", "cashier")
    assert _deposit(client, owner_headers, 5000).status_code == 200

    # Cashier-created expense waits in pending_audit.
    pending = client.post(
        "/api/v1/expenses",
        json={"title": "منتظر", "amount": 700, "category": "مستلزمات", "payment_method": "cash"},
        headers=cashier_headers,
    )
    assert pending.status_code == 201, pending.text
    assert pending.json()["status"] == "pending_audit"

    # Closed shift never counted + counted shift with a shortage.
    now = datetime.now(timezone.utc)
    db_session.add_all([
        PosShift(user_id=owner.id, status="closed", opened_at=now, closed_at=now,
                 opening_cash=Decimal("0"), expected_closing_cash=Decimal("300")),
        PosShift(user_id=owner.id, status="closed", opened_at=now, closed_at=now,
                 opening_cash=Decimal("0"), expected_closing_cash=Decimal("500"),
                 actual_closing_cash=Decimal("450")),
    ])
    # Ledger activity in a past month with no closure signed off.
    db_session.add(
        CashTransaction(
            direction="in", type="manual_deposit", amount=Decimal("10"),
            payment_method="cash", transaction_date=datetime(2026, 10, 15, 12, 0),
            user_id=owner.id, created_by_user_id=owner.id,
        )
    )
    db_session.commit()

    resp = client.get("/api/v1/reports/needs-attention", headers=owner_headers)
    assert resp.status_code == 200, resp.text
    items = _items_by_key(resp.json())

    assert items["pending_expenses"]["count"] == 1
    assert items["pending_expenses"]["total"] == 700.0
    assert items["unsettled_shifts"]["count"] == 1
    assert items["shortage_shifts"]["count"] == 1
    assert items["shortage_shifts"]["total"] == 50.0
    assert items["shortage_shifts"]["severity"] == "danger"
    assert items["unapproved_settlements"]["count"] == 1
    assert items["unclosed_months"]["oldest_month"] == "2026-10"

    # Cashier cannot read the board.
    forbidden = client.get("/api/v1/reports/needs-attention", headers=cashier_headers)
    assert forbidden.status_code == 403


# ---------------------------------------------------------------- budgets

def test_budget_vs_actual_rating_and_delete(client, db_session):
    owner, owner_headers = _headers(client, db_session, "bdowner", "owner")
    _, cashier_headers = _headers(client, db_session, "bdcash", "cashier")
    assert _deposit(client, owner_headers, 20000).status_code == 200

    put = client.put(
        "/api/v1/expenses/budgets",
        json={"category": "إيجار", "monthly_amount": 5000},
        headers=owner_headers,
    )
    assert put.status_code == 200, put.text

    forbidden = client.put(
        "/api/v1/expenses/budgets",
        json={"category": "إيجار", "monthly_amount": 1},
        headers=cashier_headers,
    )
    assert forbidden.status_code == 403

    today = salon_now().date()
    day = f"{today.year:04d}-{today.month:02d}-10T00:00:00"
    for amount in (4000, 1500):
        created = client.post(
            "/api/v1/expenses",
            json={
                "title": "إيجار", "amount": amount, "category": "إيجار",
                "recipient_name": "المالك", "payment_method": "cash",
                "expense_date": day,
            },
            headers=owner_headers,
        )
        assert created.status_code == 201, created.text

    summary = client.get("/api/v1/expenses/budgets/summary", headers=owner_headers)
    assert summary.status_code == 200, summary.text
    rent = {row["category"]: row for row in summary.json()["categories"]}["إيجار"]
    assert rent["budget"] == 5000.0
    assert rent["actual"] == 5500.0
    assert rent["remaining"] == -500.0
    assert rent["pct"] == 110.0
    assert rent["status"] == "over"

    deleted = client.delete("/api/v1/expenses/budgets?category=إيجار", headers=owner_headers)
    assert deleted.status_code == 200
    summary2 = client.get("/api/v1/expenses/budgets/summary", headers=owner_headers)
    rent2 = {row["category"]: row for row in summary2.json()["categories"]}["إيجار"]
    assert rent2["budget"] is None
    assert rent2["status"] == "unbudgeted"


# ---------------------------------------------------------------- recurring

def test_recurring_monthly_generation_is_idempotent(client, db_session):
    owner, headers = _headers(client, db_session, "rcowner", "owner")
    assert _deposit(client, headers, 5000).status_code == 200

    created = client.post(
        "/api/v1/expenses/recurring",
        json={
            "title": "اشتراك", "amount": 300, "category": "مستلزمات",
            "payment_method": "cash", "frequency": "monthly",
            "day_of_month": 5, "start_date": "2026-01-05",
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    template_id = created.json()["id"]

    made = generate_due_expenses(db_session, today=date(2026, 3, 10))
    db_session.commit()
    assert len(made) == 3
    assert all(e.status == "approved" for e in made)
    assert _items_paths(made) == ["2026-01-05", "2026-02-05", "2026-03-05"]

    again = generate_due_expenses(db_session, today=date(2026, 3, 10))
    db_session.commit()
    assert again == []

    listed = client.get("/api/v1/expenses/recurring", headers=headers)
    assert listed.status_code == 200
    row = {t["id"]: t for t in listed.json()}[template_id]
    assert row["last_generated_date"] == "2026-03-05"
    assert row["next_due_date"] == "2026-04-05"


def _items_paths(expenses):
    return [e.business_date.isoformat() for e in expenses]


def test_recurring_requires_day_for_monthly(client, db_session):
    _, headers = _headers(client, db_session, "rcowner2", "owner")
    resp = client.post(
        "/api/v1/expenses/recurring",
        json={
            "title": "بدون يوم", "amount": 10, "category": "مستلزمات",
            "frequency": "monthly", "start_date": "2026-01-01",
        },
        headers=headers,
    )
    assert resp.status_code == 400
