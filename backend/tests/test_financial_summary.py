"""The financial reports page's money, from one scope.

These tests pin the vocabulary the page, the exports and the scheduled report
must share: no draft, no voided invoice, no unapproved expense, and a window
that is measured on the *salon's* calendar days.
"""

from datetime import timedelta
from decimal import Decimal

from sqlalchemy import func

from app.core.clock import salon_day_bounds_utc, utc_now_naive
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.services.financial_summary import (
    EXPENSE_MOVED,
    as_day,
    build_financial_summary,
    expense_scope,
    invoice_scope,
    previous_window,
    window_days,
)
from tests.helpers import auth_headers, make_user
from tests.test_dashboard import _seed_customer, _seed_invoice


def _owner_headers(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, username="owner1")


def _seed_expense(
    db_session,
    *,
    amount=100,
    category="إيجار",
    status=EXPENSE_MOVED,
    business_date=None,
    expense_date=None,
):
    expense = Expense(
        title="مصروف",
        amount=Decimal(str(amount)),
        category=category,
        status=status,
        business_date=business_date,
        expense_date=expense_date,
        payment_method="cash",
    )
    db_session.add(expense)
    db_session.commit()
    db_session.refresh(expense)
    return expense


def test_window_days_defaults_to_last_30_days():
    start, end = window_days(None, None)
    assert (end - start).days == 29


def test_window_days_swaps_a_backwards_range():
    start, end = window_days("2026-03-10", "2026-03-01")
    assert start.isoformat() == "2026-03-01"
    assert end.isoformat() == "2026-03-10"


def test_as_day_parses_request_dates():
    assert as_day("2026-11-05") is not None
    assert as_day("2026-11-05").isoformat() == "2026-11-05"
    assert as_day("garbage") is None
    assert as_day(None) is None


def test_previous_window_is_the_same_length():
    start, end = window_days("2026-11-01", "2026-11-30")
    prev_start, prev_end = previous_window(start, end)
    assert (prev_end - prev_start).days == (end - start).days
    assert prev_end.isoformat() == "2026-10-31"
    assert prev_start.isoformat() == "2026-10-02"


def test_invoice_scope_excludes_drafts_and_voids(db_session):
    customer = _seed_customer(db_session, phone="01000000001")
    live = _seed_invoice(db_session, customer.customer_id, 100, "INV-SCOPE-1")
    draft = _seed_invoice(db_session, customer.customer_id, 900, "INV-SCOPE-2", is_draft=True)
    voided = _seed_invoice(db_session, customer.customer_id, 700, "INV-SCOPE-3")
    voided.is_closed = True
    db_session.commit()

    amount, count = invoice_scope(
        db_session.query(
            func.coalesce(func.sum(Invoice.total_amount), 0),
            func.count(Invoice.id),
        ),
        None,
        None,
    ).one()

    assert int(count) == 1
    assert float(amount) == float(live.total_amount)
    assert draft.id != live.id and voided.id != live.id


def test_expense_scope_defaults_to_moved_money(db_session):
    _seed_expense(db_session, amount=100)
    _seed_expense(db_session, amount=50, status="pending_audit")
    _seed_expense(db_session, amount=70, status="rejected")

    amount = expense_scope(
        db_session.query(func.sum(Expense.amount)),
        None,
        None,
        status=EXPENSE_MOVED,
    ).scalar()
    assert float(amount) == 100


def test_expense_scope_falls_back_to_the_moment_when_business_date_is_null(db_session):
    """A row written before the backfill must not vanish from the totals."""
    tenant = Expense(
        title="قديم",
        amount=Decimal("60"),
        category="إيجار",
        status=EXPENSE_MOVED,
        business_date=None,
        expense_date=utc_now_naive(),
    )
    db_session.add(tenant)
    db_session.commit()

    start, end = window_days(None, None)
    amount = expense_scope(
        db_session.query(func.sum(Expense.amount)),
        start,
        end,
    ).scalar()
    assert float(amount) == 60


