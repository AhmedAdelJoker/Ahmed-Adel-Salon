"""Monthly cashbox statement — totals, approval lifecycle and variance.

The approved month is an accounting reference, not a lock on the live ledger:
it must reproduce the month's opening balance, movement and remaining balance,
refuse approval before the month ends, stay immutable afterwards, and surface
any post-approval change as a variance instead of silently rewriting history.
"""

from calendar import monthrange
from datetime import datetime, timedelta

import pytest

from app.core.clock import salon_now
from app.models.activity_log import ActivityLog as AuditLog
from app.models.cash_transaction import CashTransaction
from tests.helpers import auth_headers, make_user

_counter = 0


def _prev_month() -> tuple[int, int]:
    first = salon_now().date().replace(day=1)
    last = first - timedelta(days=1)
    return last.year, last.month


def _seed(
    db_session,
    *,
    direction: str,
    amount: float,
    when: datetime,
    payment_method: str = "cash",
    tx_type: str | None = None,
):
    global _counter
    _counter += 1
    row = CashTransaction(
        transaction_no=f"CASH-MONTH-{_counter:06d}",
        direction=direction,
        type=tx_type or ("invoice_payment" if direction == "in" else "expense_payment"),
        amount=amount,
        payment_method=payment_method,
        is_voided=0,
        transaction_date=when,
        created_at=when,
    )
    db_session.add(row)
    db_session.commit()
    db_session.refresh(row)
    return row


def _headers(client, db_session, username: str, role: str):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _report(client, headers, year: int, month: int):
    return client.get(f"/api/v1/cashbox/months/{year}/{month}", headers=headers)


def test_month_report_counts_opening_flow_and_breakdowns(client, db_session):
    year, month = _prev_month()
    first = datetime(year, month, 1, 10, 0)
    _seed(
        db_session,
        direction="in",
        amount=100,
        when=datetime(year, month, 1, 9, 0) - timedelta(days=1),
    )
    cash_row = _seed(
        db_session,
        direction="in",
        amount=500,
        when=first.replace(day=2),
        tx_type="manual_deposit",
    )
    # Legacy rows can carry a NULL method; they are cash, not a third bucket.
    cash_row.payment_method = None
    db_session.commit()
    _seed(
        db_session,
        direction="in",
        amount=200,
        when=first.replace(day=10),
        payment_method="card",
        tx_type="invoice_payment",
    )
    _seed(
        db_session,
        direction="out",
        amount=300,
        when=first.replace(day=15),
        tx_type="expense_payment",
    )
    headers = _headers(client, db_session, "manager1", "manager")

    resp = _report(client, headers, year, month)
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["opening_balance"] == 100
    assert body["total_in"] == 700
    assert body["total_out"] == 300
    assert body["net"] == 400
    assert body["closing_balance"] == 500
    assert body["cash_in"] == 500
    assert body["cash_out"] == 300
    assert body["non_cash_in"] == 200
    assert body["non_cash_out"] == 0
    assert body["transaction_count"] == 3
    assert body["approved"] is False
    assert body["can_approve"] is True
    assert body["closure"] is None
    assert len(body["days"]) == monthrange(year, month)[1]
    assert {row["type"]: row["value"] for row in body["breakdown_in"]} == {
        "manual_deposit": 500,
        "invoice_payment": 200,
    }
    assert body["by_method_in"][0]["method"] == "cash"
    assert body["by_method_in"][0]["value"] == 500


def test_current_and_future_months_cannot_be_approved(client, db_session):
    today = salon_now().date()
    _seed(db_session, direction="in", amount=50, when=datetime(today.year, today.month, 1, 12, 0))
    headers = _headers(client, db_session, "owner1", "owner")

    current = _report(client, headers, today.year, today.month).json()
    assert current["is_current_month"] is True
    assert current["can_approve"] is False

    blocked = client.post(
        f"/api/v1/cashbox/months/{today.year}/{today.month}/approve",
        json={},
        headers=headers,
    )
    assert blocked.status_code == 400, blocked.text

    future = today.replace(day=1) + timedelta(days=40)
    future_resp = client.post(
        f"/api/v1/cashbox/months/{future.year}/{future.month}/approve",
        json={},
        headers=headers,
    )
    assert future_resp.status_code == 400, future_resp.text


