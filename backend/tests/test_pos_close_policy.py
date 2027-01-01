"""POS close-shift discrepancy policy + archived shift stats.

Covers two behaviours added on top of the audited close flow:

1. `financial_rules.maxCashDiscrepancyWithoutNote` (an owner-facing control that
   previously existed in the UI with no backend enforcement) now actually gates
   `POST /pos-shifts/{id}/close`: beyond the configured variance the close must
   carry an explanatory note, and a cashier additionally needs a manager's
   co-signature (username/password). 0 keeps the pre-gate behaviour.
2. `GET /pos-shifts/{shift_id}/stats` reprints a closed shift's money figures
   from its stored window, and a cashier may not read another user's shift.
"""
import pytest
from decimal import Decimal

import app.services.runtime_settings_service as runtime_settings_service
from app.services.financial_policy import get_financial_policy, save_financial_policy
from app.core.clock import utc_now_naive
from app.models.cash_settlement_audit import CashSettlementAudit
from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.pos_shift import PosShift
from tests.helpers import auth_headers, make_user, manager_approval_token


@pytest.fixture(autouse=True)
def _isolated_runtime_settings(tmp_path, monkeypatch):
    """Point runtime settings at a tmp file so financial-rules writes never
    leak into the repository's runtime_data or between tests."""
    monkeypatch.setattr(
        runtime_settings_service,
        "_RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
        raising=False,
    )


def _set_discrepancy_limit(db, value):
    policy = get_financial_policy(db)
    policy["maxCashDiscrepancyWithoutNote"] = value
    save_financial_policy(db, policy)
    db.commit()


def _seed_cashier(db_session, username="cashier_policy", phone="01120000001"):
    user = make_user(db_session, username=username, role="cashier")
    customer = Customer(first_name="عميل", last_name="سياسة", phone=phone)
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)
    return user, customer


def _open_shift(db_session, user, opening_cash="100"):
    shift = PosShift(
        user_id=user.id,
        status="open",
        opened_at=utc_now_naive(),
        opening_cash=Decimal(str(opening_cash)),
    )
    db_session.add(shift)
    db_session.commit()
    db_session.refresh(shift)
    return shift


def _seed_invoice(db_session, user, customer, amount, method="CASH", tag=""):
    row = Invoice(
        invoice_no=f"INV-POL-{tag}-{amount}-{method}",
        customer_id=customer.customer_id,
        created_by_user_id=user.id,
        payment_method=method,
        subtotal_amount=Decimal(str(amount)),
        total_amount=Decimal(str(amount)),
        discount_amount=Decimal("0"),
        created_at=utc_now_naive(),
    )
    db_session.add(row)
    db_session.commit()
    db_session.refresh(row)
    return row


def _close(client, shift_id, **fields):
    return client.post(
        f"/api/v1/pos-shifts/{shift_id}/close",
        json=fields,
        headers=auth_headers(client, username="cashier_policy"),
    )


def test_close_within_limit_needs_no_note(client, db_session):
    user, customer = _seed_cashier(db_session)
    shift = _open_shift(db_session, user)
    _seed_invoice(db_session, user, customer, 100, tag="within")
    _set_discrepancy_limit(db_session, 50)

    # expected = 100 + 100 = 200; counted 215 → +15 variance, inside the limit
    resp = _close(client, shift.id, countedCash=215)

    assert resp.status_code == 200, resp.text
    assert resp.json()["shift"]["status"] == "closed"
    assert float(resp.json()["shift"]["actual_closing_cash"]) == 215


