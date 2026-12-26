"""Bulk expense decisions reuse the single-record approval safeguards."""

from tests.helpers import auth_headers, make_user

from app.crud.core_business import create_cash_transaction
from app.models.cash_transaction import CashTransaction
from app.models.expense import Expense


def _seed_cash(db_session, user_id, amount: float = 50000.0):
    create_cash_transaction(
        db_session,
        direction="in",
        amount=amount,
        transaction_type="opening_balance",
        user_id=user_id,
    )


def _create(client, headers, amount, title="مصروف معلق"):
    resp = client.post(
        "/api/v1/expenses",
        json={"title": title, "amount": amount, "category": "أخرى", "payment_method": "cash"},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _live_moves(db_session, expense_id):
    return (
        db_session.query(CashTransaction)
        .filter(
            CashTransaction.reference_type == "expense",
            CashTransaction.reference_id == expense_id,
            CashTransaction.type == "expense_payment",
            CashTransaction.is_voided == 0,
        )
        .all()
    )


def test_bulk_approve_and_reject_skip_ineligible_records(client, db_session):
    owner = make_user(db_session, username="bulk_owner", password="Ownerpass1", role="owner")
    make_user(db_session, username="bulk_cashier", password="Cashier123", role="cashier")
    owner_headers = auth_headers(client, "bulk_owner", "Ownerpass1")
    cashier_headers = auth_headers(client, "bulk_cashier", "Cashier123")
    _seed_cash(db_session, owner.id)

    first = _create(client, cashier_headers, 100.0, "مصروف أول")
    second = _create(client, cashier_headers, 200.0, "مصروف ثانٍ")
    rejected = _create(client, cashier_headers, 300.0, "مصروف مرفوض")
    approved = _create(client, owner_headers, 400.0, "مصروف معتمد")
    assert first["status"] == second["status"] == rejected["status"] == "pending_audit"
    assert approved["status"] == "approved"

    denied = client.post(
        "/api/v1/expenses/bulk-decision",
        json={"ids": [first["id"]], "action": "approve"},
        headers=cashier_headers,
    )
    assert denied.status_code == 403, denied.text

    approved_result = client.post(
        "/api/v1/expenses/bulk-decision",
        json={
            "ids": [first["id"], second["id"], approved["id"], first["id"], 999999],
            "action": "approve",
        },
        headers=owner_headers,
    )
    assert approved_result.status_code == 200, approved_result.text
    body = approved_result.json()
    assert body["decided_ids"] == [first["id"], second["id"]]
    assert body["decided_count"] == 2
    assert body["total_requested"] == 4
    assert {row["id"] for row in body["skipped"]} == {approved["id"], 999999}
    assert len(_live_moves(db_session, first["id"])) == 1
    assert len(_live_moves(db_session, second["id"])) == 1

    rejected_result = client.post(
        "/api/v1/expenses/bulk-decision",
        json={"ids": [rejected["id"], first["id"]], "action": "reject"},
        headers=owner_headers,
    )
    assert rejected_result.status_code == 200, rejected_result.text
    body = rejected_result.json()
    assert body["decided_ids"] == [rejected["id"]]
    assert [row["id"] for row in body["skipped"]] == [first["id"]]

    assert db_session.query(Expense).filter(Expense.id == first["id"]).one().status == "approved"
    assert db_session.query(Expense).filter(Expense.id == rejected["id"]).one().status == "rejected"
    assert _live_moves(db_session, rejected["id"]) == []


def test_bulk_approve_keeps_self_approval_limit_as_a_skip(client, db_session):
    owner = make_user(db_session, username="bulk_big_owner", password="Ownerpass1", role="owner")
    other_owner = make_user(db_session, username="bulk_other_owner", password="Ownerpass2", role="owner")
    owner_headers = auth_headers(client, "bulk_big_owner", "Ownerpass1")
    other_headers = auth_headers(client, "bulk_other_owner", "Ownerpass2")
    _seed_cash(db_session, owner.id, 50000.0)

    big = _create(client, owner_headers, 12000.0, "مصروف كبير")
    assert big["status"] == "pending_audit"

    skipped = client.post(
        "/api/v1/expenses/bulk-decision",
        json={"ids": [big["id"]], "action": "approve"},
        headers=owner_headers,
    )
    assert skipped.status_code == 200, skipped.text
    body = skipped.json()
    assert body["decided_ids"] == []
    assert body["skipped"][0]["id"] == big["id"]
    assert "يتطلب اعتماد مستخدم آخر" in body["skipped"][0]["detail"]
    assert db_session.query(Expense).filter(Expense.id == big["id"]).one().status == "pending_audit"

    approved = client.post(
        "/api/v1/expenses/bulk-decision",
        json={"ids": [big["id"]], "action": "approve"},
        headers=other_headers,
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["decided_ids"] == [big["id"]]
    assert len(_live_moves(db_session, big["id"])) == 1