def test_summary_totals_agree_with_the_scopes(client, db_session):
    customer = _seed_customer(db_session, phone="01000000002")
    _seed_invoice(db_session, customer.customer_id, 200, "INV-SUM-1")
    voided = _seed_invoice(db_session, customer.customer_id, 999, "INV-SUM-2")
    voided.is_closed = True
    _seed_invoice(db_session, customer.customer_id, 999, "INV-SUM-3", is_draft=True)
    _seed_expense(db_session, amount=30)
    _seed_expense(db_session, amount=20, status="pending_audit")
    db_session.commit()

    start, end = window_days(None, None)
    summary = build_financial_summary(db_session, start, end)

    assert summary["totals"]["revenue"] == 200
    assert summary["totals"]["invoice_count"] == 1
    assert summary["totals"]["expenses"] == 30
    assert summary["totals"]["expense_count"] == 1
    assert summary["totals"]["net"] == 170
    assert summary["totals"]["margin"] == 85.0
    assert summary["totals"]["avg_ticket"] == 200
    assert len(summary["series"]) == 30
    assert summary["best_day"]["revenue"] == 200
    assert summary["growth"]["revenue"] is None  # no baseline period


def test_summary_growth_compares_the_previous_window(db_session):
    customer = _seed_customer(db_session, phone="01000000003")
    live = _seed_invoice(db_session, customer.customer_id, 300, "INV-GROW-1")

    today = window_days(None, None)[1]
    yesterday = today - timedelta(days=1)
    start, end = window_days(yesterday, today)
    prev_start, prev_end = previous_window(start, end)

    older = Invoice(
        invoice_no="INV-GROW-0",
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal("100"),
        total_amount=Decimal("100"),
        created_at=salon_day_bounds_utc(prev_start)[0] + timedelta(hours=12),
    )
    db_session.add(older)
    db_session.commit()

    summary = build_financial_summary(db_session, start, end)
    assert summary["totals"]["revenue"] == 300
    assert summary["previous"]["from"] == prev_start.isoformat()
    assert summary["previous_totals"]["revenue"] == 100
    assert summary["growth"]["revenue"] == 200.0


def test_financial_summary_endpoint(client, db_session):
    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session, phone="01000000004")
    _seed_invoice(db_session, customer.customer_id, 150, "INV-ENDPOINT-1")
    voided = _seed_invoice(db_session, customer.customer_id, 400, "INV-ENDPOINT-2")
    voided.is_closed = True
    _seed_expense(db_session, amount=50, category="صيانة")
    db_session.commit()

    start, end = window_days(None, None)
    resp = client.get(
        "/api/v1/reports/financial-summary",
        params={"from_date": start.isoformat(), "to_date": end.isoformat()},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["totals"]["revenue"] == 150
    assert body["totals"]["invoice_count"] == 1
    assert body["totals"]["expenses"] == 50
    assert body["range"]["from"] == start.isoformat()
    assert len(body["series"]) == 30
    assert body["categories"][0]["name"] == "صيانة"
    assert body["categories"][0]["label_ar"]


def test_financial_summary_requires_a_finance_role(client, db_session):
    make_user(db_session, username="cashier1", role="cashier")
    resp = client.get(
        "/api/v1/reports/financial-summary", headers=auth_headers(client)
    )
    assert resp.status_code == 403


def test_revenue_export_counts_the_same_money_as_the_page(db_session):
    """The PDF/Excel must not resurrect drafts, voids or pending expenses."""
    from app.api.v1.endpoints.exports import _revenue_rows

    today = window_days(None, None)[1]
    customer = _seed_customer(db_session, phone="01000000009")
    _seed_invoice(db_session, customer.customer_id, 200, "INV-EXP-1")
    voided = _seed_invoice(db_session, customer.customer_id, 999, "INV-EXP-2")
    voided.is_closed = True
    _seed_invoice(db_session, customer.customer_id, 777, "INV-EXP-3", is_draft=True)
    _seed_expense(db_session, amount=30, business_date=today)
    _seed_expense(db_session, amount=50, status="pending_audit", business_date=today)
    db_session.commit()

    rows, _ = _revenue_rows(db_session, period=None, start_date=today, end_date=today)
    row = next(r for r in rows if r[0] == today.isoformat())
    assert row[1] == 200  # revenue: live invoices only
    assert row[2] == 30   # expenses: approved only
    assert row[4] == 1    # one real invoice


def test_oversized_financial_export_is_rejected_not_truncated():
    """A huge window must ask for a smaller range, not ship a partial file."""
    import pytest
    from fastapi import HTTPException

    from app.api.v1.endpoints.exports import FINANCIAL_EXPORT_MAX_ROWS, _guard_export_size

    _guard_export_size(["row"] * FINANCIAL_EXPORT_MAX_ROWS, "تقرير")
    with pytest.raises(HTTPException) as caught:
        _guard_export_size(["row"] * (FINANCIAL_EXPORT_MAX_ROWS + 1), "تقرير")
    assert caught.value.status_code == 422
    assert "النطاق" in caught.value.detail
