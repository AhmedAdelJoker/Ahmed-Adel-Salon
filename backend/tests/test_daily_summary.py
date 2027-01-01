from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from threading import Barrier

import pytest
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.core.clock import salon_now
from app.core.invoice_totals import recompute_invoice_totals
from app.db.base_class import Base
from app.models.activity_log import ActivityLog
from app.models.cash_settlement_audit import CashSettlementAudit
from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.pos_shift import PosShift
from tests.helpers import auth_headers, make_user

import app.db.base  # noqa: F401  register all models with Base.metadata

# Everything in this file is written in the salon's timezone, not the machine's.
#
# The endpoint answers "today's summary" with `salon_now().date()`, because a
# salon that opens at 09:00 in Cairo means something different at 22:00 UTC, and
# a daily sales figure that rolls over at UTC midnight is wrong for every salon
# not on UTC. These tests used `date.today()` and `datetime.now()` -- the
# machine's clock -- and the two agree only when the machine happens to run in
# the salon's timezone.
#
# On a developer's laptop in Egypt they agree, and the tests pass. On a CI runner
# in UTC they diverge for a three-hour window every night, and the run that
# finally failed did so at 22:30 UTC on the 29th with the salon already on the
# 30th:
#
#     assert '2026-09-30' == '2026-09-29'
#
# followed by three aggregate assertions reading zero, because the rows had been
# seeded with a UTC date the endpoint was not looking for. A test that passes in
# one timezone and fails in another is not a test of the application; the
# endpoint was right in all four cases.
SALON_TODAY = salon_now().date()


def _salon_today_at(hour: int, minute: int = 0) -> datetime:
    """A datetime on the salon's current day, in its timezone."""
    return datetime.combine(
        SALON_TODAY, time(hour, minute), tzinfo=salon_now().tzinfo
    )


def _owner_headers(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, username="owner1")


def _seed_customer(db_session, phone="01009998888"):
    customer = Customer(first_name="Sara", last_name="Test", phone=phone)
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)
    return customer