def test_manual_close_records_one_settlement_audit_and_correction(client, db_session):
    user, customer = _seed_cashier(db_session)
    manager = make_user(
        db_session, username="close_audit_manager", password="Manager123", role="manager"
    )
    shift = _open_shift(db_session, user)
    _seed_invoice(db_session, user, customer, 100, tag="close-audit")
    _set_discrepancy_limit(db_session, 50)

    response = _close(
        client,
        shift.id,
        countedCash=215,
        closingNote="cash overage counted at close",
    )

    assert response.status_code == 200, response.text
    db_session.refresh(shift)
    audit = (
        db_session.query(CashSettlementAudit)
        .filter_by(shift_id=shift.id, action="settled")
        .one()
    )
    correction = (
        db_session.query(CashTransaction)
        .filter_by(reference_type="pos_shift", reference_id=shift.id)
        .one()
    )
    assert audit.created_by_user_id == user.id
    assert audit.expected_closing_cash == Decimal("200")
    assert audit.actual_closing_cash == Decimal("215")
    assert audit.variance == Decimal("-15")
    assert audit.note == "cash overage counted at close"
    assert audit.correction_transaction_id == correction.id
    assert correction.type == "settlement_correction"
    assert correction.direction == "in"
    assert correction.amount == Decimal("15")

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        headers=auth_headers(client, username=manager.username, password="Manager123"),
    ).json()
    row = report["shifts"][0]
    assert row["settlement_audit"]["created_by_user_id"] == user.id
    assert row["approval_status"] == "pending"
    assert report["summary"]["legacy_settlement_count"] == 0

    duplicate = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 215},
        headers=auth_headers(client, username=manager.username, password="Manager123"),
    )
    assert duplicate.status_code == 409, duplicate.text
    assert db_session.query(CashSettlementAudit).filter_by(
        shift_id=shift.id, action="settled"
    ).count() == 1
    assert db_session.query(CashTransaction).filter_by(
        reference_type="pos_shift", reference_id=shift.id
    ).count() == 1

    approval_without_note = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
        json={},
        headers=auth_headers(client, username=manager.username, password="Manager123"),
    )
    assert approval_without_note.status_code == 400, approval_without_note.text


@pytest.mark.parametrize("counted_cash", ["215.001", "10000000000"])
def test_close_rejects_excess_precision_and_range(client, db_session, counted_cash):
    user, _ = _seed_cashier(
        db_session,
        username=f"close_decimal_{counted_cash}",
        phone=f"0112{abs(hash(counted_cash)) % 100000000:08d}",
    )
    shift = _open_shift(db_session, user)
    response = client.post(
        f"/api/v1/pos-shifts/{shift.id}/close",
        json={"countedCash": counted_cash},
        headers=auth_headers(client, username=user.username),
    )
    assert response.status_code == 422, response.text
    db_session.refresh(shift)
    assert shift.status == "open"


def test_close_beyond_limit_requires_note(client, db_session):
    user, customer = _seed_cashier(db_session, phone="01120000002")
    shift = _open_shift(db_session, user)
    _seed_invoice(db_session, user, customer, 100, tag="note")
    _set_discrepancy_limit(db_session, 10)

    # expected = 200; counted 310 → +110 variance, no note
    resp = _close(client, shift.id, countedCash=310)

    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"]["code"] == "SHIFT_DISCREPANCY_NOTE_REQUIRED"


def test_close_beyond_limit_cashier_requires_manager_credentials(
    client, db_session
):
    user, customer = _seed_cashier(db_session)
    make_user(
        db_session, username="manager_policy", password="Manager123", role="manager"
    )
    shift = _open_shift(db_session, user)
    _seed_invoice(db_session, user, customer, 100, tag="gate")
    _set_discrepancy_limit(db_session, 10)

    cashier_headers = auth_headers(client, username="cashier_policy")

    # A close over the limit with no manager token is refused and the
    # shift stays open.
    denied = client.post(
        f"/api/v1/pos-shifts/{shift.id}/close",
        json={
            "countedCash": 310,
            "closing_note": "عقل كاشير",
            "approval_token": "not-a-real-token",
        },
        headers=cashier_headers,
    )
    assert denied.status_code == 403, denied.text
    assert denied.json()["detail"]["code"] == "MANAGER_APPROVAL_REQUIRED"
    db_session.refresh(shift)
    assert shift.status == "open"

    # A purpose-bound token unlocks the close.
    approval_token = manager_approval_token(
        client, cashier_headers, purpose="shift_close"
    )
    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/close",
        json={
            "countedCash": 310,
            "closing_note": "عقل كاشير مؤكد",
            "approval_token": approval_token,
        },
        headers=cashier_headers,
    )
    assert resp.status_code == 200, resp.text
    db_session.refresh(shift)
    assert shift.status == "closed"
    assert shift.closing_note == "عقل كاشير مؤكد"


def test_close_beyond_limit_manager_needs_note_only(client, db_session):
    """A manager closing their own shift is trusted with the figure itself."""
    _seed_cashier(db_session, username="someone_else", phone="01120000004")
    manager = make_user(
        db_session, username="manager_native", password="Manager123", role="manager"
    )
    customer = Customer(first_name="عميل", last_name="مدير", phone="01120000005")
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)
    shift = _open_shift(db_session, manager)
    _seed_invoice(
        db_session,
        manager,
        customer,
        100,
        tag="mgr",
    )
    _set_discrepancy_limit(db_session, 10)

    # No note → still refused (the policy is note-based, not role-only).
    no_note = client.post(
        f"/api/v1/pos-shifts/{shift.id}/close",
        json={"countedCash": 310},
        headers=auth_headers(client, username="manager_native", password="Manager123"),
    )
    assert no_note.status_code == 400, no_note.text

    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/close",
        json={"countedCash": 310, "closing_note": "جرد الشبكة أخير"},
        headers=auth_headers(client, username="manager_native", password="Manager123"),
    )
    assert resp.status_code == 200, resp.text


