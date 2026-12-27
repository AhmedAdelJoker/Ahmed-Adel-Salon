"""Contract tests for two-stage expense edits and shared month governance."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from tests.helpers import auth_headers, make_user

from app.core.clock import salon_now
from app.crud.core_business import create_cash_transaction, get_cash_balance
from app.models.activity_log import ActivityLog
from app.models.cash_transaction import CashTransaction
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.month_closure import MonthClosure
from app.models.user import User


def _seed_cash(db_session, user_id, amount: float = 5000.0):
    create_cash_transaction(
        db_session,
        direction="in",
        amount=amount,
        transaction_type="opening_balance",
        user_id=user_id,
    )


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


def _owner_expense(client, owner_headers, **overrides):
    payload = {"title": "إيجار المحل", "amount": 1000.0, "category": "إيجار", "recipient_name": "مالك"}
    payload.update(overrides)
    resp = client.post("/api/v1/expenses", json=payload, headers=owner_headers)
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["status"] == "approved"
    return body


def _request_edit(client, headers, expense_id, values):
    resp = client.post(
        f"/api/v1/expenses/{expense_id}/edit-requests",
        json={"reason": "تصحيح قيمة الفاتورة", "requested_values": values},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_approved_edit_requires_manager_then_owner_and_swaps_cash_once(
    client, db_session
):
    owner = make_user(db_session, username="owner1", password="Ownerpass1", role="owner")
    manager = make_user(db_session, username="manager1", password="Manager123", role="manager")
    make_user(db_session, username="accountant1", password="Account123", role="accountant")
    owner_headers = auth_headers(client, "owner1", "Ownerpass1")
    manager_headers = auth_headers(client, "manager1", "Manager123")
    accountant_headers = auth_headers(client, "accountant1", "Account123")
    _seed_cash(db_session, owner.id)

    previous_day = (salon_now().date().replace(day=1) - timedelta(days=1)).replace(day=15)
    created = _owner_expense(client, owner_headers)
    eid = created["id"]
    balance_before = get_cash_balance(db_session, "cash")

    request = _request_edit(
        client,
        accountant_headers,
        eid,
        {"amount": 1500.0, "expense_date": previous_day.isoformat()},
    )
    request_id = request["id"]
    assert request["status"] == "pending_manager"
    assert request["requested_by_role"] == "accountant"

    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=accountant_headers
    ).status_code == 403
    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=owner_headers
    ).status_code == 403

    manager_review = client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve",
        json={"manager_note": "تمت المراجعة"},
        headers=manager_headers,
    )
    assert manager_review.status_code == 200, manager_review.text
    assert manager_review.json()["status"] == "pending_owner"
    assert manager_review.json()["manager_reviewed_by_user_id"] == manager.id
    assert manager_review.json()["manager_decision_note"] == "تمت المراجعة"
    assert float(db_session.query(Expense).filter(Expense.id == eid).one().amount) == 1000.0

    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=manager_headers
    ).status_code == 403

    final = client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve",
        json={"note": "اعتماد نهائي"},
        headers=owner_headers,
    )
    assert final.status_code == 200, final.text
    assert final.json()["status"] == "approved"
    assert final.json()["approved_by_user_id"] == owner.id

    expense = db_session.query(Expense).filter(Expense.id == eid).one()
    assert float(expense.amount) == 1500.0
    assert expense.business_date.isoformat() == previous_day.isoformat()
    all_moves = (
        db_session.query(CashTransaction)
        .filter(
            CashTransaction.reference_type == "expense",
            CashTransaction.reference_id == eid,
            CashTransaction.type == "expense_payment",
        )
        .all()
    )
    assert len(all_moves) == 2
    assert sum(bool(move.is_voided) for move in all_moves) == 1
    assert len(_live_moves(db_session, eid)) == 1
    assert float(_live_moves(db_session, eid)[0].amount) == 1500.0
    assert expense.cash_transaction_id == _live_moves(db_session, eid)[0].id
    assert get_cash_balance(db_session, "cash") == balance_before - Decimal("500")
    actions = {
        row.action for row in db_session.query(ActivityLog).filter(
            ActivityLog.entity_type == "expense_edit_request",
            ActivityLog.entity_id == request_id,
        )
    }
    assert {"expense_edit_manager_approved", "expense_edit_approved"} <= actions


def test_a_request_cannot_be_approved_twice(client, db_session):
    owner = make_user(db_session, username="owner2", password="Ownerpass2", role="owner")
    make_user(db_session, username="manager2", password="Manager123", role="manager")
    make_user(db_session, username="accountant2", password="Account123", role="accountant")
    owner_headers = auth_headers(client, "owner2", "Ownerpass2")
    manager_headers = auth_headers(client, "manager2", "Manager123")
    accountant_headers = auth_headers(client, "accountant2", "Account123")
    _seed_cash(db_session, owner.id)

    created = _owner_expense(client, owner_headers, amount=400.0)
    eid = created["id"]
    request_id = _request_edit(client, accountant_headers, eid, {"amount": 800.0})["id"]
    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=manager_headers
    ).status_code == 200
    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=owner_headers
    ).status_code == 200

    balance_after_first = get_cash_balance(db_session, "cash")
    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=owner_headers
    ).status_code == 409
    assert get_cash_balance(db_session, "cash") == balance_after_first
    assert float(db_session.query(Expense).filter(Expense.id == eid).one().amount) == 800.0


def test_manager_cannot_supply_both_review_stages(client, db_session):
    admin = make_user(db_session, username="admin_separation", role="admin")
    owner = make_user(db_session, username="owner_separation", role="owner")
    make_user(db_session, username="cashier_separation", role="cashier")
    admin_headers = auth_headers(client, username="admin_separation")
    owner_headers = auth_headers(client, username="owner_separation")
    cashier_headers = auth_headers(client, username="cashier_separation")
    _seed_cash(db_session, admin.id)
    created = _owner_expense(client, admin_headers, amount=250.0)
    request_id = _request_edit(client, cashier_headers, created["id"], {"amount": 300.0})["id"]

    reviewed = client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=admin_headers
    )
    assert reviewed.status_code == 200, reviewed.text
    denied = client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=admin_headers
    )
    assert denied.status_code == 403, denied.text
    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=owner_headers
    ).status_code == 200


def test_an_approved_month_refuses_a_late_final_approval(client, db_session):
    owner = make_user(db_session, username="owner4", password="Ownerpass4", role="owner")
    make_user(db_session, username="manager4", password="Manager123", role="manager")
    make_user(db_session, username="cashier4", password="Cashier123", role="cashier")
    owner_headers = auth_headers(client, "owner4", "Ownerpass4")
    manager_headers = auth_headers(client, "manager4", "Manager123")
    cashier_headers = auth_headers(client, "cashier4", "Cashier123")
    _seed_cash(db_session, owner.id)

    last_month = salon_now().date().replace(day=1) - timedelta(days=1)
    created = _owner_expense(
        client, owner_headers, amount=120.0, expense_date=last_month.replace(day=10).isoformat()
    )
    approved = client.post(
        f"/api/v1/expenses/months/{last_month.year}/{last_month.month}/approve",
        headers=owner_headers,
    )
    assert approved.status_code == 200, approved.text

    request = ExpenseEditRequest(
        expense_id=created["id"],
        requested_by_user_id=db_session.query(User).filter_by(username="cashier4").one().id,
        requested_by_role_snapshot="cashier",
        reason="stale review",
        old_values={"amount": 120.0},
        requested_values={"amount": 140.0},
        status="pending_owner",
        manager_reviewed_by_user_id=db_session.query(User).filter_by(username="manager4").one().id,
    )
    db_session.add(request)
    db_session.commit()
    db_session.refresh(request)
    denied = client.post(
        f"/api/v1/expense-edit-requests/{request.id}/approve", json={}, headers=owner_headers
    )
    assert denied.status_code == 400, denied.text
    assert "معتمد" in denied.json()["detail"]
    assert float(db_session.query(Expense).filter(Expense.id == created["id"]).one().amount) == 120.0


def test_the_requester_cannot_review_their_own_request(client, db_session):
    owner = make_user(db_session, username="owner3", role="owner")
    manager = make_user(db_session, username="manager3", role="manager")
    make_user(db_session, username="cashier3", role="cashier")
    owner_headers = auth_headers(client, username="owner3")
    manager_headers = auth_headers(client, username="manager3")
    cashier_headers = auth_headers(client, username="cashier3")
    _seed_cash(db_session, owner.id)
    created = _owner_expense(client, owner_headers, amount=250.0)

    owner_request = client.post(
        f"/api/v1/expenses/{created['id']}/edit-requests",
        json={"reason": "تصحيح", "requested_values": {"amount": 300.0}},
        headers=owner_headers,
    )
    assert owner_request.status_code == 400
    assert "مباشر" in owner_request.json()["detail"]

    request_id = _request_edit(client, manager_headers, created["id"], {"amount": 300.0})["id"]
    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=manager_headers
    ).status_code == 403
    assert float(db_session.query(Expense).filter(Expense.id == created["id"]).one().amount) == 250.0


def test_expense_month_approval_and_reopen_require_owner_reason(client, db_session):
    owner = make_user(db_session, username="owner_month", role="owner")
    owner_headers = auth_headers(client, username="owner_month")
    previous_month = (salon_now().date().replace(day=1) - timedelta(days=1))
    path = f"/api/v1/expenses/months/{previous_month.year}/{previous_month.month}"

    for role in ("manager", "accountant", "cashier"):
        username = f"{role}_month"
        make_user(db_session, username=username, role=role)
        headers = auth_headers(client, username)
        assert client.post(f"{path}/approve", headers=headers).status_code == 403
        assert client.request("DELETE", path, json={"reason": "اختبار"}, headers=headers).status_code == 403

    approved = client.post(f"{path}/approve", headers=owner_headers)
    assert approved.status_code == 200, approved.text
    state = approved.json()
    assert state["reopen_allowed"] is True
    assert db_session.query(MonthClosure).count() == 1
    assert client.delete(path, headers=owner_headers).status_code == 422
    assert client.request("DELETE", path, json={"reason": "x"}, headers=owner_headers).status_code == 422

    manager_headers = auth_headers(client, username="manager_month")
    assert client.request("DELETE", path, json={"reason": "اختبار"}, headers=manager_headers).status_code == 403
    assert db_session.query(MonthClosure).count() == 1

    reopened = client.request("DELETE", path, json={"reason": "تصحيح موثق"}, headers=owner_headers)
    assert reopened.status_code == 200, reopened.text
    assert db_session.query(MonthClosure).count() == 0
    audit = db_session.query(ActivityLog).filter_by(action="month_reopened").one()
    assert "تصحيح موثق" in audit.description


def test_reopen_is_denied_at_the_thirty_day_deadline(client, db_session):
    owner = make_user(db_session, username="owner_deadline", role="owner")
    headers = auth_headers(client, username="owner_deadline")
    previous_month = (salon_now().date().replace(day=1) - timedelta(days=1))
    path = f"/api/v1/expenses/months/{previous_month.year}/{previous_month.month}"
    assert client.post(path + "/approve", headers=headers).status_code == 200
    closure = db_session.query(MonthClosure).one()
    closure.closed_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=30)
    db_session.commit()

    denied = client.request("DELETE", path, json={"reason": "تصحيح متأخر"}, headers=headers)
    assert denied.status_code == 400, denied.text
    assert "انتهت مهلة" in denied.json()["detail"]
    assert db_session.query(MonthClosure).count() == 1


def test_pending_expenses_and_edit_requests_block_month_closure(client, db_session):
    owner = make_user(db_session, username="owner_ready", role="owner")
    make_user(db_session, username="cashier_ready", role="cashier")
    owner_headers = auth_headers(client, username="owner_ready")
    cashier_headers = auth_headers(client, username="cashier_ready")
    _seed_cash(db_session, owner.id)
    previous_month = (salon_now().date().replace(day=1) - timedelta(days=1))
    path = f"/api/v1/expenses/months/{previous_month.year}/{previous_month.month}"

    pending = client.post(
        "/api/v1/expenses",
        json={
            "title": "مصروف معلق",
            "amount": 120.0,
            "category": "أخرى",
            "expense_date": previous_month.replace(day=10).isoformat(),
        },
        headers=cashier_headers,
    )
    assert pending.status_code == 201, pending.text
    denied = client.post(path + "/approve", headers=owner_headers)
    assert denied.status_code == 400
    assert "مصروفات معلقة" in denied.json()["detail"]
    assert client.post(f"/api/v1/expenses/{pending.json()['id']}/reject", headers=owner_headers).status_code == 200

    approved = _owner_expense(
        client, owner_headers, amount=120.0, expense_date=previous_month.replace(day=10).isoformat()
    )
    request = _request_edit(client, cashier_headers, approved["id"], {"amount": 140.0})
    denied = client.post(path + "/approve", headers=owner_headers)
    assert denied.status_code == 400
    assert "طلبات تعديل معلقة" in denied.json()["detail"]
    assert db_session.query(MonthClosure).count() == 0
    pending_request = (
        db_session.query(ExpenseEditRequest).filter_by(id=request["id"]).one()
    )
    assert pending_request.status == "pending_manager"
    assert (
        float(db_session.query(Expense).filter_by(id=approved["id"]).one().amount)
        == 120.0
    )


def test_expense_receipt_download_requires_auth_and_serves_the_file_inline(
    client, db_session, monkeypatch, tmp_path
):
    owner = make_user(db_session, username="owner_receipt", role="owner")
    make_user(db_session, username="cashier_receipt", role="cashier")
    make_user(db_session, username="barber_receipt", role="barber")
    owner_headers = auth_headers(client, username="owner_receipt")
    cashier_headers = auth_headers(client, username="cashier_receipt")
    barber_headers = auth_headers(client, username="barber_receipt")

    upload_root = tmp_path / "expenses"
    upload_root.mkdir()
    monkeypatch.setattr(
        "app.api.v1.endpoints.expenses.ledger.get_upload_path",
        lambda folder: upload_root,
    )
    pdf = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"
    uploaded = client.post(
        "/api/v1/expenses/upload-invoice",
        files={"file": ("receipt.pdf", pdf, "application/pdf")},
        headers=owner_headers,
    )
    assert uploaded.status_code == 200, uploaded.text
    filename = uploaded.json()["url"].rsplit("/", 1)[-1]
    path = f"/api/v1/expenses/receipts/{filename}"

    # The three logins above left the last session in this client's cookie jar,
    # and the staff API now accepts the session cookie as a credential. Drop it
    # so this assertion is about "no credentials", not about the barber's role.
    client.cookies.clear()
    assert client.get(path).status_code == 401
    assert client.get(path, headers=barber_headers).status_code == 403
    for headers in (owner_headers, cashier_headers):
        downloaded = client.get(path, headers=headers)
        assert downloaded.status_code == 200, downloaded.text
        assert downloaded.headers["content-type"] == "application/pdf"
        assert downloaded.headers["content-disposition"].startswith("inline;")
        assert downloaded.content == pdf

    assert client.get(
        "/api/v1/expenses/receipts/missing.pdf", headers=owner_headers
    ).status_code == 404
    assert client.get(
        "/api/v1/expenses/receipts/..%5Csecret.pdf", headers=owner_headers
    ).status_code == 404