def _seed_invoice(db_session, customer_id, user_id, total, invoice_no, is_draft=False):
    from datetime import datetime

    invoice = Invoice(
        invoice_no=invoice_no,
        customer_id=customer_id,
        payment_method="cash",
        subtotal_amount=Decimal(str(total)),
        total_amount=Decimal(str(total)),
        created_by_user_id=user_id,
        is_draft=is_draft,
        created_at=_salon_today_at(12),
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def _seed_shift(db_session, user_id, status="open"):
    from datetime import datetime

    shift = PosShift(user_id=user_id, status=status, opened_at=_salon_today_at(9))
    if status == "closed":
        shift.closed_at = _salon_today_at(20)
    db_session.add(shift)
    db_session.commit()
    db_session.refresh(shift)
    return shift


def _seed_closed_shift(
    db_session,
    user_id,
    *,
    expected=500,
    actual=None,
    opened_hour=9,
    closed_hour=20,
):
    shift = PosShift(
        user_id=user_id,
        status="closed",
        opened_at=_salon_today_at(opened_hour),
        closed_at=_salon_today_at(closed_hour),
        opening_cash=Decimal("200"),
        expected_closing_cash=Decimal(str(expected)),
        actual_closing_cash=Decimal(str(actual)) if actual is not None else None,
        total_sales=Decimal("300"),
        invoice_count=1,
    )
    db_session.add(shift)
    db_session.commit()
    db_session.refresh(shift)
    return shift


def _financial_state(db_session, shift_id):
    """Fresh, comparable shift/ledger state for no-mutation assertions."""
    db_session.expire_all()
    shift = tuple(
        db_session.query(
            PosShift.status,
            PosShift.opened_at,
            PosShift.closed_at,
            PosShift.opening_cash,
            PosShift.expected_closing_cash,
            PosShift.actual_closing_cash,
            PosShift.total_sales,
            PosShift.invoice_count,
            PosShift.discount_total,
        )
        .filter(PosShift.id == shift_id)
        .one()
    )
    transactions = tuple(
        db_session.query(
            CashTransaction.id,
            CashTransaction.direction,
            CashTransaction.type,
            CashTransaction.amount,
            CashTransaction.payment_method,
            CashTransaction.reference_type,
            CashTransaction.reference_id,
            CashTransaction.reference_no,
            CashTransaction.transaction_date,
            CashTransaction.is_voided,
        )
        .order_by(CashTransaction.id)
        .all()
    )
    return shift, transactions


def _seed_expense(db_session, amount, description="قرطاسية", status="approved"):
    _today = _salon_today_at(12)
    # `business_date` is the calendar day the daily-report filter now keys on,
    # so seed it explicitly instead of relying on the write instant.
    expense = Expense(
        amount=float(amount),
        category="تشغيل",
        description=description,
        status=status,
        expense_date=_today,
        business_date=_today.date(),
        created_at=_today,
    )
    db_session.add(expense)
    db_session.commit()
    db_session.refresh(expense)
    return expense


def test_daily_summary_requires_auth(client):
    resp = client.get("/api/v1/pos-shifts/daily-summary")
    assert resp.status_code in (401, 403)


def test_daily_summary_forbidden_for_cashier(client, db_session):
    make_user(db_session, role="cashier")
    resp = client.get(
        "/api/v1/pos-shifts/daily-summary", headers=auth_headers(client)
    )
    assert resp.status_code == 403


def test_daily_summary_allowed_for_accountant(client, db_session):
    make_user(db_session, username="acc1", role="accountant")
    resp = client.get(
        "/api/v1/pos-shifts/daily-summary",
        headers=auth_headers(client, username="acc1"),
    )
    assert resp.status_code == 200, resp.text


def test_daily_summary_empty(client, db_session):
    headers = _owner_headers(client, db_session)
    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["date"] == SALON_TODAY.isoformat()
    assert body["shifts"] == []
    assert body["expenses"] == []
    assert float(body["summary"]["total_sales"]) == 0
    assert body["summary"]["invoice_count"] == 0
    assert float(body["summary"]["total_expenses"]) == 0
    assert body["summary"]["shift_count"] == 0


def test_daily_summary_aggregates(client, db_session):
    owner = make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    customer = _seed_customer(db_session)
    _seed_invoice(db_session, customer.customer_id, owner.id, 100, "INV-DS-001")
    _seed_invoice(db_session, customer.customer_id, owner.id, 200, "INV-DS-002")
    _seed_shift(db_session, owner.id, status="closed")
    _seed_expense(db_session, 50)
    # A pending expense is LISTED (the page labels every row) but it is not
    # money that moved, so it must not be summed.
    _seed_expense(db_session, 999, description="بانتظار الاعتماد", status="pending_audit")

    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert float(body["summary"]["total_sales"]) == 300
    assert body["summary"]["invoice_count"] == 2
    assert float(body["summary"]["total_expenses"]) == 50
    assert body["summary"]["shift_count"] == 1
    assert len(body["shifts"]) == 1
    assert len(body["expenses"]) == 2
    descriptions = {row["description"] for row in body["expenses"]}
    assert descriptions == {"قرطاسية", "بانتظار الاعتماد"}


def test_daily_summary_excludes_drafts(client, db_session):
    owner = make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    customer = _seed_customer(db_session)
    _seed_invoice(db_session, customer.customer_id, owner.id, 100, "INV-DS-N1")
    _seed_invoice(db_session, customer.customer_id, owner.id, 9000, "INV-DS-D1", is_draft=True)

    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert float(body["summary"]["total_sales"]) == 100
    assert body["summary"]["invoice_count"] == 1


def test_daily_summary_open_shift_live_sales(client, db_session):
    owner = make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    customer = _seed_customer(db_session)
    shift = _seed_shift(db_session, owner.id, status="open")
    # Stored totals are zero for open shifts — endpoint must compute live sales
    assert float(shift.total_sales or 0) == 0
    _seed_invoice(db_session, customer.customer_id, owner.id, 150, "INV-DS-L1")

    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert len(body["shifts"]) == 1
    row = body["shifts"][0]
    assert row["status"] == "open"
    assert float(row["total_sales"]) == 150
    assert row["invoice_count"] == 1
    assert row["user"]["username"] == "owner1"


def test_daily_summary_date_filter(client, db_session):
    headers = _owner_headers(client, db_session)
    today = SALON_TODAY.isoformat()

    resp = client.get(
        "/api/v1/pos-shifts/daily-summary",
        params={"date_str": today},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["date"] == today

    resp = client.get(
        "/api/v1/pos-shifts/daily-summary",
        params={"date_str": "2000-01-01"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["summary"]["invoice_count"] == 0
    assert body["shifts"] == []


def test_daily_summary_invalid_date(client, db_session):
    headers = _owner_headers(client, db_session)
    resp = client.get(
        "/api/v1/pos-shifts/daily-summary",
        params={"date_str": "not-a-date"},
        headers=headers,
    )
    assert resp.status_code == 400


# ── W4 regression tests for the backend review (§8 of the review report) ──


def test_daily_summary_revenue_equals_ledger_when_invoice_outside_shift(
    client, db_session
):
    """P0-1: revenue is the ledger figure even when no shift row covers it."""
    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session)
    owner = make_user(db_session, username="ds_walkin", role="owner")
    # No shift today; a walk-in invoice after close.
    _seed_invoice(db_session, customer.customer_id, owner.id, 250, "INV-WALKIN-1")
    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    body = resp.json()
    assert float(body["summary"]["total_sales"]) == 250  # ledger
    assert body["summary"]["invoice_count"] == 1
    assert float(body["summary"]["attributed_sales"]) == 0  # nothing on a shift row
    assert float(body["summary"]["unattributed_sales"]) == 250  # visible gap, not hidden
    assert body["shifts"] == []


def test_daily_summary_excludes_voided_invoice_from_shift_rows(client, db_session):
    """P0-2: ledger excludes voids; the closed shift snapshot still shows them."""
    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session)
    owner = make_user(db_session, username="ds_void", role="owner")
    shift = _seed_shift(db_session, owner.id, status="closed")
    shift.total_sales = Decimal("100")
    shift.invoice_count = 1
    db_session.add(shift)
    # Voided invoice raised today (after the shift closed).
    inv = Invoice(
        invoice_no="INV-VOID-1",
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal("100"),
        total_amount=Decimal("100"),
        tax_amount=Decimal("0"),
        created_by_user_id=owner.id,
        is_draft=False,
        is_voided=True,
        shift_id=shift.id,
        created_at=_salon_today_at(13),
    )
    db_session.add(inv)
    db_session.commit()
    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    body = resp.json()
    assert float(body["summary"]["total_sales"]) == 0  # ledger excludes void
    assert body["summary"]["invoice_count"] == 0
    assert float(body["shifts"][0]["total_sales"]) == 100  # snapshot still shows it (P0-2 gap)


def test_daily_summary_expense_filtered_by_business_date(client, db_session):
    """P0-3: report keys on business_date, not the write instant."""
    headers = _owner_headers(client, db_session)
    owner = make_user(db_session, username="ds_bizdate", role="owner")
    yesterday = SALON_TODAY - timedelta(days=1)
    # Written yesterday, belongs to today: must show in today's report.
    expense = Expense(
        amount=100,
        category="تشغيل",
        description="مصروف لليوم",
        status="approved",
        expense_date=datetime.combine(yesterday, time(23, 0), tzinfo=salon_now().tzinfo),
        business_date=SALON_TODAY,
        created_by_user_id=owner.id,
        created_at=datetime.combine(yesterday, time(23, 0), tzinfo=salon_now().tzinfo),
    )
    db_session.add(expense)
    db_session.commit()
    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    body = resp.json()
    assert float(body["summary"]["total_expenses"]) == 100


def test_daily_summary_cash_split_uses_approved_expenses_only(client, db_session):
    """P0-4: cash/non-cash and pending are on one consistent basis."""
    headers = _owner_headers(client, db_session)
    _seed_expense(db_session, 100, description="قلم", status="approved")
    _seed_expense(db_session, 500, description="إيجار", status="pending_audit")
    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    s = resp.json()["summary"]
    assert float(s["total_expenses"]) == 100  # approved only
    assert float(s["cash_expenses"]) == 100
    assert float(s["non_cash_expenses"]) == 0
    assert float(s["pending_expenses_total"]) == 500
    assert s["pending_expenses_count"] == 1


def test_invoice_total_equals_subtotal_minus_discount_plus_tax():
    """P0-5: unified totals keep VAT when a discount is applied."""
    from app.core.invoice_totals import recompute_invoice_totals

    inv = Invoice(
        subtotal_amount=Decimal("100.00"),
        discount_amount=Decimal("20.00"),
        tax_rate=Decimal("10.00"),
        tax_amount=Decimal("0"),
        total_amount=Decimal("0"),
    )
    recompute_invoice_totals(inv)
    assert inv.tax_amount == Decimal("8.00")
    assert inv.total_amount == Decimal("88.00")


def test_daily_summary_shift_row_exposes_cash_difference(client, db_session):
    """P1-1: cash drawer figures and the surplus/shortage difference surface."""
    headers = _owner_headers(client, db_session)
    owner = make_user(db_session, username="ds_cash", role="owner")
    shift = _seed_shift(db_session, owner.id, status="closed")
    shift.opening_cash = Decimal("200")
    shift.expected_closing_cash = Decimal("500")
    shift.actual_closing_cash = Decimal("480")
    db_session.add(shift)
    db_session.commit()
    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    row = resp.json()["shifts"][0]
    assert float(row["opening_cash"]) == 200
    assert float(row["expected_closing_cash"]) == 500
    assert float(row["actual_closing_cash"]) == 480
    assert float(row["cash_difference"]) == 20  # expected - actual


def test_daily_summary_shift_from_previous_day_missing_from_today(
    client, db_session
):
    """P1-3 (backlog): a shift opened yesterday does not appear in today's report.

    The endpoint filters on `opened_at` only, so a shift spanning midnight is
    counted on its opening day only. This documents the gap; fixing it is
    P1-3 (overlap filter + `spans_midnight` flag).
    """
    headers = _owner_headers(client, db_session)
    owner = make_user(db_session, username="ds_prev", role="owner")
    yesterday = SALON_TODAY - timedelta(days=1)
    tz = salon_now().tzinfo
    shift = PosShift(
        user_id=owner.id,
        status="closed",
        opened_at=datetime.combine(yesterday, time(9, 0), tzinfo=tz),
        closed_at=datetime.combine(yesterday, time(17, 0), tzinfo=tz),
    )
    db_session.add(shift)
    db_session.commit()
    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    ids = [s["id"] for s in resp.json()["shifts"]]
    assert shift.id not in ids


def test_daily_summary_future_date_is_flagged(client, db_session):
    """P2-4: a future day is flagged `future`, not confused with an empty day."""
    headers = _owner_headers(client, db_session)
    future = (SALON_TODAY + timedelta(days=10)).isoformat()
    resp = client.get(
        "/api/v1/pos-shifts/daily-summary",
        params={"date_str": future},
        headers=headers,
    )
    body = resp.json()
    assert body["summary"]["day_state"] == "future"
    assert body["summary"]["shift_count"] == 0


def test_daily_summary_payload_contains_generated_at_and_currency(
    client, db_session
):
    """P2-3: the payload stamps when and where it was generated."""
    headers = _owner_headers(client, db_session)
    body = client.get("/api/v1/pos-shifts/daily-summary", headers=headers).json()
    assert "generated_at" in body["summary"]
    assert body["summary"]["currency"]
    assert body["summary"]["timezone"]


def test_models_declare_every_index_the_migrations_create():
    """P2-1: models declare the indexes the daily-summary queries rely on."""
    from sqlalchemy import create_engine, inspect

    from app.db.base_class import Base

    import app.db.base  # noqa: F401  register all models with Base.metadata

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    insp = inspect(engine)
    names = {
        table: {ix["name"] for ix in insp.get_indexes(table)}
        for table in ("pos_shifts", "invoices", "expenses")
    }
    required = {
        "pos_shifts": {"ix_pos_shifts_opened_at"},
        "invoices": {"ix_invoices_draft_created", "ix_invoices_customer_created"},
        "expenses": {"ix_expenses_business_date", "ix_expenses_status"},
    }
    for table, expected in required.items():
        missing = expected - names[table]
        assert not missing, f"{table}: missing indexes {missing}"


def test_daily_summary_archive_returns_each_day(client, db_session):
    """Archive mode: a list of DailySummaryResponse, newest day first."""
    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session)
    owner = make_user(db_session, username="ds_arch", role="owner")
    _seed_invoice(db_session, customer.customer_id, owner.id, 100, "INV-ARCH-1")
    today = SALON_TODAY.isoformat()
    yesterday = (SALON_TODAY - timedelta(days=1)).isoformat()
    resp = client.get(
        "/api/v1/pos-shifts/daily-summary-archive",
        params={"start_date": yesterday, "end_date": today},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert isinstance(body, list) and len(body) == 2
    assert body[0]["date"] == today  # newest first
    assert body[1]["date"] == yesterday
    assert float(body[0]["summary"]["total_sales"]) == 100
    assert "shifts" in body[0] and "expenses" in body[0]
    assert "summary" in body[0] and body[0]["summary"]["day_state"] in ("open", "closed", "future")


def test_daily_summary_refunds_total_counts_approved_void(client, db_session):
    """P1-2/W3: approved void adjustment requests surface as refunds_total."""
    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session)
    owner = make_user(db_session, username="ds_refund", role="owner")
    invoice = _seed_invoice(db_session, customer.customer_id, owner.id, 200, "INV-REF-1")
    from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest

    req = InvoiceAdjustmentRequest(
        invoice_id=invoice.id,
        requested_by_user_id=owner.id,
        approved_by_user_id=owner.id,
        request_type="void",
        reason="استرداد",
        status="approved",
        reviewed_at=_salon_today_at(15),
    )
    db_session.add(req)
    db_session.commit()
    resp = client.get("/api/v1/pos-shifts/daily-summary", headers=headers)
    s = resp.json()["summary"]
    assert float(s["refunds_total"]) == 200

def test_expense_links_shift_and_cash_transaction_and_cash_ledger(client, db_session):
    """P1-4: expense -> shift drawer + cash_transactions; summary reconciles ledger."""
    from app.models.cash_transaction import CashTransaction
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    shift = PosShift(
        user_id=owner.id, status="open", opened_at=_salon_today_at(9), opening_cash=Decimal("500")
    )
    db_session.add(shift)
    db_session.add(
        CashTransaction(
            transaction_no="T0", direction="in", type="opening_balance",
            amount=Decimal("1000"), payment_method="cash",
            transaction_date=_salon_today_at(9), created_at=_salon_today_at(9),
        )
    )
    db_session.commit()
    resp = client.post(
        "/api/v1/expenses",
        json={"title": "x", "amount": 100, "category": "تشغيل"},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    exp = resp.json()
    assert exp["shift_id"] == shift.id
    assert exp["cash_transaction_id"] is not None

    s = client.get("/api/v1/pos-shifts/daily-summary", headers=headers).json()["summary"]
    assert float(s["cash_out_total"]) >= 100
    assert "cash_in_total" in s and "net_cash_flow" in s


def test_cash_settlement_shows_expected_vs_actual(client, db_session):
    """Settlement endpoint: expected vs actual counted cash + variance."""
    from app.models.cash_transaction import CashTransaction
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    customer = _seed_customer(db_session)
    _seed_invoice(db_session, customer.customer_id, owner.id, 300, "INV-SETTLE-1")

    shift = PosShift(
        user_id=owner.id,
        status="closed",
        opened_at=_salon_today_at(9),
        closed_at=_salon_today_at(20),
        opening_cash=Decimal("200"),
        expected_closing_cash=Decimal("500"),
        actual_closing_cash=Decimal("480"),
        total_sales=Decimal("300"),
        invoice_count=1,
    )
    db_session.add(shift)
    db_session.commit()

    resp = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["date"] == SALON_TODAY.isoformat()
    assert len(body["shifts"]) == 1
    row = body["shifts"][0]
    assert float(row["expected_closing_cash"]) == 500
    assert float(row["actual_closing_cash"]) == 480
    assert float(row["variance"]) == 20
    assert row["is_settled"] is False
    # This fixture predates settlement audits: a counted row is pending, not
    # not_counted, and must be visible as a legacy settlement.
    assert row["approval_status"] == "pending"
    assert row["settlement_audit"] is None
    assert row["approval_audit"] is None
    assert body["can_settle"] is True
    assert body["can_approve"] is True
    summary = body["summary"]
    assert summary["shortage_count"] == 1
    assert summary["approved_count"] == 0
    assert summary["pending_approval_count"] == 1
    assert summary["legacy_settlement_count"] == 1
    assert float(summary["total_variance"]) == 20


def test_cash_settlement_summary_expected_covers_uncounted_shifts(client, db_session):
    """total_expected spans every closed shift; variance stays on the counted basis."""
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    db_session.add_all(
        [
            PosShift(
                user_id=owner.id,
                status="closed",
                opened_at=_salon_today_at(9),
                closed_at=_salon_today_at(13),
                opening_cash=Decimal("200"),
                expected_closing_cash=Decimal("500"),
                actual_closing_cash=Decimal("480"),
                total_sales=Decimal("300"),
                invoice_count=1,
            ),
            PosShift(
                user_id=owner.id,
                status="closed",
                opened_at=_salon_today_at(14),
                closed_at=_salon_today_at(20),
                opening_cash=Decimal("100"),
                expected_closing_cash=Decimal("300"),
                actual_closing_cash=None,
                total_sales=Decimal("200"),
                invoice_count=1,
            ),
        ]
    )
    db_session.commit()

    resp = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    summary = resp.json()["summary"]
    assert float(summary["total_expected"]) == 800
    assert float(summary["total_expected_counted"]) == 500
    assert float(summary["total_actual"]) == 480
    assert float(summary["total_variance"]) == 20

    archive = client.get(
        "/api/v1/pos-shifts/cash-settlement/archive",
        params={
            "start_date": SALON_TODAY.isoformat(),
            "end_date": SALON_TODAY.isoformat(),
        },
        headers=headers,
    )
    assert archive.status_code == 200, archive.text
    day = archive.json()["days"][0]
    assert day["shift_count"] == 2
    assert day["counted_count"] == 1
    assert float(day["expected_total"]) == 800
    assert float(day["expected_counted_total"]) == 500
    assert float(day["actual_total"]) == 480
    assert float(day["variance_total"]) == 20


def test_settle_shift_requires_variance_reason(client, db_session):
    """A count that disagrees with the expected till must carry a reason."""
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    shift = _seed_closed_shift(db_session, owner.id)  # expected 500

    missing = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 400},
        headers=headers,
    )
    assert missing.status_code == 400, missing.text
    db_session.expire_all()
    assert db_session.query(PosShift).filter_by(id=shift.id).first().actual_closing_cash is None

    other_no_note = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 400, "variance_reason": "other"},
        headers=headers,
    )
    assert other_no_note.status_code == 400, other_no_note.text

    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={
            "counted_cash": 400,
            "variance_reason": "other",
            "settlement_note": "drawer short at close",
        },
        headers=headers,
    )
    assert settled.status_code == 200, settled.text
    assert settled.json()["settlement_audit"]["variance_reason"] == "other"


