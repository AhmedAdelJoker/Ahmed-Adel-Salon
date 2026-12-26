"""The financial reports page's money, from one scope.

These tests pin the vocabulary the page, the exports and the scheduled report
must share: no draft, no voided invoice, no unapproved expense, and a window
that is measured on the *salon's* calendar days.
"""

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func

from app.core.clock import salon_day_bounds_utc, utc_now_naive
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.invoice_payment import InvoicePayment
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
    voided.is_voided = True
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
    voided.is_voided = True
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
    voided.is_voided = True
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
    voided.is_voided = True
    _seed_invoice(db_session, customer.customer_id, 777, "INV-EXP-3", is_draft=True)
    _seed_expense(db_session, amount=30, business_date=today)
    _seed_expense(db_session, amount=50, status="pending_audit", business_date=today)
    db_session.commit()

    rows, _ = _revenue_rows(db_session, period=None, start_date=today, end_date=today)
    row = next(r for r in rows if r[0] == today.isoformat())
    assert row[1] == 200  # revenue: live invoices only
    assert row[2] == 30   # expenses: approved only
    assert row[4] == 1    # one real invoice


def _seed_decomposed_invoice(db_session, customer_id, *, invoice_no, total, tax=0, service=0, discount=0, subtotal=None, method="cash"):
    from app.core.clock import utc_now_naive

    invoice = Invoice(
        invoice_no=invoice_no,
        customer_id=customer_id,
        payment_method=method,
        subtotal_amount=Decimal(str(subtotal if subtotal is not None else total)),
        discount_amount=Decimal(str(discount)),
        tax_amount=Decimal(str(tax)),
        service_charge_amount=Decimal(str(service)),
        total_amount=Decimal(str(total)),
        created_at=utc_now_naive(),
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def test_summary_decomposes_vat_and_discloses_pending_expenses(db_session):
    """VAT is a liability, not revenue: margin runs on ex-VAT earnings,
    and pending expenses are disclosed beside — never inside — the total."""
    customer = _seed_customer(db_session, phone="01000000021")
    # 900 taxable + 126 VAT (14%) = 1026 charged; subtotal 1000 − 100 discount.
    _seed_decomposed_invoice(
        db_session, customer.customer_id, invoice_no="INV-VAT-1",
        total=1026, tax=126, discount=100, subtotal=1000,
    )
    _seed_expense(db_session, amount=90)
    _seed_expense(db_session, amount=40, status="pending_audit")
    db_session.commit()

    start, end = window_days(None, None)
    summary = build_financial_summary(db_session, start, end)
    totals = summary["totals"]

    assert totals["revenue"] == 1026          # legacy: charged incl. VAT
    assert totals["gross_sales"] == 1000
    assert totals["discounts"] == 100
    assert totals["tax_amount"] == 126
    assert totals["net_revenue"] == 900       # earned, ex-VAT
    assert totals["operating_net"] == 810     # 900 − 90 approved
    assert totals["margin"] == 90.0           # 810 / 900, not / 1026
    assert totals["expenses"] == 90
    assert totals["pending_expenses"] == 40
    assert totals["pending_expense_count"] == 1
    assert summary["quality"]["active_days"] >= 1


def test_payment_breakdown_splits_and_falls_back(db_session):
    """A split sale lands in cash *and* card (shift-settlement truth);
    an invoice without payment rows falls back to its own method/total."""
    customer = _seed_customer(db_session, phone="01000000022")
    split = _seed_decomposed_invoice(
        db_session, customer.customer_id, invoice_no="INV-SPLIT-1",
        total=800, method="split",
    )
    db_session.add_all([
        InvoicePayment(invoice_id=split.id, payment_method="cash", amount=Decimal("500")),
        InvoicePayment(invoice_id=split.id, payment_method="bank_card", amount=Decimal("300")),
    ])
    _seed_decomposed_invoice(
        db_session, customer.customer_id, invoice_no="INV-NOPAY-1",
        total=200, method="wallet",
    )
    db_session.commit()

    start, end = window_days(None, None)
    summary = build_financial_summary(db_session, start, end)
    by_method = {row["method"]: row for row in summary["payments"]}

    assert by_method["cash"]["amount"] == 500
    assert by_method["card"]["amount"] == 300   # bank_card folded to card
    assert by_method["wallet"]["amount"] == 200  # fallback bucket
    assert summary["totals"]["collected"] == 1000
    assert summary["totals"]["outstanding"] == 0
    assert summary["totals"]["collection_rate"] == 100.0


def test_unpaid_invoice_rows_stay_outstanding(db_session):
    """Payment rows below the invoice total leave a real outstanding sum."""
    customer = _seed_customer(db_session, phone="01000000023")
    invoice = _seed_decomposed_invoice(
        db_session, customer.customer_id, invoice_no="INV-PART-1",
        total=1000, method="cash",
    )
    db_session.add(
        InvoicePayment(invoice_id=invoice.id, payment_method="cash", amount=Decimal("400"))
    )
    db_session.commit()

    start, end = window_days(None, None)
    summary = build_financial_summary(db_session, start, end)

    assert summary["totals"]["collected"] == 400
    assert summary["totals"]["outstanding"] == 600
    assert summary["totals"]["collection_rate"] == 40.0


def test_financial_forecast_endpoint_returns_months_and_projection(client, db_session):
    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session, phone="01000000024")
    _seed_invoice(db_session, customer.customer_id, 500, "INV-FCST-1")
    _seed_expense(db_session, amount=120)
    db_session.commit()

    resp = client.get("/api/v1/reports/financial-forecast?months=6", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert len(body["months"]) == 6
    assert body["months"][-1]["net_revenue"] == 500
    assert body["months"][-1]["operating_net"] == 380
    assert body["basis_days"] == 30
    assert body["projection_30d"]["low"] <= body["projection_30d"]["proj_operating_net"] <= body["projection_30d"]["high"]


def _drill_headers(client, db_session):
    make_user(db_session, username="drillowner", role="owner")
    return auth_headers(client, username="drillowner")


def test_drilldown_day_uses_business_date_and_excludes_drafts(client, db_session):
    """Panel rows must reconcile with the headline scope: no drafts,
    expenses keyed by business_date (not the write moment)."""
    headers = _drill_headers(client, db_session)
    customer = _seed_customer(db_session, phone="01000000051")
    today = window_days(None, None)[1]
    _seed_invoice(db_session, customer.customer_id, 200, "INV-DRILL-1")
    _seed_invoice(db_session, customer.customer_id, 999, "INV-DRILL-2", is_draft=True)
    _seed_expense(db_session, amount=30, business_date=today)
    _seed_expense(db_session, amount=25, status="pending_audit", business_date=today)
    db_session.commit()

    resp = client.get(
        "/api/v1/reports/financial-drilldown",
        params={"kind": "day", "day": today.isoformat()},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["invoices"]["total"] == 1  # draft excluded
    assert body["invoices"]["items"][0]["total_amount"] == 200
    assert body["expenses"]["total"] == 1  # pending excluded
    assert body["expenses"]["items"][0]["amount"] == 30


def test_drilldown_payment_follows_split_rows_and_fallback(client, db_session):
    headers = _drill_headers(client, db_session)
    customer = _seed_customer(db_session, phone="01000000052")
    split = _seed_decomposed_invoice(
        db_session, customer.customer_id, invoice_no="INV-DRILL-SPLIT",
        total=800, method="split",
    )
    db_session.add_all([
        InvoicePayment(invoice_id=split.id, payment_method="cash", amount=Decimal("500")),
        InvoicePayment(invoice_id=split.id, payment_method="bank_card", amount=Decimal("300")),
    ])
    _seed_decomposed_invoice(
        db_session, customer.customer_id, invoice_no="INV-DRILL-WALLET",
        total=200, method="wallet",
    )
    db_session.commit()

    start, end = window_days(None, None)
    base = {"kind": "payment", "from_date": start.isoformat(), "to_date": end.isoformat()}

    cash = client.get("/api/v1/reports/financial-drilldown", params={**base, "method": "cash"}, headers=headers)
    card = client.get("/api/v1/reports/financial-drilldown", params={**base, "method": "card"}, headers=headers)
    wallet = client.get("/api/v1/reports/financial-drilldown", params={**base, "method": "wallet"}, headers=headers)
    assert cash.status_code == card.status_code == wallet.status_code == 200
    assert cash.json()["invoices"]["total"] == 1       # the split invoice
    assert card.json()["invoices"]["total"] == 1       # bank_card folds to card
    assert wallet.json()["invoices"]["total"] == 1     # fallback invoice


def test_drilldown_category_filters_raw_category_and_paginates(client, db_session):
    headers = _drill_headers(client, db_session)
    today = window_days(None, None)[1]
    _seed_expense(db_session, amount=10, category="إيجار", business_date=today)
    _seed_expense(db_session, amount=20, category="إيجار", business_date=today)
    _seed_expense(db_session, amount=99, category="صيانة", business_date=today)
    db_session.commit()

    start, end = window_days(None, None)
    resp = client.get(
        "/api/v1/reports/financial-drilldown",
        params={
            "kind": "category", "from_date": start.isoformat(), "to_date": end.isoformat(),
            "category": "إيجار", "limit": 1, "skip": 1,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["expenses"]["total"] == 2
    assert len(body["expenses"]["items"]) == 1  # second page of one


def test_drilldown_rejects_unknown_kind(client, db_session):
    headers = _drill_headers(client, db_session)
    resp = client.get("/api/v1/reports/financial-drilldown", params={"kind": "nope"}, headers=headers)
    assert resp.status_code == 422


def test_summary_last_year_compare_uses_same_dates(db_session):
    """YoY basis: same calendar dates a year earlier, Feb 29 clamped."""
    from app.services.financial_summary import previous_window

    assert previous_window(date(2026, 12, 1), date(2026, 12, 12), "lastYear") == (
        date(2025, 12, 1),
        date(2025, 12, 12),
    )
    assert previous_window(date(2028, 2, 29), date(2028, 2, 29), "lastYear") == (
        date(2027, 2, 28),
        date(2027, 2, 28),
    )

    customer = _seed_customer(db_session, phone="01000000061")
    current = Invoice(
        invoice_no="INV-YOY-NOW", customer_id=customer.customer_id, payment_method="cash",
        subtotal_amount=Decimal("300"), total_amount=Decimal("300"),
        created_at=salon_day_bounds_utc(date(2026, 12, 5))[0] + timedelta(hours=12),
    )
    older = Invoice(
        invoice_no="INV-YOY-OLD", customer_id=customer.customer_id, payment_method="cash",
        subtotal_amount=Decimal("100"), total_amount=Decimal("100"),
        created_at=salon_day_bounds_utc(date(2025, 12, 5))[0] + timedelta(hours=12),
    )
    db_session.add_all([current, older])
    db_session.commit()

    summary = build_financial_summary(
        db_session, date(2026, 12, 1), date(2026, 12, 12), compare="lastYear"
    )
    assert summary["compare_mode"] == "lastYear"
    assert summary["previous"] == {"from": "2025-12-01", "to": "2025-12-12"}
    assert summary["previous_totals"]["revenue"] == 100
    assert summary["growth"]["revenue"] == 200.0

    # Legacy boolean spellings still work (older clients send compare=false).
    raw = build_financial_summary(
        db_session, date(2026, 12, 1), date(2026, 12, 12), compare=False
    )
    assert raw["compare_mode"] is None
    assert raw["previous"] is None


def test_financial_saved_view_round_trip_and_role_gate(client, db_session):
    """Saved financial views: owner CRUD works, cashier kind is forbidden."""
    headers = _owner_headers(client, db_session)
    payload = {"tab": "cashflow", "from": "2026-12-01", "to": "2026-12-31", "preset": "month"}

    created = client.post(
        "/api/v1/saved-views",
        json={"kind": "financial_report", "name": "ديسمبر", "payload": payload},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    view_id = created.json()["id"]

    listed = client.get("/api/v1/saved-views", params={"kind": "financial_report"}, headers=headers)
    assert listed.status_code == 200, listed.text
    rows = listed.json()
    assert len(rows) == 1
    assert rows[0]["name"] == "ديسمبر"
    assert rows[0]["payload"]["tab"] == "cashflow"
    assert rows[0]["payload"]["from"] == "2026-12-01"

    deleted = client.delete(f"/api/v1/saved-views/{view_id}", headers=headers)
    assert deleted.status_code == 204
    listed_after = client.get("/api/v1/saved-views", params={"kind": "financial_report"}, headers=headers)
    assert listed_after.json() == []

    make_user(db_session, username="cashier2", role="cashier")
    cashier_headers = auth_headers(client, username="cashier2")
    forbidden = client.get(
        "/api/v1/saved-views", params={"kind": "financial_report"}, headers=cashier_headers
    )
    assert forbidden.status_code == 403


def test_rollup_compute_separates_legacy_and_financial_expense_defs(db_session):
    """expenses_total keeps approved+recorded (daily-summary legacy);
    expenses_approved is approved-only via the financial scope."""
    from app.services.daily_rollup import refresh_daily_rollup

    day = window_days(None, None)[1] - timedelta(days=2)
    _seed_expense(db_session, amount=30, business_date=day)
    _seed_expense(db_session, amount=70, status="recorded", business_date=day)
    db_session.commit()

    row = refresh_daily_rollup(db_session, day)
    assert row.expenses_total == 100
    assert row.expenses_approved == 30


def test_daily_series_serves_closed_days_from_rollups(db_session):
    """Sentinel rollup values prove the closed-day fast path is taken;
    NULL financial rows are recomputed instead of trusted."""
    from app.models.daily_rollup import DailyRollup
    from app.services.financial_summary import daily_series

    start, end = window_days(None, None)
    sentinel_day = end - timedelta(days=3)
    db_session.add(
        DailyRollup(
            rollup_date=sentinel_day,
            total_sales=Decimal("555"),
            expenses_approved=Decimal("777"),
        )
    )
    stale_day = end - timedelta(days=5)
    db_session.add(
        DailyRollup(
            rollup_date=stale_day,
            total_sales=Decimal("999"),  # wrong on purpose: must be recomputed
            expenses_approved=None,
        )
    )
    customer = _seed_customer(db_session, phone="01000000071")
    db_session.add(
        Invoice(
            invoice_no="INV-ROLL-1",
            customer_id=customer.customer_id,
            payment_method="cash",
            subtotal_amount=Decimal("200"),
            total_amount=Decimal("200"),
            created_at=salon_day_bounds_utc(stale_day)[0] + timedelta(hours=12),
        )
    )
    _seed_expense(db_session, amount=40, business_date=stale_day)
    db_session.commit()

    series = {p["date"]: p for p in daily_series(db_session, start, end)}
    assert series[sentinel_day.isoformat()]["revenue"] == 555
    assert series[sentinel_day.isoformat()]["expenses"] == 777
    assert series[stale_day.isoformat()]["revenue"] == 200
    assert series[stale_day.isoformat()]["expenses"] == 40


def test_daily_series_sums_back_to_the_totals(db_session):
    """Invariant both aggregation paths (SQL GROUP BY / Python buckets)
    must hold: the chart's points add up to the headline totals."""
    customer = _seed_customer(db_session, phone="01000000041")
    _seed_invoice(db_session, customer.customer_id, 250, "INV-SERIES-1")
    _seed_invoice(db_session, customer.customer_id, 150, "INV-SERIES-2")
    _seed_expense(db_session, amount=60)
    _seed_expense(db_session, amount=25, status="pending_audit")
    db_session.commit()

    start, end = window_days(None, None)
    summary = build_financial_summary(db_session, start, end)

    assert sum(point["revenue"] for point in summary["series"]) == summary["totals"]["revenue"]
    assert sum(point["expenses"] for point in summary["series"]) == summary["totals"]["expenses"]
    assert sum(point["net"] for point in summary["series"]) == summary["totals"]["net"]


def test_financial_bundle_zip_contains_the_report_set(client, db_session):
    """One download, same money: the bundle zips the single-report builders."""
    import io
    import zipfile

    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session, phone="01000000031")
    _seed_invoice(db_session, customer.customer_id, 300, "INV-BUNDLE-1")
    _seed_expense(db_session, amount=45, business_date=window_days(None, None)[1])
    db_session.commit()

    start, end = window_days(None, None)
    resp = client.get(
        "/api/v1/exports/reports/bundle/zip",
        params={"start_date": start.isoformat(), "end_date": end.isoformat()},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-disposition"].endswith(".zip\"")
    names = zipfile.ZipFile(io.BytesIO(resp.content)).namelist()
    assert names == [
        "strategic_growth_report.pdf",
        "daily_operations_report.pdf",
        "revenue_report.xlsx",
        "best_products_report.xlsx",
        "expenses_report.xlsx",
    ]


def test_financial_bundle_zip_omits_strategic_for_managers(client, db_session):
    """Strategic growth is owner/admin-only upstream; the bundle keeps that gate."""
    import io
    import zipfile

    make_user(db_session, username="mgr1", role="manager")
    headers = auth_headers(client, username="mgr1")
    customer = _seed_customer(db_session, phone="01000000032")
    _seed_invoice(db_session, customer.customer_id, 120, "INV-BUNDLE-2")
    db_session.commit()

    start, end = window_days(None, None)
    resp = client.get(
        "/api/v1/exports/reports/bundle/zip",
        params={"start_date": start.isoformat(), "end_date": end.isoformat()},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    names = zipfile.ZipFile(io.BytesIO(resp.content)).namelist()
    assert "strategic_growth_report.pdf" not in names
    assert len(names) == 4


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
