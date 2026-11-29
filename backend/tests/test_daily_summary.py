from datetime import date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import create_engine, inspect

from app.core.clock import salon_now
from app.core.invoice_totals import recompute_invoice_totals
from app.db.base_class import Base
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
        is_closed=True,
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
    assert body["summary"]["shortage_count"] == 1
    assert float(body["summary"]["total_variance"]) == 20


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
        actual_closing_cash=Decimal("400"),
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

    # Settlement endpoint now shows settled with zero variance.
    resp = client.get(
        "/api/v1/pos-shifts/cash-settlement",
        params={"date_str": SALON_TODAY.isoformat()},
        headers=headers,
    )
    body = resp.json()
    assert body["shifts"][0]["is_settled"] is True
    assert float(body["shifts"][0]["variance"]) == 0
    assert body["summary"]["shortage_count"] == 0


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
        actual_closing_cash=Decimal("400"),
        total_sales=Decimal("300"),
        invoice_count=1,
    )
    db_session.add(shift)
    db_session.commit()
    shift_id = shift.id

    resp = client.post(
        f"/api/v1/pos-shifts/{shift_id}/settle",
        json={"counted_cash": 400, "settlement_note": "shortage"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    result = resp.json()
    assert float(result["actual_closing_cash"]) == 400
    assert float(result["variance"]) == 100
    assert result["is_settled"] is False
    assert result["correction_transaction_id"] is not None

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