def test_reopen_settlement_voids_correction_and_resets_approval_cycle(client, db_session):
    """Reopen voids the correction, clears the count, and a re-settle
    starts a fresh approval cycle (the earlier approval does not carry)."""
    from app.models.cash_transaction import CashTransaction
    from app.models.user import User

    owner_headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    make_user(db_session, username="reopen_manager", role="manager")
    manager_headers = auth_headers(client, username="reopen_manager")
    shift = _seed_closed_shift(db_session, owner.id)  # expected 500

    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 400, "variance_reason": "cash_missing"},
        headers=owner_headers,
    )
    assert settled.status_code == 200, settled.text
    correction = (
        db_session.query(CashTransaction)
        .filter_by(reference_type="pos_shift", reference_id=shift.id, type="settlement_correction")
        .one()
    )
    assert not correction.is_voided

    approved = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
        json={"review_note": "shortage verified"},
        headers=manager_headers,
    )
    assert approved.status_code == 200, approved.text

    forbidden = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/reopen",
        json={"reason": "recount needed"},
        headers=manager_headers,
    )
    assert forbidden.status_code == 403, forbidden.text

    reopened = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/reopen",
        json={"reason": "miscounted drawer"},
        headers=owner_headers,
    )
    assert reopened.status_code == 200, reopened.text

    db_session.expire_all()
    assert db_session.query(PosShift).filter_by(id=shift.id).first().actual_closing_cash is None
    db_session.refresh(correction)
    assert correction.is_voided

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=owner_headers,
    ).json()
    row = report["shifts"][0]
    assert row["approval_status"] == "not_counted"
    assert row["reopen_audit"]["created_by_username"] == "owner1"
    assert row["settlement_audit"] is not None  # first count stays as history
    assert not any(m["type"] == "settlement_correction" for m in row["movements"])

    resettled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=owner_headers,
    )
    assert resettled.status_code == 200, resettled.text

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=owner_headers,
    ).json()
    # The pre-reopen approval must not carry into the new cycle.
    assert report["shifts"][0]["approval_status"] == "pending"

    reapproved = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
        json={},
        headers=manager_headers,
    )
    assert reapproved.status_code == 200, reapproved.text


