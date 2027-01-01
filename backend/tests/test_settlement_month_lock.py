"""Period-lock enforcement for Cashbox Settlement corrections.

A settlement correction books (or voids) a `CashTransaction` into the salon
month of `PosShift.closed_at`. Once that month is approved (`MonthClosure`),
settle / approve / reopen must refuse with the same 400 + Arabic detail used
by every other month-locked money path, and must not mutate the ledger.
"""
from datetime import date, datetime, timezone
from decimal import Decimal

from app.core.clock import as_utc_naive, salon_to_utc_naive, utc_to_salon_naive
from app.models.cash_settlement_audit import CashSettlementAudit
from app.models.cash_transaction import CashTransaction
from app.models.month_closure import MonthClosure
from app.models.pos_shift import PosShift
from tests.helpers import auth_headers, make_user


def _owner_headers(client, db_session):
    make_user(db_session, username="settlelock_owner", role="owner")
    return auth_headers(client, username="settlelock_owner")


def _seed_shift(db_session, user_id, closed_at_utc):
    shift = PosShift(
        user_id=user_id,
        status="closed",
        opened_at=closed_at_utc,
        closed_at=closed_at_utc,
        opening_cash=Decimal("200"),
        expected_closing_cash=Decimal("500"),
        total_sales=Decimal("300"),
        invoice_count=1,
    )
    db_session.add(shift)
    db_session.commit()
    db_session.refresh(shift)
    return shift


def _close_month(db_session, day):
    db_session.add(
        MonthClosure(
            year=day.year,
            month=day.month,
            closed_at=datetime.now(timezone.utc),
            invoice_count=0,
            total_amount=Decimal("0"),
        )
    )
    db_session.commit()


def _correction_count(db_session, shift_id):
    return (
        db_session.query(CashTransaction)
        .filter(
            CashTransaction.reference_type == "pos_shift",
            CashTransaction.reference_id == str(shift_id),
            CashTransaction.type == "settlement_correction",
        )
        .count()
    )


def test_settle_refused_in_closed_salon_month(client, db_session):
    headers = _owner_headers(client, db_session)
    closed_at_utc = salon_to_utc_naive(datetime(2026, 11, 20, 20, 0))
    shift = _seed_shift(db_session, _owner_id(db_session), closed_at_utc)
    _close_month(db_session, date(2026, 11, 20))

    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 480, "variance_reason": "shortage"},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text
    assert "الشهر معتمد" in resp.json()["detail"]
    db_session.expire_all()
    assert db_session.query(PosShift).get(shift.id).actual_closing_cash is None
    assert _correction_count(db_session, shift.id) == 0
    assert db_session.query(CashSettlementAudit).filter_by(shift_id=shift.id).count() == 0


def test_approve_refused_in_closed_salon_month(client, db_session):
    headers = _owner_headers(client, db_session)
    closed_at_utc = salon_to_utc_naive(datetime(2026, 11, 20, 20, 0))
    shift = _seed_shift(db_session, _owner_id(db_session), closed_at_utc)
    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=headers,
    )
    assert settled.status_code == 200, settled.text
    _close_month(db_session, date(2026, 11, 20))

    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
        json={"review_note": "ok"},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text
    assert "الشهر معتمد" in resp.json()["detail"]
    assert (
        db_session.query(CashSettlementAudit)
        .filter_by(shift_id=shift.id, action="approved")
        .count()
        == 0
    )


def test_reopen_refused_in_closed_salon_month(client, db_session):
    headers = _owner_headers(client, db_session)
    closed_at_utc = salon_to_utc_naive(datetime(2026, 11, 20, 20, 0))
    shift = _seed_shift(db_session, _owner_id(db_session), closed_at_utc)
    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=headers,
    )
    assert settled.status_code == 200, settled.text
    before = _correction_count(db_session, shift.id)
    _close_month(db_session, date(2026, 11, 20))

    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/reopen",
        json={"reason": "recount"},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text
    assert "الشهر معتمد" in resp.json()["detail"]
    db_session.expire_all()
    assert db_session.query(PosShift).get(shift.id).actual_closing_cash == Decimal("500.00")
    assert _correction_count(db_session, shift.id) == before


def test_settle_allowed_in_open_month(client, db_session):
    headers = _owner_headers(client, db_session)
    closed_at_utc = as_utc_naive(datetime(2026, 11, 20, 20, 0))
    shift = _seed_shift(db_session, _owner_id(db_session), closed_at_utc)
    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text


def test_settle_lock_uses_salon_month_across_utc_boundary(client, db_session):
    headers = _owner_headers(client, db_session)
    # 2026-02-28 23:30 UTC = 2026-03-01 01:30 Africa/Cairo (UTC+2).
    closed_at_utc = datetime(2026, 2, 28, 23, 30)
    assert utc_to_salon_naive(closed_at_utc).date() == date(2026, 3, 1)

    shift = _seed_shift(db_session, _owner_id(db_session), closed_at_utc)
    _close_month(db_session, date(2026, 2, 28))

    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text


def test_settle_lock_blocks_when_salon_month_closed_but_utc_month_open(client, db_session):
    headers = _owner_headers(client, db_session)
    closed_at_utc = datetime(2026, 2, 28, 23, 30)
    shift = _seed_shift(db_session, _owner_id(db_session), closed_at_utc)
    _close_month(db_session, date(2026, 3, 1))

    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text
    assert "الشهر معتمد" in resp.json()["detail"]


def test_close_shift_cannot_book_correction_in_closed_salon_month(client, db_session):
    headers = _owner_headers(client, db_session)
    today = utc_to_salon_naive(datetime.now(timezone.utc)).date()
    _close_month(db_session, today)
    shift = PosShift(
        user_id=_owner_id(db_session),
        status="open",
        opened_at=as_utc_naive(datetime.now(timezone.utc)),
        opening_cash=Decimal("200"),
        total_sales=Decimal("300"),
        invoice_count=1,
    )
    db_session.add(shift)
    db_session.commit()
    db_session.refresh(shift)

    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/close",
        json={"countedCash": 480, "closingNote": "counted short"},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text
    assert "الشهر معتمد" in resp.json()["detail"]
    assert _correction_count(db_session, shift.id) == 0


def _owner_id(db_session):
    from app.models.user import User

    return db_session.query(User).filter(User.username == "settlelock_owner").first().id