def test_archived_shift_stats_readable_and_scoped(client, db_session):
    user, customer = _seed_cashier(db_session)
    make_user(db_session, username="cashier_other")
    shift = _open_shift(db_session, user)
    _seed_invoice(db_session, user, customer, 200, method="CASH", tag="arch")
    _seed_invoice(
        db_session, user, customer, 300, method="CARD", tag="arch"
    )
    db_session.add(
        Expense(
            amount=50,
            category="supplies",
            payment_method="cash",
            status="approved",
            created_by_user_id=user.id,
            created_at=utc_now_naive(),
        )
    )
    db_session.commit()

    close_resp = _close(client, shift.id, countedCash=250)
    assert close_resp.status_code == 200, close_resp.text

    # Own reprint: figures mirror the close arithmetic.
    headers = auth_headers(client, username="cashier_policy")
    stats = client.get(f"/api/v1/pos-shifts/{shift.id}/stats", headers=headers)
    assert stats.status_code == 200, stats.text
    body = stats.json()["stats"]
    assert body["total_sales"] == 500.0
    assert body["cash_sales"] == 200.0
    assert body["card_sales"] == 300.0
    assert body["cash_expenses"] == 50.0
    assert body["expected_closing_cash"] == 250.0
    assert body["actual_closing_cash"] == 250.0
    assert body["invoice_count"] == 2

    # Another cashier may not reprint someone else's shift.
    other = client.get(
        f"/api/v1/pos-shifts/{shift.id}/stats",
        headers=auth_headers(client, username="cashier_other"),
    )
    assert other.status_code == 403, other.text


def test_current_stats_publish_the_discrepancy_limit(client, db_session):
    """The close dialog needs the limit up front to ask for the note and the
    co-signature in one pass, instead of after a refused attempt."""
    user, customer = _seed_cashier(db_session, username="cashier_stats", phone="01120000007")
    shift = _open_shift(db_session, user)
    _seed_invoice(db_session, user, customer, 100, tag="stats")
    _set_discrepancy_limit(db_session, 25)

    resp = client.get(
        "/api/v1/pos-shifts/current/stats",
        headers=auth_headers(client, username="cashier_stats"),
    )
    assert resp.status_code == 200, resp.text
    stats = resp.json()["stats"]
    assert stats is not None
    assert stats["discrepancy_limit"] == 25.0
    assert stats["expected_closing_cash"] == 200.0
    del shift


def test_list_shifts_visibility_by_role(client, db_session):
    user_a, customer = _seed_cashier(db_session)
    user_b = make_user(db_session, username="cashier_other")
    shift_a = _open_shift(db_session, user_a)
    # Salon-wide single-open: a second user's shift can't also be `open`. The
    # visibility test doesn't require two open shifts, so shift_b is `closed`.
    shift_b = PosShift(
        user_id=user_b.id,
        status="closed",
        opened_at=utc_now_naive(),
        closed_at=utc_now_naive(),
        opening_cash=Decimal("100"),
    )
    db_session.add(shift_b)
    db_session.commit()
    db_session.refresh(shift_b)

    own = client.get("/api/v1/pos-shifts", headers=auth_headers(client, username="cashier_policy"))
    assert own.status_code == 200
    assert [s["id"] for s in own.json()] == [shift_a.id]

    make_user(db_session, username="manager_sees", password="Manager123", role="manager")
    everything = client.get(
        "/api/v1/pos-shifts",
        headers=auth_headers(client, username="manager_sees", password="Manager123"),
    )
    assert everything.status_code == 200
    assert {s["id"] for s in everything.json()} == {shift_a.id, shift_b.id}
    del customer

def test_open_shift_blocked_when_any_shift_open_salon_wide(client, db_session):
    """Req B4 salon-wide: cannot open a second shift while ANY shift is open."""
    user_a, _customer = _seed_cashier(db_session)
    make_user(db_session, username="cashier_other_open")
    _open_shift(db_session, user_a)  # user A has an open shift

    # User B (different employee) tries to open their own shift while A's is open.
    resp = client.post(
        "/api/v1/pos-shifts/open",
        json={"opening_cash": 100},
        headers=auth_headers(client, username="cashier_other_open"),
    )
    assert resp.status_code == 400
    assert "وردية مفتوحة" in resp.json().get("detail", "")