def test_approver_cannot_approve_own_settlement(client, db_session):
    """Separation of duties: settler != approver (owner self-approval needs a note)."""
    from app.models.user import User

    manager = make_user(db_session, username="sod_manager", role="manager")
    owner = make_user(db_session, username="sod_owner", role="owner")
    manager_headers = auth_headers(client, username="sod_manager")
    owner_headers = auth_headers(client, username="sod_owner")

    manager_shift = _seed_closed_shift(db_session, manager.id)
    settled = client.post(
        f"/api/v1/pos-shifts/{manager_shift.id}/settle",
        json={"counted_cash": 500},
        headers=manager_headers,
    )
    assert settled.status_code == 200, settled.text
    self_approve = client.post(
        f"/api/v1/pos-shifts/{manager_shift.id}/settlement/approve",
        json={},
        headers=manager_headers,
    )
    assert self_approve.status_code == 403, self_approve.text

    owner_shift = _seed_closed_shift(db_session, owner.id, opened_hour=10, closed_hour=21)
    settled_owner = client.post(
        f"/api/v1/pos-shifts/{owner_shift.id}/settle",
        json={"counted_cash": 500},
        headers=owner_headers,
    )
    assert settled_owner.status_code == 200, settled_owner.text
    no_note = client.post(
        f"/api/v1/pos-shifts/{owner_shift.id}/settlement/approve",
        json={},
        headers=owner_headers,
    )
    assert no_note.status_code == 400, no_note.text
    with_note = client.post(
        f"/api/v1/pos-shifts/{owner_shift.id}/settlement/approve",
        json={"review_note": "owner verified own count"},
        headers=owner_headers,
    )
    assert with_note.status_code == 200, with_note.text


def test_invoice_adjustment_blocked_on_settled_shift(client, db_session):
    """Invoices of a counted (settled) shift are frozen for adjustments."""
    from app.models.invoice import Invoice
    from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    customer = _seed_customer(db_session)
    shift = _seed_closed_shift(db_session, owner.id)
    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=headers,
    )
    assert settled.status_code == 200, settled.text

    invoice = _seed_invoice(db_session, customer.customer_id, owner.id, 300, "INV-SETTLED-1")
    invoice.shift_id = shift.id
    db_session.commit()

    created = client.post(
        f"/api/v1/invoices/{invoice.id}/adjustment-requests",
        json={"request_type": "void", "reason": "customer complaint", "requested_values": {}},
        headers=headers,
    )
    assert created.status_code == 409, created.text

    request_row = InvoiceAdjustmentRequest(
        invoice_id=invoice.id,
        requested_by_user_id=owner.id,
        request_type="void",
        reason="customer complaint",
        requested_values={},
        status="pending",
    )
    db_session.add(request_row)
    db_session.commit()
    db_session.refresh(request_row)

    make_user(db_session, username="adjust_manager", role="manager")
    approved = client.post(
        f"/api/v1/invoice-adjustment-requests/{request_row.id}/approve",
        json={},
        headers=auth_headers(client, username="adjust_manager"),
    )
    assert approved.status_code == 409, approved.text

    db_session.expire_all()
    assert not db_session.query(Invoice).filter_by(id=invoice.id).first().is_voided
    assert (
        db_session.query(InvoiceAdjustmentRequest).filter_by(id=request_row.id).first().status
        == "pending"
    )


def test_discount_approval_blocked_on_settled_shift(client, db_session):
    """Approving a discount on a settled shift's invoice is refused."""
    from app.models.invoice import Invoice
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    customer = _seed_customer(db_session)
    shift = _seed_closed_shift(db_session, owner.id)
    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=headers,
    )
    assert settled.status_code == 200, settled.text

    invoice = _seed_invoice(db_session, customer.customer_id, owner.id, 300, "INV-SETTLED-2")
    invoice.shift_id = shift.id
    db_session.commit()

    created = client.post(
        "/api/v1/discount-approvals",
        json={"invoice_id": invoice.id, "requested_discount_amount": 50, "reason": "loyalty"},
        headers=headers,
    )
    assert created.status_code == 201, created.text

    make_user(db_session, username="discount_manager", role="manager")
    approved = client.post(
        f"/api/v1/discount-approvals/{created.json()['id']}/approve",
        json={},
        headers=auth_headers(client, username="discount_manager"),
    )
    assert approved.status_code == 409, approved.text

    db_session.expire_all()
    invoice_after = db_session.query(Invoice).filter_by(id=invoice.id).first()
    assert Decimal(str(invoice_after.discount_amount or 0)) == Decimal("0")


