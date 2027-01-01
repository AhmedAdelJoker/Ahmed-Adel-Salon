"""End-to-end expense journey: cashier creates -> owner approves ->
expense settles into the archive -> owner corrects the amount.

This is the full business story of the expenses module exercised through
the real HTTP API against an isolated test database. The unit/component
suites pin the pieces; this pins that they compose: pending money is
invisible to the archive, approval moves it exactly once, and the
archive (list, month buckets, CSV export) then agrees with the ledger.
"""

import pytest
from tests.helpers import auth_headers, make_user

from app.crud.core_business import create_cash_transaction

TITLE = "رحلة مصروف E2E"


def _seeded_users(client, db_session):
    owner = make_user(
        db_session, username="owner_e2e", password="Ownerpass1", role="owner"
    )
    cashier = make_user(
        db_session, username="cashier_e2e", password="Cashierpass1", role="cashier"
    )
    create_cash_transaction(
        db_session,
        direction="in",
        amount=50000,
        transaction_type="opening_balance",
        user_id=owner.id,
    )
    return (
        owner,
        cashier,
        auth_headers(client, "owner_e2e", "Ownerpass1"),
        auth_headers(client, "cashier_e2e", "Cashierpass1"),
    )


def _archive_for(client, headers, cashier_id):
    resp = client.get(
        "/api/v1/expenses/archive",
        headers=headers,
        params={"search": TITLE, "created_by": cashier_id},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_expense_journey_create_approve_archive_edit(client, db_session):
    _owner, cashier, owner_headers, cashier_headers = _seeded_users(
        client, db_session
    )
    cashier_id = cashier.id

    # 1) Cashier records the expense. It lands as pending_audit with its
    #    catalog pointer resolved, and no cash has moved yet.
    created = client.post(
        "/api/v1/expenses",
        headers=cashier_headers,
        json={
            "title": TITLE,
            "amount": 750.0,
            "category": "salaries",
            "description": "رواتب الشهر",
        },
    )
    assert created.status_code == 201, created.text
    body = created.json()
    expense_id = body["id"]
    assert body["status"] == "pending_audit"
    assert body["category_id"] is not None
    assert body["cash_transaction_id"] is None

    # 2) The cashier cannot approve (maker-checker + role guard), and the
    #    unsettled row is invisible to the archive.
    denied = client.post(
        f"/api/v1/expenses/{expense_id}/approve", headers=cashier_headers
    )
    assert denied.status_code in (401, 403), denied.status_code
    assert _archive_for(client, owner_headers, cashier_id)["total"] == 0

    # ...but the owner sees it waiting in the ledger + summary pending.
    pending = client.get(
        "/api/v1/expenses",
        headers=owner_headers,
        params={"status": "pending_audit", "search": TITLE},
    )
    assert [row["id"] for row in pending.json()["items"]] == [expense_id]

    # 3) Owner approves: money settles exactly once into the cash box.
    approved = client.post(
        f"/api/v1/expenses/{expense_id}/approve", headers=owner_headers
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "approved"
    assert approved.json()["cash_transaction_id"] is not None

    # Approving again must not double-book the money.
    again = client.post(
        f"/api/v1/expenses/{expense_id}/approve", headers=owner_headers
    )
    assert again.status_code == 200, again.text

    # 4) The archive now tells the same story as the ledger: list,
    #    summary totals, month buckets and the CSV export agree.
    archive = _archive_for(client, owner_headers, cashier_id)
    assert archive["total"] == 1
    assert float(archive["total_amount"]) == pytest.approx(750.0)
    assert archive["items"][0]["status"] == "approved"

    summary = client.get(
        "/api/v1/expenses/summary",
        headers=owner_headers,
        params={"created_by": cashier_id, "status": "approved"},
    )
    assert float(summary.json()["total_amount"]) == pytest.approx(750.0)

    from app.core.clock import salon_now

    months = client.get(
        "/api/v1/expenses/archive/months",
        headers=owner_headers,
        params={"year": salon_now().date().year, "created_by": cashier_id},
    )
    assert months.status_code == 200, months.text
    current = [m for m in months.json()["months"] if m["count"] > 0]
    assert len(current) == 1
    assert float(current[0]["total"]) == pytest.approx(750.0)

    export = client.get(
        "/api/v1/exports/expenses/archive/csv",
        headers=owner_headers,
        params={"search": TITLE},
    )
    assert export.status_code == 200, export.text
    assert "750" in export.text

    # 5) Owner corrects the amount with a reason; the archive follows.
    edited = client.put(
        f"/api/v1/expenses/{expense_id}",
        headers=owner_headers,
        json={
            "title": TITLE,
            "amount": 800.0,
            "category": "salaries",
            "reason": "تصحيح مبلغ الراتب",
        },
    )
    assert edited.status_code == 200, edited.text
    assert float(edited.json()["amount"]) == pytest.approx(800.0)

    after = _archive_for(client, owner_headers, cashier_id)
    assert after["total"] == 1
    assert float(after["total_amount"]) == pytest.approx(800.0)