def test_approval_freezes_snapshot_and_is_idempotent_conflict(client, db_session):
    year, month = _prev_month()
    _seed(db_session, direction="in", amount=900, when=datetime(year, month, 5, 12, 0))
    _seed(db_session, direction="out", amount=150, when=datetime(year, month, 6, 12, 0))
    headers = _headers(client, db_session, "manager2", "manager")

    approved = client.post(
        f"/api/v1/cashbox/months/{year}/{month}/approve",
        json={"notes": "إقفال شهر الاختبار"},
        headers=headers,
    )
    assert approved.status_code == 200, approved.text
    body = approved.json()
    assert body["approved"] is True
    assert body["can_approve"] is False
    assert body["closure"]["closing_balance"] == 750
    assert body["closure"]["notes"] == "إقفال شهر الاختبار"
    assert body["closure"]["approved_by_name"]

    duplicate = client.post(
        f"/api/v1/cashbox/months/{year}/{month}/approve",
        json={},
        headers=headers,
    )
    assert duplicate.status_code == 409, duplicate.text

    stored = _report(client, headers, year, month).json()
    assert stored["approved"] is True
    assert stored["closure"]["total_in"] == 900
    assert stored["has_variance"] is False

    audit = (
        db_session.query(AuditLog)
        .filter(AuditLog.action == "CASHBOX_MONTH_APPROVED")
        .all()
    )
    assert len(audit) == 1


def test_accountant_and_cashier_cannot_approve(client, db_session):
    year, month = _prev_month()
    _seed(db_session, direction="in", amount=40, when=datetime(year, month, 3, 12, 0))

    cashier = _headers(client, db_session, "cashier9", "cashier")
    accountant = _headers(client, db_session, "accountant9", "accountant")

    for headers in (cashier, accountant):
        resp = client.post(
            f"/api/v1/cashbox/months/{year}/{month}/approve",
            json={},
            headers=headers,
        )
        assert resp.status_code == 403, resp.text

    # Both roles still read the statement.
    assert _report(client, cashier, year, month).status_code == 200
    assert _report(client, accountant, year, month).status_code == 200


def test_months_list_is_continuous_and_marks_approval(client, db_session):
    year, month = _prev_month()
    _seed(db_session, direction="in", amount=120, when=datetime(year, month, 7, 12, 0))
    manager = _headers(client, db_session, "manager3", "manager")

    approved = client.post(
        f"/api/v1/cashbox/months/{year}/{month}/approve", json={}, headers=manager
    )
    assert approved.status_code == 200, approved.text

    resp = client.get("/api/v1/cashbox/months?months=12", headers=manager)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["count"] == 12
    assert body["last"]["year"] == salon_now().date().year
    assert body["last"]["month"] == salon_now().date().month

    row = next(m for m in body["months"] if m["year"] == year and m["month"] == month)
    assert row["total_in"] == 120
    assert row["approved"] is True
    assert row["approved_at"]


def test_months_archive_starts_at_first_live_data_without_window_cap(client, db_session):
    ignored = _seed(
        db_session,
        direction="in",
        amount=999,
        when=datetime(2020, 1, 10, 12, 0),
    )
    ignored.is_voided = 1
    _seed(
        db_session,
        direction="in",
        amount=120,
        when=datetime(2024, 1, 15, 12, 0),
    )
    manager = _headers(client, db_session, "manager-archive", "manager")

    resp = client.get("/api/v1/cashbox/months", headers=manager)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["first"] == {"year": 2024, "month": 1}
    assert body["first_data_date"] == "2024-01-15"
    assert body["current_year"] == salon_now().date().year
    assert 2024 in body["available_years"]
    assert body["months"][0]["transaction_count"] == 1
    assert body["months"][0]["total_in"] == 120

    uncapped = client.get("/api/v1/cashbox/months?months=150", headers=manager)
    assert uncapped.status_code == 200, uncapped.text
    assert uncapped.json()["count"] == 150


def test_post_approval_change_surfaces_as_variance(client, db_session):
    year, month = _prev_month()
    _seed(db_session, direction="in", amount=200, when=datetime(year, month, 8, 12, 0))
    owner = _headers(client, db_session, "owner2", "owner")

    approved = client.post(
        f"/api/v1/cashbox/months/{year}/{month}/approve", json={}, headers=owner
    )
    assert approved.status_code == 200, approved.text

    # A later void/adjustment dated inside the approved month does not rewrite
    # the frozen statement: it becomes a visible variance.
    _seed(db_session, direction="out", amount=50, when=datetime(year, month, 9, 12, 0))

    body = _report(client, owner, year, month).json()
    assert body["approved"] is True
    assert body["closure"]["total_out"] == 0
    assert body["total_out"] == 50
    assert body["has_variance"] is True
    assert body["variance"]["total_out"] == 50
    assert body["variance"]["closing_balance"] == -50


@pytest.mark.parametrize("month", [0, 13])
def test_invalid_month_is_rejected(client, db_session, month):
    headers = _headers(client, db_session, f"owner-{month}", "owner")
    resp = _report(client, headers, 2026, month)
    assert resp.status_code == 400