def test_cash_settlement_xlsx_export_has_summary_and_detail_sheets(client, db_session):
    """Server XLSX: summary sheet totals + one detail row per shift."""
    from io import BytesIO

    from openpyxl import load_workbook

    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    _seed_closed_shift(db_session, owner.id, actual=480)  # expected 500, counted
    _seed_closed_shift(db_session, owner.id, expected=300, opened_hour=10, closed_hour=21)

    resp = client.get(
        "/api/v1/pos-shifts/cash-settlement/export.xlsx",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert "spreadsheetml" in resp.headers["content-type"]

    workbook = load_workbook(BytesIO(resp.content))
    assert workbook.sheetnames == ["ملخص", "التفاصيل"]
    summary = {
        row[0].value: row[1].value
        for row in workbook["ملخص"].iter_rows(min_row=1, max_row=14, max_col=2)
    }
    assert summary["المتوقع (كل الورديات)"] == 800
    assert summary["المتوقع (الورديات المعدودة)"] == 500
    assert summary["المحصود"] == 480
    assert summary["الفارق"] == 20

    detail = workbook["التفاصيل"]
    assert detail.max_row == 3  # header + one row per shift (no movements seeded)


def test_cash_settlement_summary_detail_strips_ledgers_keeps_totals(client, db_session):
    """detail=summary: ledgers stripped, totals and audits intact."""
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    shift = _seed_closed_shift(db_session, owner.id)
    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 480, "variance_reason": "cash_missing"},
        headers=headers,
    )
    assert settled.status_code == 200, settled.text

    summary = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat(), "detail": "summary"},
        headers=headers,
    ).json()
    row = summary["shifts"][0]
    assert row["invoices"] == [] and row["movements"] == [] and row["expenses"] == []
    assert float(row["variance"]) == 20
    assert row["settlement_audit"] is not None
    assert float(summary["summary"]["total_expected"]) == 500
    assert float(summary["summary"]["total_variance"]) == 20

    full = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat(), "detail": "full"},
        headers=headers,
    ).json()
    assert any(m["type"] == "settlement_correction" for m in full["shifts"][0]["movements"])


