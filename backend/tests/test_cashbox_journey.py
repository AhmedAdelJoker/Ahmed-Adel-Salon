"""Cashbox end-to-end journey (Phase 3, item 2): one continuous story
across endpoints on an isolated test database — create → ledger →
void → past-month statement → approve → variance. This is the flow a
browser E2E would drive, asserted at the API contract it depends on.
"""

from datetime import datetime, timedelta

from app.core.clock import salon_now, utc_to_salon_naive
from app.models.cash_transaction import CashTransaction
from tests.test_cashbox_insights import _seed_tx
from tests.helpers import auth_headers, make_user


def test_full_cashbox_journey(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    make_user(db_session, username="manager1", role="manager")
    owner = auth_headers(client, username="owner1")
    manager = auth_headers(client, username="manager1")

    # 1) Book a manual deposit through the public API.
    created = client.post(
        "/api/v1/cashbox/transactions",
        json={
            "direction": "in",
            "amount": 750,
            "payment_method": "cash",
            "notes": "دفعة عميل",
            "recipient_name": "عميل تجريبي",
            "reference_no": "REF-J1",
        },
        headers=owner,
    )
    assert created.status_code == 200, created.text
    tx_id = created.json()["id"]
    assert created.json()["notes"] == "دفعة عميل"

    # 2) It appears in the ledger envelope with first-class fields.
    listed = client.get(
        "/api/v1/cashbox/transactions",
        params={"q": "REF-J1", "is_voided": False},
        headers=owner,
    )
    assert listed.status_code == 200, listed.text
    body = listed.json()
    assert body["total"] == 1
    assert body["items"][0]["recipient_name"] == "عميل تجريبي"

    # 3) The month list reflects it.
    today = salon_now().date()
    current = client.get("/api/v1/cashbox/months", headers=owner).json()
    current_row = [
        m for m in current["months"] if m["year"] == today.year and m["month"] == today.month
    ][0]
    assert current_row["transaction_count"] >= 1
    assert current_row["total_in"] >= 750

    # 4) Manager voids it with a mandatory reason; voided views swap.
    voided = client.post(
        f"/api/v1/cashbox/transactions/{tx_id}/void",
        json={"reason": "إدخال مكرر بالخطأ"},
        headers=manager,
    )
    assert voided.status_code == 200, voided.text
    assert voided.json()["void_reason"] == "إدخال مكرر بالخطأ"
    live = client.get(
        "/api/v1/cashbox/transactions",
        params={"q": "REF-J1", "is_voided": False},
        headers=owner,
    ).json()
    assert live["total"] == 0
    dead = client.get(
        "/api/v1/cashbox/transactions",
        params={"q": "REF-J1", "is_voided": True},
        headers=owner,
    ).json()
    assert dead["total"] == 1

    # 5) A finished month: seed its movements, read, approve, re-approve.
    prev_month_last_day = today.replace(day=1) - timedelta(days=1)
    prev_year, prev_month = prev_month_last_day.year, prev_month_last_day.month
    for direction, amount in (("in", 1000), ("in", 500), ("out", 200)):
        tx = _seed_tx(db_session, direction, amount)
        # Backdate to the previous month (stored clock is naive UTC;
        # salon_now is local — shift by the same salon offset the app uses).
        local_noon = datetime.combine(prev_month_last_day, datetime.min.time().replace(hour=12))
        naive_utc = (local_noon - (salon_now() - utc_to_salon_naive(salon_now()))).replace(tzinfo=None)
        tx.transaction_date = naive_utc
        db_session.commit()

    report = client.get(f"/api/v1/cashbox/months/{prev_year}/{prev_month}", headers=owner)
    assert report.status_code == 200, report.text
    report_body = report.json()
    assert report_body["total_in"] == 1500
    assert report_body["total_out"] == 200
    assert report_body["transaction_count"] == 3
    assert report_body["approved"] is False
    assert report_body["can_approve"] is True

    approved = client.post(
        f"/api/v1/cashbox/months/{prev_year}/{prev_month}/approve",
        json={"notes": "مراجعة شهرية"},
        headers=owner,
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["approved"] is True
    assert approved.json()["closure"]["notes"] == "مراجعة شهرية"

    conflict = client.post(
        f"/api/v1/cashbox/months/{prev_year}/{prev_month}/approve",
        json={"notes": "again"},
        headers=owner,
    )
    assert conflict.status_code == 409

    # 6) A late movement under the frozen month surfaces as variance...
    late = _seed_tx(db_session, "in", 100)
    late.transaction_date = naive_utc
    db_session.commit()
    after = client.get(f"/api/v1/cashbox/months/{prev_year}/{prev_month}", headers=owner).json()
    assert after["has_variance"] is True
    assert after["variance"]["total_in"] == 100

    # ...and the direct inserts bypassing the vault are caught by the
    # reconciliation guard (they never touched cashbox_accounts).
    recon = client.get("/api/v1/cashbox/reconciliation", headers=owner).json()
    assert recon["all_ok"] is False
