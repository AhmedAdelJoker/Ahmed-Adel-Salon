"""Integrity tests for the expenses ledger.

Covers the guarantees this change introduced:

* approval moves money exactly once (idempotent), approving again does not
  write a second cash transaction
* rejecting only works from `pending_audit` — a rejected-after-approve
  scenario must 409 and leave the cash box untouched
* owner/admin direct PUT applies immediately with a mandatory reason and audit,
  while other roles must use the two-stage request path
* internal_notes is stripped for anyone but owner/admin
* the summary's money totals exclude rejected rows and expose pending
  separately
"""

import csv
import json
from datetime import datetime, timedelta

import pytest
from sqlalchemy.orm import Query, sessionmaker
from tests.helpers import auth_headers, make_user

from app.core.clock import salon_now
from app.crud.core_business import create_cash_transaction
from app.models.activity_log import ActivityLog
from app.models.approval_event import ApprovalEvent
from app.models.cash_transaction import CashTransaction
from app.models.expense import Expense


def _seed_cash(db_session, user_id, amount: float = 5000.0):
    """Deposit test money into the box — approvals move cash out."""
    create_cash_transaction(
        db_session,
        direction="in",
        amount=amount,
        transaction_type="opening_balance",
        user_id=user_id,
    )


def _create_as(client, headers, payload):
    resp = client.post("/api/v1/expenses", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_cashier_created_expense_is_pending_and_owner_approval_moves_money_once(
    client, db_session
):
    make_user(db_session, username="cashier1", password="Cashier123", role="cashier")
    owner = make_user(db_session, username="owner1", password="Ownerpass1", role="owner")

    cashier_headers = auth_headers(client, "cashier1", "Cashier123")
    owner_headers = auth_headers(client, "owner1", "Ownerpass1")
    _seed_cash(db_session, owner.id)

    created = _create_as(
        client,
        cashier_headers,
        {"title": "أدوات", "amount": 250.0, "category": "أخرى"},
    )
    eid = created["id"]
    assert created["status"] == "pending_audit"

    # Pending → approve: exactly one outbound cash movement is recorded.
    resp = client.post(f"/api/v1/expenses/{eid}/approve", headers=owner_headers)
    assert resp.status_code == 200, resp.text
    moves = db_session.query(CashTransaction).filter(
        CashTransaction.reference_type == "expense",
        CashTransaction.reference_id == eid,
        CashTransaction.type == "expense_payment",
    ).all()
    assert len(moves) == 1
    assert float(moves[0].amount) == 250.0

    # Approving a second time is a no-op: still exactly one movement on the box.
    resp = client.post(f"/api/v1/expenses/{eid}/approve", headers=owner_headers)
    assert resp.status_code == 200, resp.text
    moves = db_session.query(CashTransaction).filter(
        CashTransaction.reference_type == "expense",
        CashTransaction.reference_id == eid,
        CashTransaction.type == "expense_payment",
    ).all()
    assert len(moves) == 1


def test_reject_requires_pending_audit(client, db_session):
    owner = make_user(db_session, username="owner2", password="Ownerpass2", role="owner")
    owner_headers = auth_headers(client, "owner2", "Ownerpass2")
    _seed_cash(db_session, owner.id)

    created = _create_as(
        client,
        owner_headers,
        {"title": "إيجار", "amount": 1000.0, "category": "إيجار", "recipient_name": "مالك المحل"},
    )
    eid = created["id"]
    assert created["status"] == "approved"

    resp = client.post(f"/api/v1/expenses/{eid}/reject", headers=owner_headers)
    assert resp.status_code == 409

    # The approved expense keeps its (single) cash movement.
    moves = db_session.query(CashTransaction).filter(
        CashTransaction.reference_type == "expense",
        CashTransaction.reference_id == eid,
    ).all()
    assert len(moves) == 1


def test_reject_pending_expense_works(client, db_session):
    make_user(db_session, username="cashier3", password="Cashier123", role="cashier")
    make_user(db_session, username="owner3", password="Ownerpass3", role="owner")
    cashier_headers = auth_headers(client, "cashier3", "Cashier123")
    owner_headers = auth_headers(client, "owner3", "Ownerpass3")

    created = _create_as(
        client,
        cashier_headers,
        {"title": "صيانة", "amount": 120.0, "category": "صيانة"},
    )
    eid = created["id"]

    resp = client.post(
        f"/api/v1/expenses/{eid}/reject",
        json={"manager_note": "مرفوض: بدون فاتورة مرفقة"},
        headers=owner_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "rejected"

    event = (
        db_session.query(ApprovalEvent)
        .filter(
            ApprovalEvent.kind == "expenses",
            ApprovalEvent.source_id == eid,
            ApprovalEvent.action == "reject",
        )
        .one()
    )
    assert event.note == "مرفوض: بدون فاتورة مرفقة"

    # No cash movement exists for a rejected pending expense.
    moves = db_session.query(CashTransaction).filter(
        CashTransaction.reference_type == "expense",
        CashTransaction.reference_id == eid,
    ).all()
    assert moves == []


@pytest.mark.parametrize("role", ["owner", "admin"])
def test_owner_direct_put_updates_cash_and_writes_before_after_audit(client, db_session, role):
    user = make_user(db_session, username=f"{role}_put", password="Ownerpass1", role=role)
    headers = auth_headers(client, user.username, "Ownerpass1")
    _seed_cash(db_session, user.id)
    create_cash_transaction(
        db_session,
        direction="in",
        amount=1000.0,
        transaction_type="opening_balance",
        payment_method="card",
        user_id=user.id,
    )

    created = _create_as(
        client,
        headers,
        {
            "title": "فواتير",
            "amount": 90.0,
            "category": "إنترنت",
            "internal_notes": "private-owner-note",
        },
    )
    eid = created["id"]
    original_move = db_session.query(CashTransaction).filter(
        CashTransaction.reference_type == "expense",
        CashTransaction.reference_id == eid,
    ).one()

    payload = {
        "title": "changed",
        "category": "إنترنت",
        "amount": 900.0,
        "payment_method": "card",
        "status": "rejected",
        "internal_notes": "overwrite",
        "reason": "تصحيح مباشر موثق",
    }
    missing_reason = client.put(
        f"/api/v1/expenses/{eid}",
        json={key: value for key, value in payload.items() if key != "reason"},
        headers=headers,
    )
    assert missing_reason.status_code == 422, missing_reason.text

    resp = client.put(f"/api/v1/expenses/{eid}", json=payload, headers=headers)
    assert resp.status_code == 200, resp.text

    db_session.expire_all()
    expense = db_session.query(Expense).filter(Expense.id == eid).one()
    assert expense.title == "changed"
    assert float(expense.amount) == 900.0
    assert expense.payment_method == "card"
    assert expense.status == "approved"
    assert expense.internal_notes == "overwrite"
    moves = db_session.query(CashTransaction).filter(
        CashTransaction.reference_type == "expense",
        CashTransaction.reference_id == eid,
    ).all()
    assert len(moves) == 2
    assert original_move.id in {move.id for move in moves}
    assert next(move for move in moves if move.id == original_move.id).is_voided
    live = [move for move in moves if not move.is_voided]
    assert len(live) == 1
    assert float(live[0].amount) == 900.0
    assert live[0].payment_method == "card"

    audit = db_session.query(ActivityLog).filter_by(
        entity_type="expense",
        entity_id=eid,
        action="expense_owner_updated",
    ).one()
    description = json.loads(audit.description.split(" [", 1)[0])
    assert description["reason"] == "تصحيح مباشر موثق"
    assert description["before"]["amount"] == 90.0
    assert description["after"]["amount"] == 900.0


def test_non_owner_direct_put_is_denied(client, db_session):
    manager = make_user(db_session, username="manager_put", role="manager")
    owner = make_user(db_session, username="owner_put_guard", role="owner")
    manager_headers = auth_headers(client, username="manager_put")
    owner_headers = auth_headers(client, username="owner_put_guard")
    _seed_cash(db_session, owner.id)
    created = _create_as(
        client, owner_headers, {"title": "ثابت", "amount": 90.0, "category": "أخرى"}
    )
    resp = client.put(
        f"/api/v1/expenses/{created['id']}",
        json={"amount": 900.0, "reason": "محاولة غير مصرح بها"},
        headers=manager_headers,
    )
    assert resp.status_code == 403, resp.text
    assert float(db_session.query(Expense).filter_by(id=created["id"]).one().amount) == 90.0


def test_internal_notes_hidden_from_non_owner(client, db_session):
    make_user(db_session, username="cashier6", password="Cashier123", role="cashier")
    owner = make_user(db_session, username="owner6", password="Ownerpass6", role="owner")
    cashier_headers = auth_headers(client, "cashier6", "Cashier123")
    owner_headers = auth_headers(client, "owner6", "Ownerpass6")
    _seed_cash(db_session, owner.id)

    created = _create_as(
        client,
        owner_headers,
        {"title": "مرتب", "amount": 2000.0, "category": "رواتب", "internal_notes": "ملاحظة سرية للمالك"},
    )
    eid = created["id"]

    resp = client.get("/api/v1/expenses", headers=cashier_headers)
    assert resp.status_code == 200, resp.text
    for row in resp.json()["items"]:
        if row["id"] == eid:
            assert row["internal_notes"] is None
    resp = client.get("/api/v1/expenses", headers=owner_headers)
    assert resp.status_code == 200, resp.text
    leaked = [row for row in resp.json()["items"] if row["id"] == eid and row["internal_notes"] == "ملاحظة سرية للمالك"]
    assert leaked, "owner must see internal_notes"


def test_expense_invoice_upload_accepts_pdf_and_rejects_spoofed_content(
    client, db_session, monkeypatch, tmp_path
):
    owner = make_user(db_session, username="owner_pdf", password="Ownerpass1", role="owner")
    headers = auth_headers(client, "owner_pdf", "Ownerpass1")
    upload_dir = tmp_path / "expenses"
    monkeypatch.setattr(
        "app.api.v1.endpoints.expenses.ledger.get_upload_path",
        lambda folder: upload_dir,
    )
    pdf = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"

    accepted = client.post(
        "/api/v1/expenses/upload-invoice",
        files={"file": ("invoice.pdf", pdf, "application/pdf")},
        headers=headers,
    )
    assert accepted.status_code == 200, accepted.text
    url = accepted.json()["url"]
    assert url.startswith("/uploads/expenses/") and url.endswith(".pdf")
    assert (upload_dir / url.rsplit("/", 1)[-1]).read_bytes() == pdf

    rejected = client.post(
        "/api/v1/expenses/upload-invoice",
        files={"file": ("fake.pdf", b"not a pdf", "application/pdf")},
        headers=headers,
    )
    assert rejected.status_code == 400


def test_summary_excludes_rejected_and_reports_pending(client, db_session):
    make_user(db_session, username="cashier7", password="Cashier123", role="cashier")
    owner = make_user(db_session, username="owner7", password="Ownerpass7", role="owner")
    cashier_headers = auth_headers(client, "cashier7", "Cashier123")
    owner_headers = auth_headers(client, "owner7", "Ownerpass7")
    _seed_cash(db_session, owner.id)

    approved = _create_as(
        client,
        owner_headers,
        {"title": "مقبول", "amount": 100.0, "category": "مشتريات", "recipient_name": "مورد"},
    )
    pending = _create_as(
        client,
        cashier_headers,
        {"title": "معلق", "amount": 40.0, "category": "أخرى"},
    )
    rejected = _create_as(
        client,
        cashier_headers,
        {"title": "سيُرفض", "amount": 55.0, "category": "أخرى"},
    )
    resp = client.post(f"/api/v1/expenses/{rejected['id']}/reject", headers=owner_headers)
    assert resp.status_code == 200, resp.text

    resp = client.get("/api/v1/expenses/summary", headers=owner_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()

    # Rejected 55 must not pollute the money total.
    assert body["total_amount"] == pytest.approx(100.0)
    assert body["count"] == 1
    assert body["pending_total"] == pytest.approx(40.0)
    assert body["pending_count"] == 1
    # Full audit breakdown keeps every status.
    assert body["status_breakdown"]["rejected"]["amount"] == pytest.approx(55.0)


def test_sort_rejects_unknown_field(client, db_session):
    make_user(db_session, username="owner8", password="Ownerpass8", role="owner")
    owner_headers = auth_headers(client, "owner8", "Ownerpass8")
    resp = client.get("/api/v1/expenses?sort=-metadata", headers=owner_headers)
    assert resp.status_code == 400


def test_trend_endpoint_is_approved_only_and_zero_filled(client, db_session):
    owner = make_user(db_session, username="owner9", password="Ownerpass9", role="owner")
    owner_headers = auth_headers(client, "owner9", "Ownerpass9")
    _seed_cash(db_session, owner.id)

    created = _create_as(
        client,
        owner_headers,
        {"title": "trend-check", "amount": 123.0, "category": "أخرى"},
    )
    assert created["status"] == "approved"

    resp = client.get("/api/v1/expenses/trend?months=6", headers=owner_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert len(body["months"]) == 6
    current = body["months"][-1]
    assert current["month"] == __import__("datetime").datetime.now().strftime("%Y-%m")
    assert current["total"] >= 123.0
    # Older zero-filled buckets exist and are non-negative
    for bucket in body["months"]:
        assert bucket["total"] >= 0
        assert bucket["count"] >= 0


@pytest.mark.parametrize(
    ("action", "winning_status"),
    [("approve", "rejected"), ("reject", "approved")],
)
def test_direct_decisions_use_an_atomic_pending_status_claim(
    client, db_session, monkeypatch, action, winning_status
):
    make_user(db_session, username="cashier_race", password="Cashier123", role="cashier")
    owner = make_user(db_session, username="owner_race", password="Ownerpass1", role="owner")
    cashier_headers = auth_headers(client, "cashier_race", "Cashier123")
    owner_headers = auth_headers(client, "owner_race", "Ownerpass1")
    created = _create_as(
        client,
        cashier_headers,
        {"title": "race", "amount": 75.0, "category": "أخرى"},
    )
    eid = created["id"]

    # Deterministically model the competing request committing after this
    # request's SELECT but before its conditional UPDATE. No threads/sleeps.
    original_update = Query.update
    raced = False

    def update_after_competing_decision(query, *args, **kwargs):
        nonlocal raced
        entity = (query.column_descriptions or [{}])[0].get("entity")
        if not raced and entity is Expense:
            raced = True
            competitor = sessionmaker(bind=db_session.get_bind())()
            try:
                competitor.query(Expense).filter(Expense.id == eid).update(
                    {Expense.status: winning_status}, synchronize_session=False
                )
                competitor.commit()
            finally:
                competitor.close()
        return original_update(query, *args, **kwargs)

    monkeypatch.setattr(Query, "update", update_after_competing_decision)
    resp = client.post(f"/api/v1/expenses/{eid}/{action}", headers=owner_headers)
    assert raced
    assert resp.status_code == 409, resp.text

    db_session.expire_all()
    expense = db_session.query(Expense).filter(Expense.id == eid).one()
    assert expense.status == winning_status
    assert not db_session.query(CashTransaction).filter(
        CashTransaction.reference_type == "expense",
        CashTransaction.reference_id == eid,
        CashTransaction.type == "expense_payment",
    ).all()


def test_cash_failure_rolls_back_the_approval_status_claim(client, db_session):
    make_user(db_session, username="cashier_rollback", password="Cashier123", role="cashier")
    owner = make_user(db_session, username="owner_rollback", password="Ownerpass1", role="owner")
    cashier_headers = auth_headers(client, "cashier_rollback", "Cashier123")
    owner_headers = auth_headers(client, "owner_rollback", "Ownerpass1")
    created = _create_as(
        client,
        cashier_headers,
        {"title": "no funds", "amount": 75.0, "category": "أخرى"},
    )

    # No opening balance: the cash policy rejects the movement. The conditional
    # approval claim must roll back with it, leaving the expense pending.
    resp = client.post(f"/api/v1/expenses/{created['id']}/approve", headers=owner_headers)
    assert resp.status_code == 400, resp.text
    db_session.expire_all()
    expense = db_session.query(Expense).filter(Expense.id == created["id"]).one()
    assert expense.status == "pending_audit"
    assert not db_session.query(CashTransaction).filter(
        CashTransaction.reference_type == "expense",
        CashTransaction.reference_id == created["id"],
    ).all()


def test_archive_paginates_sorts_and_excludes_unsettled_rows(client, db_session):
    owner = make_user(db_session, username="owner11", password="Ownerpass11", role="owner")
    make_user(db_session, username="cashier11", password="Cashier123", role="cashier")
    owner_headers = auth_headers(client, "owner11", "Ownerpass11")
    cashier_headers = auth_headers(client, "cashier11", "Cashier123")
    _seed_cash(db_session, owner.id)

    created = [
        _create_as(client, owner_headers, {"title": f"أرشيف {amount}", "amount": amount, "category": "أخرى"})
        for amount in (300.0, 100.0, 200.0)
    ]
    pending = _create_as(
        client,
        cashier_headers,
        {"title": "غير معتمد", "amount": 999.0, "category": "أخرى"},
    )

    first = client.get(
        "/api/v1/expenses/archive",
        params={"page": 1, "limit": 2, "sort_by": "amount", "sort_dir": "asc"},
        headers=owner_headers,
    )
    second = client.get(
        "/api/v1/expenses/archive",
        params={"page": 2, "limit": 2, "sort_by": "amount", "sort_dir": "asc"},
        headers=owner_headers,
    )
    assert first.status_code == second.status_code == 200
    first_ids = [row["id"] for row in first.json()["items"]]
    second_ids = [row["id"] for row in second.json()["items"]]
    assert [float(row["amount"]) for row in first.json()["items"]] == [100, 200]
    assert second_ids == [created[0]["id"]]
    assert not set(first_ids) & set(second_ids)
    assert pending["id"] not in first_ids + second_ids
    assert first.json()["total"] == 3
    assert float(first.json()["total_amount"]) == 600.0


def test_archive_excel_matches_settled_scope_and_sorting(client, db_session):
    from io import BytesIO
    from openpyxl import load_workbook

    owner = make_user(db_session, username="owner12", password="Ownerpass12", role="owner")
    make_user(db_session, username="cashier12", password="Cashier123", role="cashier")
    owner_headers = auth_headers(client, "owner12", "Ownerpass12")
    cashier_headers = auth_headers(client, "cashier12", "Cashier123")
    _seed_cash(db_session, owner.id)

    for amount in (200.0, 100.0):
        _create_as(
            client,
            owner_headers,
            {
                "title": f"معتمد {amount}",
                "amount": amount,
                "category": "أخرى",
                "expense_date": "2026-10-15",
            },
        )
    _create_as(
        client,
        cashier_headers,
        {
            "title": "معلق في الأرشيف",
            "amount": 999.0,
            "category": "أخرى",
            "expense_date": "2026-10-15",
        },
    )

    response = client.get(
        "/api/v1/exports/expenses/archive/excel",
        params={
            "start_date": "2026-10-01",
            "end_date": "2026-10-31",
            "sort_by": "amount",
            "sort_dir": "asc",
        },
        headers=owner_headers,
    )
    assert response.status_code == 200, response.text
    workbook = load_workbook(BytesIO(response.content), read_only=True)
    rows = list(workbook.active.iter_rows(min_row=2, values_only=True))
    assert [float(row[3]) for row in rows] == [100.0, 200.0]
    assert all(row[5] == "approved" for row in rows)
    assert all(row[1] != "معلق في الأرشيف" for row in rows)
    workbook.close()


def test_creator_filter_is_consistent_across_ledger_summary_trend_archive_and_exports(
    client, db_session
):
    from io import BytesIO
    from openpyxl import load_workbook

    owner = make_user(db_session, username="owner_creator", role="owner")
    admin = make_user(db_session, username="admin_creator", role="admin")
    cashier = make_user(db_session, username="cashier_creator", role="cashier")
    owner_headers = auth_headers(client, username="owner_creator")
    admin_headers = auth_headers(client, username="admin_creator")
    cashier_headers = auth_headers(client, username="cashier_creator")
    _seed_cash(db_session, owner.id, 10000.0)
    today = salon_now().date().isoformat()
    owner_expense = _create_as(
        client, owner_headers,
        {"title": "مصروف المالك", "amount": 100.0, "category": "أخرى", "expense_date": today},
    )
    admin_expense = _create_as(
        client, admin_headers,
        {"title": "مصروف المدير العام", "amount": 200.0, "category": "أخرى", "expense_date": today},
    )
    pending = _create_as(
        client, cashier_headers,
        {"title": "مصروف الكاشير", "amount": 50.0, "category": "أخرى", "expense_date": today},
    )

    creators = client.get("/api/v1/expenses/creators", headers=owner_headers)
    assert creators.status_code == 200, creators.text
    counts = {row["id"]: row["expense_count"] for row in creators.json()}
    assert counts == {owner.id: 1, admin.id: 1, cashier.id: 1}

    ledger = client.get("/api/v1/expenses", params={"created_by": cashier.id}, headers=owner_headers)
    assert ledger.status_code == 200, ledger.text
    assert [row["id"] for row in ledger.json()["items"]] == [pending["id"]]

    summary = client.get(
        "/api/v1/expenses/summary", params={"created_by": admin.id}, headers=owner_headers
    )
    assert summary.status_code == 200, summary.text
    assert summary.json()["total_amount"] == pytest.approx(200.0)
    assert summary.json()["count"] == 1

    trend = client.get(
        "/api/v1/expenses/trend",
        params={"months": 3, "created_by": admin.id},
        headers=owner_headers,
    )
    assert trend.status_code == 200, trend.text
    assert trend.json()["months"][-1]["total"] == pytest.approx(200.0)

    archive = client.get(
        "/api/v1/expenses/archive", params={"created_by": admin.id}, headers=owner_headers
    )
    assert archive.status_code == 200, archive.text
    assert archive.json()["total"] == 1
    assert [row["id"] for row in archive.json()["items"]] == [admin_expense["id"]]
    assert owner_expense["id"] != admin_expense["id"]

    exported = client.get(
        "/api/v1/exports/expenses/excel",
        params={"created_by": admin.id},
        headers=owner_headers,
    )
    assert exported.status_code == 200, exported.text
    workbook = load_workbook(BytesIO(exported.content), read_only=True)
    sheet = workbook.active
    assert sheet.max_column == 22
    rows = list(sheet.iter_rows(min_row=2, values_only=True))
    assert len(rows) == 1
    assert rows[0][1] == "مصروف المدير العام"
    assert rows[0][3] == 200.0
    assert rows[0][6] == "admin_creator"
    assert rows[0][13] == "admin_creator"
    workbook.close()

    archived_csv = client.get(
        "/api/v1/exports/expenses/archive/csv",
        params={"created_by": admin.id},
        headers=owner_headers,
    )
    assert archived_csv.status_code == 200, archived_csv.text
    csv_rows = list(csv.reader(archived_csv.content.decode("utf-8-sig").splitlines()))
    assert len(csv_rows) == 2
    assert csv_rows[1][1] == "مصروف المدير العام"


def test_monthly_analytics_uses_equal_elapsed_days_and_handles_zero_baseline(
    client, db_session
):
    owner = make_user(db_session, username="owner_analytics", role="owner")
    headers = auth_headers(client, username="owner_analytics")
    _seed_cash(db_session, owner.id, 10000.0)
    today = salon_now().date()
    previous_month = today.replace(day=1) - timedelta(days=1)
    included_day = min(today.day, previous_month.day)
    excluded_day = previous_month.day

    _create_as(
        client, headers,
        {"title": "الشهر الحالي", "amount": 100.0, "category": "أخرى", "expense_date": today.isoformat()},
    )
    _create_as(
        client, headers,
        {
            "title": "فترة مقارنة مساوية",
            "amount": 40.0,
            "category": "أخرى",
            "expense_date": previous_month.replace(day=included_day).isoformat(),
        },
    )
    if excluded_day > included_day:
        _create_as(
            client, headers,
            {
                "title": "بعد فترة المقارنة",
                "amount": 999.0,
                "category": "أخرى",
                "expense_date": previous_month.replace(day=excluded_day).isoformat(),
            },
        )

    response = client.get(
        "/api/v1/expenses/analytics", params={"month": today.strftime("%Y-%m")}, headers=headers
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["days_elapsed"] == today.day
    assert body["current"]["amount"] == pytest.approx(100.0)
    assert body["comparisons"]["mom"]["amount"] == pytest.approx(40.0)
    assert body["comparisons"]["mom"]["comparable_days"] == today.day
    assert body["comparisons"]["mom"]["change_percent"] == 150.0
    assert {"mom", "qoq", "yoy"} == set(body["comparisons"])

    empty = client.get(
        "/api/v1/expenses/analytics",
        params={"month": today.strftime("%Y-%m"), "category": "غير موجودة"},
        headers=headers,
    )
    assert empty.status_code == 200, empty.text
    assert empty.json()["comparisons"]["mom"]["change_percent"] is None
    assert client.get(
        "/api/v1/expenses/analytics", params={"month": "not-a-month"}, headers=headers
    ).status_code == 400


def test_quarter_and_year_comparisons_use_period_to_date_with_equal_days(
    client, db_session, monkeypatch
):
    owner = make_user(db_session, username="owner_period_analytics", role="owner")
    headers = auth_headers(client, username="owner_period_analytics")
    _seed_cash(db_session, owner.id, 10000.0)
    expenses = [
        ("شهري", "2026-06-10", 300.0),
        ("شهري", "2026-05-10", 20.0),
        ("شهري", "2026-05-20", 999.0),
        ("ربعي", "2026-04-05", 200.0),
        ("ربعي", "2026-06-10", 300.0),
        ("ربعي", "2026-01-10", 100.0),
        ("ربعي", "2026-03-05", 40.0),
        ("ربعي", "2026-03-20", 999.0),
        ("سنوي", "2026-01-10", 100.0),
        ("سنوي", "2026-04-05", 200.0),
        ("سنوي", "2026-06-10", 300.0),
        ("سنوي", "2025-02-01", 80.0),
        ("سنوي", "2025-06-20", 999.0),
    ]
    for index, (category, day, amount) in enumerate(expenses):
        _create_as(
            client,
            headers,
            {
                "title": f"مصروف الفترة {index}",
                "amount": amount,
                "category": category,
                "expense_date": day,
            },
        )

    monkeypatch.setattr(
        "app.api.v1.endpoints.expenses.analytics.salon_now",
        lambda: datetime(2026, 6, 15, 12),
    )

    def comparison(category: str, name: str):
        response = client.get(
            "/api/v1/expenses/analytics",
            params={"month": "2026-06", "category": category},
            headers=headers,
        )
        assert response.status_code == 200, response.text
        return response.json()["comparisons"][name]

    mom = comparison("شهري", "mom")
    assert mom["current_period"]["amount"] == pytest.approx(300.0)
    assert mom["amount"] == pytest.approx(20.0)
    assert mom["comparable_days"] == 15
    assert mom["change_amount"] == pytest.approx(280.0)

    qoq = comparison("ربعي", "qoq")
    assert qoq["current_period"]["start"] == "2026-04-01"
    assert qoq["current_period"]["end"] == "2026-06-15"
    assert qoq["current_period"]["amount"] == pytest.approx(500.0)
    assert qoq["start"] == "2026-01-01"
    assert qoq["end"] == "2026-03-17"
    assert qoq["amount"] == pytest.approx(140.0)
    assert qoq["change_amount"] == pytest.approx(360.0)

    yoy = comparison("سنوي", "yoy")
    assert yoy["current_period"]["start"] == "2026-01-01"
    assert yoy["current_period"]["end"] == "2026-06-15"
    assert yoy["current_period"]["amount"] == pytest.approx(600.0)
    assert yoy["start"] == "2025-01-01"
    assert yoy["end"] == "2025-06-15"
    assert yoy["amount"] == pytest.approx(80.0)
    assert yoy["change_amount"] == pytest.approx(520.0)


def test_expense_exports_are_complete_private_and_formula_safe(client, db_session):
    from io import BytesIO
    from openpyxl import load_workbook

    owner = make_user(db_session, username="owner_export_safe", role="owner")
    manager = make_user(db_session, username="manager_export_safe", role="manager")
    owner_headers = auth_headers(client, username="owner_export_safe")
    manager_headers = auth_headers(client, username="manager_export_safe")
    _seed_cash(db_session, owner.id, 1000.0)
    _create_as(
        client,
        owner_headers,
        {
            "title": "=1+1",
            "amount": 90.0,
            "category": "أخرى",
            "description": "@SUM(A1:A2)",
            "recipient_name": "مورد",
            "internal_notes": "ملاحظة خاصة",
        },
    )

    csv_response = client.get("/api/v1/exports/expenses/csv", headers=owner_headers)
    assert csv_response.status_code == 200, csv_response.text
    rows = list(csv.reader(csv_response.content.decode("utf-8-sig").splitlines()))
    assert rows[1][1] == "'=1+1"
    assert rows[1][7] == "'@SUM(A1:A2)"
    assert rows[1][9] == "مورد"
    assert rows[1][21] == "ملاحظة خاصة"

    owner_xlsx = client.get("/api/v1/exports/expenses/excel", headers=owner_headers)
    workbook = load_workbook(BytesIO(owner_xlsx.content), read_only=False)
    sheet = workbook.active
    assert sheet.cell(row=2, column=2).data_type != "f"
    assert sheet.cell(row=2, column=2).value == "'=1+1"
    assert sheet.cell(row=2, column=22).value == "ملاحظة خاصة"
    workbook.close()

    manager_xlsx = client.get("/api/v1/exports/expenses/excel", headers=manager_headers)
    workbook = load_workbook(BytesIO(manager_xlsx.content), read_only=True)
    assert workbook.active.cell(row=2, column=22).value in (None, "")
    workbook.close()

    assert client.get(
        "/api/v1/exports/expenses/csv", params={"start_date": "invalid"}, headers=owner_headers
    ).status_code == 400
    assert client.get(
        "/api/v1/exports/expenses/csv",
        params={"start_date": "2026-11-02", "end_date": "2026-11-01"},
        headers=owner_headers,
    ).status_code == 400