def test_cash_settlement_shift_detail_endpoint(client, db_session):
    """One shift's full ledgers on demand; open/unknown shifts are errors."""
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    customer = _seed_customer(db_session)
    shift = _seed_closed_shift(db_session, owner.id)
    invoice = _seed_invoice(db_session, customer.customer_id, owner.id, 300, "INV-DETAIL-1")
    invoice.shift_id = shift.id
    db_session.commit()

    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 480, "variance_reason": "cash_missing"},
        headers=headers,
    )
    assert settled.status_code == 200, settled.text

    resp = client.get(
        f"/api/v1/pos-shifts/cash-settlement/shifts/{shift.id}/detail",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    row = resp.json()
    assert row["id"] == shift.id
    assert [inv["invoice_no"] for inv in row["invoices"]] == ["INV-DETAIL-1"]
    assert any(m["type"] == "settlement_correction" for m in row["movements"])

    missing = client.get(
        "/api/v1/pos-shifts/cash-settlement/shifts/999999/detail",
        headers=headers,
    )
    assert missing.status_code == 404, missing.text

    open_shift = _seed_shift(db_session, owner.id, status="open")
    open_detail = client.get(
        f"/api/v1/pos-shifts/cash-settlement/shifts/{open_shift.id}/detail",
        headers=headers,
    )
    assert open_detail.status_code == 400, open_detail.text


def test_cash_settlement_archive_aggregates_days(client, db_session):
    """Archive endpoint: one light row per day with counts and totals."""
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    db_session.add_all(
        [
            PosShift(
                user_id=owner.id,
                status="closed",
                opened_at=_salon_today_at(9),
                closed_at=_salon_today_at(18),
                opening_cash=Decimal("100"),
                expected_closing_cash=Decimal("300"),
                actual_closing_cash=Decimal("300"),
                total_sales=Decimal("200"),
                invoice_count=1,
            ),
            PosShift(
                user_id=owner.id,
                status="closed",
                opened_at=_salon_today_at(10),
                closed_at=_salon_today_at(20),
                opening_cash=Decimal("200"),
                expected_closing_cash=Decimal("500"),
                actual_closing_cash=Decimal("480"),
                total_sales=Decimal("300"),
                invoice_count=1,
            ),
        ]
    )
    db_session.commit()

    resp = client.get(
        "/api/v1/pos-shifts/cash-settlement/archive",
        params={
            "start_date": SALON_TODAY.isoformat(),
            "end_date": SALON_TODAY.isoformat(),
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["start_date"] == SALON_TODAY.isoformat()
    assert body["end_date"] == SALON_TODAY.isoformat()
    assert len(body["days"]) == 1
    row = body["days"][0]
    assert row["date"] == SALON_TODAY.isoformat()
    assert row["shift_count"] == 2
    assert row["counted_count"] == 2
    assert row["shortage_count"] == 1
    assert row["overage_count"] == 0
    assert row["status"] == "shortage"
    assert float(row["expected_total"]) == 800
    assert float(row["expected_counted_total"]) == 800
    assert float(row["actual_total"]) == 780
    assert float(row["variance_total"]) == 20


def test_settle_shift_books_correction(client, db_session):
    """Settling a shift records counted cash and a balancing correction."""
    from app.models.cash_transaction import CashTransaction
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    shift = PosShift(
        user_id=owner.id,
        status="closed",
        opened_at=_salon_today_at(9),
        closed_at=_salon_today_at(20),
        opening_cash=Decimal("200"),
        expected_closing_cash=Decimal("500"),
        actual_closing_cash=None,
        total_sales=Decimal("300"),
        invoice_count=1,
    )
    db_session.add(shift)
    db_session.commit()
    shift_id = shift.id

    resp = client.post(
        f"/api/v1/pos-shifts/{shift_id}/settle",
        json={"counted_cash": 500, "settlement_note": "ied test"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    result = resp.json()
    assert float(result["actual_closing_cash"]) == 500
    assert float(result["variance"]) == 0
    assert result["is_settled"] is True
    assert result["correction_transaction_id"] is None
    assert result["approval_status"] == "pending"
    assert result["settlement_audit"]["action"] == "settled"
    assert result["settlement_audit"]["created_by_user_id"] == owner.id
    assert result["settlement_audit"]["created_by_username"] == "owner1"
    assert result["settlement_audit"]["note"] == "ied test"
    assert result["settlement_audit"]["created_at"]

    # Settlement endpoint now shows settled with zero variance.
    resp = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    )
    body = resp.json()
    assert body["shifts"][0]["is_settled"] is True
    assert float(body["shifts"][0]["variance"]) == 0
    assert body["shifts"][0]["approval_status"] == "pending"
    assert body["shifts"][0]["settlement_audit"]["action"] == "settled"
    assert body["shifts"][0]["approval_audit"] is None
    assert body["summary"]["shortage_count"] == 0
    assert body["summary"]["approved_count"] == 0
    assert body["summary"]["pending_approval_count"] == 1
    assert body["summary"]["legacy_settlement_count"] == 0


def test_settle_shift_books_correction_on_variance(client, db_session):
    """Settling with a counted amount that disagrees books a correction row."""
    from app.models.cash_transaction import CashTransaction
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    shift = PosShift(
        user_id=owner.id,
        status="closed",
        opened_at=_salon_today_at(9),
        closed_at=_salon_today_at(20),
        opening_cash=Decimal("200"),
        expected_closing_cash=Decimal("500"),
        actual_closing_cash=None,
        total_sales=Decimal("300"),
        invoice_count=1,
    )
    db_session.add(shift)
    db_session.commit()
    shift_id = shift.id

    resp = client.post(
        f"/api/v1/pos-shifts/{shift_id}/settle",
        json={"counted_cash": 400, "settlement_note": "shortage", "variance_reason": "cash_missing"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    result = resp.json()
    assert float(result["actual_closing_cash"]) == 400
    assert float(result["variance"]) == 100
    assert result["is_settled"] is False
    assert result["correction_transaction_id"] is not None
    assert result["approval_status"] == "pending"
    assert result["settlement_audit"]["action"] == "settled"
    assert result["settlement_audit"]["note"] == "shortage"
    assert (
        result["settlement_audit"]["correction_transaction_id"]
        == result["correction_transaction_id"]
    )

    db_session.refresh(shift)
    assert shift.actual_closing_cash == Decimal("400")
    corr = (
        db_session.query(CashTransaction)
        .filter(CashTransaction.reference_id == shift_id, CashTransaction.reference_type == "pos_shift")
        .all()
    )
    assert len(corr) == 1
    assert float(corr[0].amount) == 100
    assert corr[0].direction == "out"
    assert corr[0].type == "settlement_correction"
    assert corr[0].transaction_date == shift.closed_at

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    ).json()
    assert float(report["summary"]["total_out"]) == 100
    assert any(m["type"] == "settlement_correction" for m in report["shifts"][0]["movements"])
    assert report["summary"]["approved_count"] == 0
    assert report["summary"]["pending_approval_count"] == 1
    assert report["summary"]["legacy_settlement_count"] == 0

    duplicate = client.post(
        f"/api/v1/pos-shifts/{shift_id}/settle",
        json={"counted_cash": 500},
        headers=headers,
    )
    assert duplicate.status_code == 409, duplicate.text
    db_session.refresh(shift)
    assert shift.actual_closing_cash == Decimal("400")
    assert len(
        db_session.query(CashTransaction)
        .filter(CashTransaction.reference_id == shift_id, CashTransaction.reference_type == "pos_shift")
        .all()
    ) == 1
    assert db_session.query(CashSettlementAudit).filter_by(
        shift_id=shift_id, action="settled"
    ).count() == 1
    assert db_session.query(ActivityLog).filter_by(
        action="cash_settlement_recorded", entity_id=str(shift_id)
    ).count() == 1


def test_settle_shift_rejects_negative_count(client, db_session):
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    shift = PosShift(
        user_id=owner.id,
        status="closed",
        opened_at=_salon_today_at(9),
        closed_at=_salon_today_at(20),
        opening_cash=Decimal("200"),
        expected_closing_cash=Decimal("500"),
    )
    db_session.add(shift)
    db_session.commit()

    response = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": -1},
        headers=headers,
    )
    assert response.status_code == 422, response.text
    db_session.refresh(shift)
    assert shift.actual_closing_cash is None


def test_settle_shift_rejects_non_finite_count(client, db_session):
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    shift = PosShift(
        user_id=owner.id,
        status="closed",
        opened_at=_salon_today_at(9),
        closed_at=_salon_today_at(20),
        opening_cash=Decimal("200"),
        expected_closing_cash=Decimal("500"),
    )
    db_session.add(shift)
    db_session.commit()

    response = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": "NaN"},
        headers=headers,
    )
    assert response.status_code == 422, response.text
    db_session.refresh(shift)
    assert shift.actual_closing_cash is None


@pytest.mark.parametrize("counted_cash", ["499.999", "10000000000"])
def test_settle_shift_rejects_excess_precision_and_range(
    client, db_session, counted_cash
):
    owner = make_user(db_session, username=f"decimal_owner_{counted_cash}", role="owner")
    shift = _seed_closed_shift(db_session, owner.id)
    headers = auth_headers(client, username=f"decimal_owner_{counted_cash}")

    response = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": counted_cash},
        headers=headers,
    )

    assert response.status_code == 422, response.text
    db_session.refresh(shift)
    assert shift.actual_closing_cash is None
    assert db_session.query(CashSettlementAudit).count() == 0
    assert db_session.query(CashTransaction).count() == 0


def test_cash_settlement_totals_include_only_cash_movements(client, db_session):
    owner = make_user(db_session, username="cash_methods_owner", role="owner")
    headers = auth_headers(client, username="cash_methods_owner")
    shift = _seed_closed_shift(db_session, owner.id, actual=500)
    rows = [
        ("in", "100", "cash", False),
        ("in", "50", None, False),
        ("in", "200", "card", False),
        ("out", "30", "wallet", False),
        ("out", "40", "CASH", False),
        ("in", "999", "cash", True),
    ]
    for index, (direction, amount, method, voided) in enumerate(rows):
        db_session.add(
            CashTransaction(
                transaction_no=f"METHOD-{shift.id}-{index}",
                direction=direction,
                type="invoice_payment" if direction == "in" else "expense_payment",
                amount=Decimal(amount),
                payment_method=method,
                transaction_date=_salon_today_at(12),
                is_voided=voided,
            )
        )
    db_session.commit()
    null_method = (
        db_session.query(CashTransaction)
        .filter_by(transaction_no=f"METHOD-{shift.id}-1")
        .one()
    )
    null_method.payment_method = None
    db_session.commit()

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    ).json()
    row = report["shifts"][0]
    assert Decimal(row["cash_in_total"]) == Decimal("150")
    assert Decimal(row["cash_out_total"]) == Decimal("40")
    assert Decimal(row["net_cash_flow"]) == Decimal("110")
    assert len(row["movements"]) == 5
    assert {movement["payment_method"] for movement in row["movements"]} == {
        "cash",
        "CASH",
        None,
        "card",
        "wallet",
    }
    assert Decimal(report["summary"]["total_in"]) == Decimal("150")
    assert Decimal(report["summary"]["total_out"]) == Decimal("40")

    daily = client.get(
        "/api/v1/pos-shifts/daily-summary",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    ).json()["summary"]
    assert Decimal(daily["cash_in_total"]) == Decimal("150")
    assert Decimal(daily["cash_out_total"]) == Decimal("40")
    assert Decimal(daily["net_cash_flow"]) == Decimal("110")


def test_settlement_audit_captures_actor_time_note_and_correction(client, db_session):
    owner = make_user(db_session, username="audit_owner", role="owner")
    owner.full_name = "Audit Owner"
    db_session.commit()
    shift = _seed_closed_shift(db_session, owner.id)
    headers = auth_headers(client, username="audit_owner")
    before = datetime.now(timezone.utc).replace(microsecond=0, tzinfo=None)

    response = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 400, "settlement_note": "  drawer short after refund  ", "variance_reason": "other"},
        headers=headers,
    )
    after = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(seconds=1)
    assert response.status_code == 200, response.text
    result = response.json()

    audit = (
        db_session.query(CashSettlementAudit)
        .filter_by(shift_id=shift.id, action="settled")
        .one()
    )
    assert audit.created_by_user_id == owner.id
    assert audit.created_by.username == "audit_owner"
    assert audit.created_by.full_name == "Audit Owner"
    assert before <= audit.created_at <= after
    assert audit.note == "drawer short after refund"
    assert audit.expected_closing_cash == Decimal("500")
    assert audit.actual_closing_cash == Decimal("400")
    assert audit.variance == Decimal("100")
    assert audit.correction_transaction_id == result["correction_transaction_id"]
    assert audit.correction_transaction.id == result["correction_transaction_id"]
    assert audit.correction_transaction.type == "settlement_correction"

    payload_audit = result["settlement_audit"]
    assert payload_audit["created_by_user_id"] == owner.id
    assert payload_audit["created_by_username"] == "audit_owner"
    assert payload_audit["created_by_name"] == "Audit Owner"
    assert payload_audit["note"] == audit.note
    assert datetime.fromisoformat(payload_audit["created_at"]) == audit.created_at
    assert payload_audit["correction_transaction_id"] == audit.correction_transaction_id

    activity = (
        db_session.query(ActivityLog)
        .filter_by(action="cash_settlement_recorded", entity_id=str(shift.id))
        .one()
    )
    assert activity.user_id == owner.id
    assert activity.entity_type == "pos_shift"
    assert before <= activity.created_at <= after

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    ).json()
    assert report["shifts"][0]["settlement_audit"] == payload_audit
    assert report["shifts"][0]["approval_status"] == "pending"
    assert report["summary"]["approved_count"] == 0
    assert report["summary"]["pending_approval_count"] == 1
    assert report["summary"]["legacy_settlement_count"] == 0


def test_cash_settlement_counts_approved_pending_and_legacy_rows(client, db_session):
    owner = make_user(db_session, username="counts_owner", role="owner")
    manager = make_user(db_session, username="counts_manager", role="manager")
    owner_headers = auth_headers(client, username="counts_owner")
    manager_headers = auth_headers(client, username="counts_manager")
    uncounted = _seed_closed_shift(db_session, owner.id)
    legacy = _seed_closed_shift(db_session, owner.id, actual=480)
    pending = _seed_closed_shift(db_session, owner.id)
    approved = _seed_closed_shift(db_session, owner.id)

    for shift, counted in ((pending, 500), (approved, 480)):
        response = client.post(
            f"/api/v1/pos-shifts/{shift.id}/settle",
            json={"counted_cash": counted, "settlement_note": "counted by supervisor", "variance_reason": "cash_missing"},
            headers=owner_headers,
        )
        assert response.status_code == 200, response.text
    approval = client.post(
        f"/api/v1/pos-shifts/{approved.id}/settlement/approve",
        json={"review_note": "shortage verified"},
        headers=manager_headers,
    )
    assert approval.status_code == 200, approval.text

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=owner_headers,
    ).json()
    rows = {row["id"]: row for row in report["shifts"]}
    assert rows[uncounted.id]["approval_status"] == "not_counted"
    assert rows[legacy.id]["approval_status"] == "pending"
    assert rows[legacy.id]["settlement_audit"] is None
    assert rows[legacy.id]["approval_audit"] is None
    assert rows[pending.id]["approval_status"] == "pending"
    assert rows[pending.id]["settlement_audit"]["action"] == "settled"
    assert rows[pending.id]["approval_audit"] is None
    assert rows[approved.id]["approval_status"] == "approved"
    assert rows[approved.id]["approval_audit"]["action"] == "approved"
    assert rows[approved.id]["approval_audit"]["created_by_user_id"] == manager.id
    assert report["summary"]["shift_count"] == 4
    assert report["summary"]["approved_count"] == 1
    assert report["summary"]["pending_approval_count"] == 2
    assert report["summary"]["legacy_settlement_count"] == 1
    assert report["can_settle"] is True
    assert report["can_approve"] is True
    assert Decimal(report["summary"]["total_expected"]) == Decimal("2000")
    assert Decimal(report["summary"]["total_expected_counted"]) == Decimal("1500")
    assert Decimal(report["summary"]["total_actual"]) == Decimal("1460")
    assert Decimal(report["summary"]["total_variance"]) == Decimal("40")


def test_manager_approval_requires_note_and_never_mutates_finances(client, db_session):
    owner = make_user(db_session, username="approve_owner", role="owner")
    manager = make_user(db_session, username="approve_manager", role="manager")
    manager.full_name = "Approval Manager"
    owner.full_name = "Approval Owner"
    db_session.commit()
    shift = _seed_closed_shift(db_session, owner.id)
    headers = auth_headers(client, username="approve_manager")

    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 480, "settlement_note": "manager count", "variance_reason": "cash_missing"},
        headers=headers,
    )
    assert settled.status_code == 200, settled.text
    assert settled.json()["settlement_audit"]["created_by_user_id"] == manager.id
    before = _financial_state(db_session, shift.id)

    # Approver is the owner: the manager settled, and separation of duties
    # forbids self-approval — these calls isolate the note requirement.
    approve_headers = auth_headers(client, username="approve_owner")
    for payload in ({}, {"review_note": "   "}):
        rejected = client.post(
            f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
            json=payload,
            headers=approve_headers,
        )
        assert rejected.status_code == 400, rejected.text
        assert _financial_state(db_session, shift.id) == before
        assert db_session.query(CashSettlementAudit).filter_by(
            shift_id=shift.id, action="approved"
        ).count() == 0
        assert db_session.query(ActivityLog).filter_by(
            action="cash_settlement_approved", entity_id=str(shift.id)
        ).count() == 0

    approved = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
        json={"review_note": "shortage verified against refund receipt"},
        headers=approve_headers,
    )
    assert approved.status_code == 200, approved.text
    result = approved.json()
    assert result["approval_status"] == "approved"
    audit = result["approval_audit"]
    assert audit["action"] == "approved"
    assert audit["created_by_user_id"] == owner.id
    assert audit["created_by_username"] == "approve_owner"
    assert audit["created_by_name"] == "Approval Owner"
    assert audit["note"] == "shortage verified against refund receipt"
    assert audit["expected_closing_cash"] == "500.00"
    assert audit["actual_closing_cash"] == "480.00"
    assert audit["variance"] == "20.00"
    assert audit["created_at"]
    assert audit["correction_transaction_id"] is None
    assert _financial_state(db_session, shift.id) == before
    assert db_session.query(CashSettlementAudit).filter_by(
        shift_id=shift.id, action="settled"
    ).one().note == "manager count"

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    ).json()
    assert report["can_settle"] is True
    assert report["can_approve"] is True
    assert report["shifts"][0]["approval_status"] == "approved"
    assert report["summary"]["approved_count"] == 1
    assert report["summary"]["pending_approval_count"] == 0

    duplicate = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
        json={"review_note": "second approval must not overwrite the first"},
        headers=headers,
    )
    assert duplicate.status_code == 409, duplicate.text
    assert _financial_state(db_session, shift.id) == before
    assert db_session.query(CashSettlementAudit).filter_by(
        shift_id=shift.id, action="approved"
    ).count() == 1
    assert db_session.query(ActivityLog).filter_by(
        action="cash_settlement_approved", entity_id=str(shift.id)
    ).count() == 1
    stored = (
        db_session.query(CashSettlementAudit)
        .filter_by(shift_id=shift.id, action="approved")
        .one()
    )
    assert stored.note == "shortage verified against refund receipt"
    assert stored.created_by_user_id == owner.id


def test_accountant_can_read_but_cannot_settle_or_approve(client, db_session):
    owner = make_user(db_session, username="readonly_owner", role="owner")
    make_user(db_session, username="readonly_accountant", role="accountant")
    shift = _seed_closed_shift(db_session, owner.id)
    owner_headers = auth_headers(client, username="readonly_owner")
    accountant_headers = auth_headers(client, username="readonly_accountant")
    before = _financial_state(db_session, shift.id)

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=accountant_headers,
    )
    assert report.status_code == 200, report.text
    assert report.json()["can_settle"] is False
    assert report.json()["can_approve"] is False
    assert report.json()["shifts"][0]["approval_status"] == "not_counted"

    forbidden_settle = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=accountant_headers,
    )
    assert forbidden_settle.status_code == 403, forbidden_settle.text
    assert _financial_state(db_session, shift.id) == before
    assert db_session.query(CashSettlementAudit).count() == 0
    assert db_session.query(ActivityLog).filter_by(
        entity_type="pos_shift", entity_id=str(shift.id)
    ).count() == 0

    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 500},
        headers=owner_headers,
    )
    assert settled.status_code == 200, settled.text
    after_settle = _financial_state(db_session, shift.id)
    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=accountant_headers,
    )
    assert report.status_code == 200, report.text
    assert report.json()["can_settle"] is False
    assert report.json()["can_approve"] is False
    assert report.json()["shifts"][0]["approval_status"] == "pending"

    forbidden_approval = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
        json={"review_note": "accountant must remain read-only"},
        headers=accountant_headers,
    )
    assert forbidden_approval.status_code == 403, forbidden_approval.text
    assert _financial_state(db_session, shift.id) == after_settle
    assert db_session.query(CashSettlementAudit).filter_by(
        shift_id=shift.id, action="settled"
    ).count() == 1
    assert db_session.query(CashSettlementAudit).filter_by(
        shift_id=shift.id, action="approved"
    ).count() == 0
    assert db_session.query(ActivityLog).filter_by(
        action="cash_settlement_approved", entity_id=str(shift.id)
    ).count() == 0


def test_approval_rejects_open_uncounted_and_missing_shifts(client, db_session):
    owner = make_user(db_session, username="guard_owner", role="owner")
    headers = auth_headers(client, username="guard_owner")
    open_shift = _seed_shift(db_session, owner.id, status="open")
    open_shift.expected_closing_cash = Decimal("500")
    db_session.commit()
    uncounted = _seed_closed_shift(db_session, owner.id)

    for shift_id in (open_shift.id, uncounted.id):
        response = client.post(
            f"/api/v1/pos-shifts/{shift_id}/settlement/approve",
            json={"review_note": "must not be accepted"},
            headers=headers,
        )
        assert response.status_code == 400, response.text

    missing = client.post(
        "/api/v1/pos-shifts/999999/settlement/approve",
        json={"review_note": "missing shift"},
        headers=headers,
    )
    assert missing.status_code == 404, missing.text
    assert db_session.query(CashSettlementAudit).count() == 0
    assert db_session.query(ActivityLog).filter_by(
        action="cash_settlement_approved"
    ).count() == 0


@pytest.mark.parametrize("counted_cash", ["499.99", "500.01"])
def test_approval_allows_exact_one_cent_variance_without_note(
    client, db_session, counted_cash
):
    manager = make_user(db_session, username=f"cent_manager_{counted_cash}", role="manager")
    shift = _seed_closed_shift(db_session, manager.id)
    headers = auth_headers(client, username=f"cent_manager_{counted_cash}")
    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": counted_cash},
        headers=headers,
    )
    assert settled.status_code == 200, settled.text
    assert settled.json()["is_settled"] is True
    assert settled.json()["correction_transaction_id"] is None

    # Separation of duties: the manager who counted cannot approve it.
    make_user(db_session, username=f"cent_approver_{counted_cash}", role="owner")
    approved = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
        json={},
        headers=auth_headers(client, username=f"cent_approver_{counted_cash}"),
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["approval_audit"]["note"] is None
    assert abs(Decimal(approved.json()["approval_audit"]["variance"])) == Decimal("0.01")


def test_competing_approvals_leave_a_single_current_approval(client, db_session):
    """Two approvers race the same settlement (event-log semantics).

    Duplicate approval *events* are prevented by the shift row lock where
    the dialect honours it (PostgreSQL); SQLite serializes writers without
    FOR UPDATE, so the invariant asserted here is the cycle derivation:
    the report shows exactly one current approval and any further approve
    is a 409.
    """
    owner = make_user(db_session, username="race_owner", role="owner")
    make_user(db_session, username="race_manager_a", role="manager")
    make_user(db_session, username="race_manager_b", role="manager")
    shift = _seed_closed_shift(db_session, owner.id)
    settled = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 480, "settlement_note": "counted", "variance_reason": "cash_missing"},
        headers=auth_headers(client, username="race_owner"),
    )
    assert settled.status_code == 200, settled.text

    headers_a = auth_headers(client, username="race_manager_a")
    headers_b = auth_headers(client, username="race_manager_b")
    barrier = Barrier(2)

    def approve(headers):
        barrier.wait(timeout=10)
        return client.post(
            f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
            json={"review_note": "verified"},
            headers=headers,
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(approve, headers_a), pool.submit(approve, headers_b)]
        statuses = sorted(future.result() for future in futures)
    assert statuses[0] == 200, statuses

    report = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers_a,
    ).json()
    row = report["shifts"][0]
    assert row["approval_status"] == "approved"
    assert row["approval_audit"]["created_by_username"] in {
        "race_manager_a",
        "race_manager_b",
    }

    duplicate = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settlement/approve",
        json={"review_note": "must not create another approval"},
        headers=headers_b,
    )
    assert duplicate.status_code == 409, duplicate.text


def test_cash_settlement_movements_use_one_joined_query(db_session):
    from app.api.v1.endpoints.pos_shifts import get_cash_settlement

    owner = make_user(db_session, username="query_owner", role="owner")
    shifts = [
        _seed_closed_shift(
            db_session,
            owner.id,
            actual=500,
            opened_hour=9 + index * 2,
            closed_hour=11 + index * 2,
        )
        for index in range(4)
    ]
    for index, shift in enumerate(shifts):
        opened_at = _salon_today_at(9 + index * 2)
        db_session.add_all(
            [
                CashTransaction(
                    transaction_no=f"QUERY-IN-{index}",
                    direction="in",
                    type="opening_balance",
                    amount=Decimal("200"),
                    payment_method="cash",
                    transaction_date=opened_at + timedelta(minutes=15),
                ),
                CashTransaction(
                    transaction_no=f"QUERY-OUT-{index}",
                    direction="out",
                    type="expense_payment",
                    amount=Decimal(str(10 + index)),
                    payment_method="cash",
                    transaction_date=opened_at + timedelta(hours=1, minutes=45),
                ),
                CashTransaction(
                    transaction_no=f"QUERY-VOID-{index}",
                    direction="in",
                    type="manual_deposit",
                    amount=Decimal("999"),
                    payment_method="cash",
                    is_voided=True,
                    transaction_date=opened_at + timedelta(minutes=20),
                ),
                CashTransaction(
                    transaction_no=f"QUERY-OUTSIDE-{index}",
                    direction="in",
                    type="manual_deposit",
                    amount=Decimal("999"),
                    payment_method="cash",
                    transaction_date=_salon_today_at(8),
                ),
            ]
        )
    db_session.commit()
    db_session.refresh(owner)

    statements = []

    def capture_statement(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    engine = db_session.get_bind()
    event.listen(engine, "before_cursor_execute", capture_statement)
    try:
        report = get_cash_settlement(
            date_str=SALON_TODAY.isoformat(), db=db_session, current_user=owner
        )
    finally:
        event.remove(engine, "before_cursor_execute", capture_statement)

    cash_queries = [
        statement
        for statement in statements
        if statement.lstrip().upper().startswith("SELECT")
        and "cash_transactions" in statement.lower()
    ]
    assert len(cash_queries) == 1, (
        "movement loading must remain one query for all shifts; saw "
        f"{len(cash_queries)}: {statements}"
    )
    assert "join cash_transactions" in " ".join(cash_queries[0].lower().split())
    assert report.summary.shift_count == 4
    movement_counts = [len(row.movements) for row in report.shifts]
    assert movement_counts == [2, 2, 2, 2], movement_counts
    assert sum(movement_counts) == 8

def test_settle_shift_rejects_invalid_denominations(client, db_session):
    """Denomination validation: reject bad keys/precision and totals that don't match counted cash."""
    from app.models.user import User

    headers = _owner_headers(client, db_session)
    owner = db_session.query(User).filter(User.username == "owner1").first()
    shift = PosShift(
        user_id=owner.id,
        status="closed",
        opened_at=_salon_today_at(9),
        closed_at=_salon_today_at(18),
        opening_cash=Decimal("100"),
        expected_closing_cash=Decimal("300"),
        total_sales=Decimal("200"),
    )
    db_session.add(shift)
    db_session.commit()

    # over-precise denomination key
    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 300, "denominations_json": '{"0.333": 1}'},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text

    # negative denomination key
    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 300, "denominations_json": '{"-50": 1}'},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text

    # non-integer / negative count
    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 300, "denominations_json": '{"100": -1}'},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text

    # total mismatch
    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 300, "denominations_json": '{"100": 2}'},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text
    assert "لا يطابق" in resp.text

    # valid denominations matching counted cash
    resp = client.post(
        f"/api/v1/pos-shifts/{shift.id}/settle",
        json={"counted_cash": 300, "denominations_json": '{"200": 1, "100": 1}'},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["is_settled"] is True
