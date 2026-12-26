"""Phase-1 report performance: SQL aggregation, batch shift totals,
TTL report cache + ETag, and the report-shaped indexes."""

import time
from datetime import datetime, timedelta
from decimal import Decimal

from app.db.base_class import Base
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.pos_shift import PosShift
from app.models.product import Product
from app.models.service import Service
from app.services import report_cache
from app.services.pos_shift_service import shift_window_totals, shift_window_totals_batch
from tests.helpers import auth_headers, make_user, manager_approval_token
from tests.test_employee_performance import (
    _date_range,
    _owner_headers,
    _seed_customer,
    _seed_employee,
    _seed_invoice_with_item,
)


# ---------------------------------------------------------------------------
# Batched shift totals must be identical to the single-window arithmetic.
# ---------------------------------------------------------------------------

_SCALAR_KEYS = (
    "total_sales",
    "cash_sales",
    "card_sales",
    "split_sales",
    "discount_total",
    "invoice_count",
    "service_count",
    "product_count",
    "total_expenses",
    "cash_expenses",
    "expected_closing_cash",
)


def test_shift_window_totals_batch_matches_single(db_session):
    cashier = make_user(db_session, username="batch-cashier", role="cashier")
    customer = _seed_customer(db_session, phone="01009990001")
    shift = PosShift(user_id=cashier.id, status="open", opening_cash=Decimal("200"))
    db_session.add(shift)
    db_session.commit()
    db_session.refresh(shift)

    product = Product(name="Wax", sell_price=Decimal("50"))
    service = Service(name="Cut", price=Decimal("100"))
    db_session.add_all([product, service])
    db_session.commit()
    db_session.refresh(product)
    db_session.refresh(service)

    start = datetime(2026, 11, 10, 10)
    end = datetime(2026, 11, 10, 22)
    midday = datetime(2026, 11, 10, 12)

    linked = Invoice(
        invoice_no="INV-BATCH-1",
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal("330"),
        discount_amount=Decimal("30"),
        total_amount=Decimal("300"),
        created_by_user_id=cashier.id,
        shift_id=shift.id,
        created_at=midday,
    )
    fallback = Invoice(
        invoice_no="INV-BATCH-2",
        customer_id=customer.customer_id,
        payment_method="card",
        subtotal_amount=Decimal("100"),
        discount_amount=Decimal("0"),
        total_amount=Decimal("100"),
        created_by_user_id=cashier.id,
        shift_id=None,
        created_at=midday,
    )
    draft = Invoice(
        invoice_no="INV-BATCH-3",
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal("999"),
        total_amount=Decimal("999"),
        is_draft=True,
        created_by_user_id=cashier.id,
        shift_id=shift.id,
        created_at=midday,
    )
    db_session.add_all([linked, fallback, draft])
    db_session.commit()
    for inv in (linked, fallback, draft):
        db_session.refresh(inv)

    db_session.add_all(
        [
            InvoiceItem(
                invoice_id=linked.id, service_id=service.id, service_name="Cut", quantity=2,
                unit_price=Decimal("100"), total_price=Decimal("200"),
            ),
            InvoiceItem(
                invoice_id=linked.id, product_id=product.id, service_name="Wax",
                quantity=3, unit_price=Decimal("40"), total_price=Decimal("120"),
            ),
            InvoiceItem(
                invoice_id=fallback.id, service_id=service.id, service_name="Shave", quantity=1,
                unit_price=Decimal("100"), total_price=Decimal("100"),
            ),
        ]
    )
    db_session.add(
        Expense(
            title="Supplies",
            amount=Decimal("40"),
            category="supplies",
            status="approved",
            payment_method="cash",
            created_by_user_id=cashier.id,
            shift_id=shift.id,
            created_at=midday,
            expense_date=midday,
        )
    )
    db_session.commit()

    windows = [
        {"user_id": cashier.id, "start": start, "end": end, "shift_id": shift.id, "opening_cash": Decimal("200")},
        {"user_id": cashier.id, "start": start, "end": end, "shift_id": None, "opening_cash": Decimal("0")},
    ]
    batch = shift_window_totals_batch(db_session, windows)

    for window, got in zip(windows, batch):
        want = shift_window_totals(
            db_session,
            user_id=window["user_id"],
            start=window["start"],
            end=window["end"],
            opening_cash=window.get("opening_cash"),
            shift_id=window.get("shift_id"),
        )
        for key in _SCALAR_KEYS:
            assert Decimal(str(got[key])) == Decimal(str(want[key])), (key, got, want)

    # The linked window sees both invoices; the draft never counts.
    assert batch[0]["invoice_count"] == 2
    assert batch[0]["total_sales"] == Decimal("400")
    assert batch[0]["service_count"] == 3
    assert batch[0]["product_count"] == 3


# ---------------------------------------------------------------------------
# Report cache: TTL, clear, and endpoint behaviour (ETag / staleness window).
# ---------------------------------------------------------------------------

def test_report_cache_ttl_and_clear():
    report_cache.clear()
    report_cache.set("k", {"v": 1}, ttl_seconds=60)
    assert report_cache.get("k") == {"v": 1}
    report_cache.set("short", 2, ttl_seconds=0.01)
    time.sleep(0.03)
    assert report_cache.get("short") is None
    report_cache.clear()
    assert report_cache.get("k") is None


def test_operational_etag_round_trip(client, db_session):
    make_user(db_session, username="p1-etag-owner", role="owner")
    headers = auth_headers(client, username="p1-etag-owner")
    url = "/api/v1/reports/operational?from_date=2026-11-01&to_date=2026-11-30&compare=false"

    first = client.get(url, headers=headers)
    assert first.status_code == 200, first.text
    etag = first.headers.get("etag")
    assert etag, "operational report must carry an ETag"

    second = client.get(url, headers={**headers, "If-None-Match": etag})
    assert second.status_code == 304, second.text


def test_employee_performance_cache_invalidates_on_money_write(client, db_session):
    headers = _owner_headers(client, db_session)
    employee = _seed_employee(db_session)
    customer = _seed_customer(db_session, phone="01009990002")
    invoice, _item = _seed_invoice_with_item(
        db_session, employee.id, customer.customer_id, total=100, invoice_no="INV-P1-CACHE"
    )
    from_date, to_date = _date_range()
    params = {"from_date": from_date, "to_date": to_date}

    first = client.get("/api/v1/reports/employee-performance", params=params, headers=headers)
    assert first.status_code == 200, first.text
    assert first.json()["items"][0]["sales"] == 100.0

    # A committed money write invalidates the cached aggregation — the very
    # next read recomputes instead of serving the stale 100 for up to a TTL.
    invoice.total_amount = Decimal("250")
    db_session.commit()

    fresh = client.get("/api/v1/reports/employee-performance", params=params, headers=headers)
    assert fresh.json()["items"][0]["sales"] == 250.0


# ---------------------------------------------------------------------------
# Write-through invalidation: money commits clear the cache, others don't.
# ---------------------------------------------------------------------------

def test_money_commit_invalidates_cache_but_plain_commit_does_not(db_session):
    from app.models.user import User

    report_cache.set("probe", {"v": 1}, ttl_seconds=60)

    # A non-money write (user row) leaves the cache alone.
    db_session.add(User(username="cache-probe", hashed_password="x", role="cashier"))
    db_session.commit()
    assert report_cache.get("probe") == {"v": 1}

    # A money write (invoice row) clears it on commit.
    customer = _seed_customer(db_session, phone="01009990003")
    db_session.add(
        Invoice(
            invoice_no="INV-P1-INVALIDATE",
            customer_id=customer.customer_id,
            payment_method="cash",
            subtotal_amount=Decimal("10"),
            total_amount=Decimal("10"),
        )
    )
    db_session.commit()
    assert report_cache.get("probe") is None


def test_rolled_back_money_write_keeps_cache(db_session):
    customer = _seed_customer(db_session, phone="01009990004")
    report_cache.set("probe", {"v": 2}, ttl_seconds=60)
    db_session.add(
        Invoice(
            invoice_no="INV-P1-ROLLBACK",
            customer_id=customer.customer_id,
            payment_method="cash",
            subtotal_amount=Decimal("10"),
            total_amount=Decimal("10"),
        )
    )
    db_session.flush()
    db_session.rollback()
    assert report_cache.get("probe") == {"v": 2}


# ---------------------------------------------------------------------------
# Payroll statutory engine (owner-configured) + second-approver maker-checker.
# ---------------------------------------------------------------------------

def test_statutory_defaults_are_egyptian_2026_values():
    from app.services.financial_policy import sanitize_financial_rules

    defaults = sanitize_financial_rules({})
    # Law 7/2024 brackets (PwC Egypt individual, reviewed Aug 2026).
    assert [b["rate"] for b in defaults["incomeTaxBrackets"]] == [
        0,
        10,
        15,
        20,
        22.5,
        25,
        27.5,
    ]
    assert defaults["incomeTaxBrackets"][0]["upTo"] == 40000
    assert defaults["incomeTaxBrackets"][-1]["upTo"] is None
    assert defaults["incomeTaxAnnualExemption"] == 20000
    assert defaults["socialInsuranceEmployeeRate"] == 11
    assert defaults["socialInsuranceMonthlyCap"] == 16700
    assert defaults["socialInsuranceMonthlyMin"] == 2700
    # Engine stays OFF until the owner enables it after accountant review.
    assert defaults["payrollTaxEnabled"] is False


def test_payroll_tax_engine_applies_configured_brackets(db_session):
    from app.services.financial_policy import save_financial_policy
    from app.services.payroll_service import calculate_expected_net_salary

    employee = _seed_employee(db_session, "Taxed Barber")
    employee.base_salary = Decimal("20000")
    db_session.commit()

    # Disabled by default: no statutory deduction is invented.
    calc = calculate_expected_net_salary(db_session, employee.id, 11, 2026)
    assert calc["social_insurance_amount"] == Decimal("0.00")
    assert calc["income_tax_amount"] == Decimal("0.00")
    assert calc["net_salary"] == Decimal("20000.00")

    save_financial_policy(
        db_session,
        {
            "payrollTaxEnabled": True,
            "socialInsuranceEmployeeRate": 10,
            "socialInsuranceMonthlyCap": 0,
            "socialInsuranceMonthlyMin": 0,
            "incomeTaxAnnualExemption": 0,
            "incomeTaxBrackets": [
                {"upTo": 120000, "rate": 0},
                {"upTo": None, "rate": 10},
            ],
        },
    )
    db_session.commit()

    calc = calculate_expected_net_salary(db_session, employee.id, 11, 2026)
    # Social: 10% of 20,000 = 2,000. Annual taxable (20,000-2,000)*12 =
    # 216,000 → tax 0% on first 120k + 10% on 96k = 9,600/yr = 800/mo.
    assert calc["social_insurance_amount"] == Decimal("2000.00")
    assert calc["income_tax_amount"] == Decimal("800.00")
    assert calc["net_salary"] == Decimal("17200.00")


def test_second_approver_required_for_sensitive_rule_changes(client, db_session):
    make_user(db_session, username="maker-owner", role="owner")
    make_user(db_session, username="checker-owner", role="owner")
    maker = auth_headers(client, username="maker-owner")

    version = client.get("/api/v1/financial-rules", headers=maker).json()["version"]
    enabled = client.put(
        "/api/v1/financial-rules",
        json={"requireSecondApproverForSensitiveRules": True, "expectedVersion": version},
        headers=maker,
    )
    assert enabled.status_code == 200, enabled.text
    version = enabled.json()["version"]

    # The reason is checked before the token, so a missing reason can
    # never burn the approver's single-use token.
    no_reason = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14, "expectedVersion": version},
        headers=maker,
    )
    assert no_reason.status_code == 422, no_reason.text
    assert no_reason.json()["detail"]["code"] == "CHANGE_REASON_REQUIRED"

    blocked = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14, "expectedVersion": version, "reason": "VAT increase"},
        headers=maker,
    )
    assert blocked.status_code == 403, blocked.text
    assert blocked.json()["detail"]["code"] == "SECOND_APPROVER_REQUIRED"

    # A wrong checker password cannot even mint a token.
    wrong_issue = client.post(
        "/api/v1/auth/manager-approval",
        json={
            "username": "checker-owner",
            "password": "wrong-password",
            "purpose": "financial_rules_update",
        },
        headers=maker,
    )
    assert wrong_issue.status_code == 401, wrong_issue.text

    self_token = manager_approval_token(
        client,
        maker,
        username="maker-owner",
        password="Cashier123",
        purpose="financial_rules_update",
    )
    self_approved = client.put(
        "/api/v1/financial-rules",
        json={
            "taxRate": 14,
            "expectedVersion": version,
            "approvalToken": self_token,
            "reason": "VAT increase",
        },
        headers=maker,
    )
    assert self_approved.status_code == 403, self_approved.text
    assert self_approved.json()["detail"]["code"] == "SECOND_APPROVER_REQUIRED"

    checker_token = manager_approval_token(
        client,
        maker,
        username="checker-owner",
        password="Cashier123",
        purpose="financial_rules_update",
    )
    approved = client.put(
        "/api/v1/financial-rules",
        json={
            "taxRate": 14,
            "expectedVersion": version,
            "approvalToken": checker_token,
            "reason": "VAT increase",
        },
        headers=maker,
    )
    assert approved.status_code == 200, approved.text
    assert float(approved.json()["taxRate"]) == 14.0


# ---------------------------------------------------------------------------
# Employee self-service payslips: /payroll/mine + own-PDF access only.
# ---------------------------------------------------------------------------

def test_my_payslips_and_own_pdf_only(client, db_session):
    from app.models.payroll_record import PayrollRecord

    barber_user = make_user(db_session, username="self-barber", role="barber")
    headers = auth_headers(client, username="self-barber")
    mine = _seed_employee(db_session, "Self Barber")
    mine.user_id = barber_user.id
    other = _seed_employee(db_session, "Other Barber")
    db_session.commit()

    def _paid(employee, month, net):
        record = PayrollRecord(
            employee_id=employee.id,
            employee_name_snapshot=employee.full_name,
            period_month=month,
            period_year=2026,
            base_salary=Decimal(net),
            net_salary=Decimal(net),
            payment_method="cash",
            status="paid",
        )
        db_session.add(record)
        db_session.commit()
        db_session.refresh(record)
        return record

    own = _paid(mine, 11, "1500")
    _paid(mine, 10, "1400")
    theirs = _paid(other, 11, "9999")

    listed = client.get("/api/v1/payroll/mine", headers=headers)
    assert listed.status_code == 200, listed.text
    ids = [row["id"] for row in listed.json()]
    assert ids == [own.id, ids[1]]  # newest period first
    assert theirs.id not in ids
    assert len(ids) == 2

    own_pdf = client.get(f"/api/v1/exports/payroll/{own.id}/pdf", headers=headers)
    assert own_pdf.status_code == 200, own_pdf.text
    assert own_pdf.content.startswith(b"%PDF")

    others_pdf = client.get(f"/api/v1/exports/payroll/{theirs.id}/pdf", headers=headers)
    assert others_pdf.status_code == 403, others_pdf.text


# ---------------------------------------------------------------------------
# Legacy activity rows: a text entity_id must not 500 the audit listing.
# ---------------------------------------------------------------------------

def test_activity_logs_tolerate_legacy_text_entity_id(client, db_session):
    from app.models.activity_log import ActivityLog

    headers = _owner_headers(client, db_session)
    db_session.add(
        ActivityLog(
            action="expense_month_approved",
            entity_type="expense_month",
            entity_id="2026-10",
            description="legacy row",
        )
    )
    db_session.commit()

    resp = client.get("/api/v1/activity-logs?page=1&page_size=30", headers=headers)
    assert resp.status_code == 200, resp.text
    items = resp.json()["items"]
    legacy = [r for r in items if r["action"] == "expense_month_approved"]
    assert legacy and legacy[0]["entity_id"] == "2026-10"


# ---------------------------------------------------------------------------
# Financial rule versions + preview simulation.
# ---------------------------------------------------------------------------

def test_financial_rules_history_records_reason_and_diff(client, db_session):
    make_user(db_session, username="hist-owner", role="owner")
    headers = auth_headers(client, username="hist-owner")
    version = client.get("/api/v1/financial-rules", headers=headers).json()["version"]

    saved = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14, "reason": "VAT increase", "expectedVersion": version},
        headers=headers,
    )
    assert saved.status_code == 200, saved.text

    history = client.get("/api/v1/financial-rules/history", headers=headers)
    assert history.status_code == 200, history.text
    rows = history.json()
    assert rows, "a version row must be recorded"
    latest = rows[0]
    assert latest["reason"] == "VAT increase"
    assert latest["version"] == version + 1
    assert float(latest["new_values"]["taxRate"]) == 14.0
    assert float(latest["old_values"]["taxRate"]) == 0.0
    assert latest["changed_by_name"] == "hist-owner"

    make_user(db_session, username="hist-manager", role="manager")
    denied = client.get(
        "/api/v1/financial-rules/history",
        headers=auth_headers(client, username="hist-manager"),
    )
    assert denied.status_code == 403, denied.text


def test_financial_rules_preview_simulates_candidate(client, db_session):
    make_user(db_session, username="prev-owner", role="owner")
    headers = auth_headers(client, username="prev-owner")

    resp = client.post(
        "/api/v1/financial-rules/preview",
        json={
            "policy": {
                "taxRate": 14,
                "cashierDiscountLimit": 10,
                "maxInvoiceWithoutApproval": 1000,
                "enabledPaymentMethods": {"card": False},
            },
            "subtotal": 2000,
            "discountAmount": 300,
            "paymentMethod": "card",
            "role": "cashier",
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["taxable_amount"] == 1700.0
    assert body["tax_amount"] == 238.0
    assert body["final_total"] == 1938.0
    assert body["discount_cap"] == 200.0
    assert body["discount_within_cap"] is False
    assert body["discount_reason_required"] is True
    assert body["manager_approval_required"] is True
    assert body["payment_method_enabled"] is False

    # Nothing was written: the stored policy still has the old VAT rate.
    current = client.get("/api/v1/financial-rules", headers=headers).json()
    assert float(current["taxRate"]) == 0.0


# ---------------------------------------------------------------------------
# Daily rollups, payroll transfers export, data-quality counters.
# ---------------------------------------------------------------------------

def _rollup_invoice(db_session, customer_id, no, total, *, day=10, method="cash", discount=0):
    invoice = Invoice(
        invoice_no=no,
        customer_id=customer_id,
        payment_method=method,
        subtotal_amount=Decimal(str(total)),
        discount_amount=Decimal(str(discount)),
        total_amount=Decimal(str(total)),
        created_at=datetime(2026, 11, day, 12),
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def test_daily_rollup_computes_stores_and_refreshes(client, db_session):
    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session, phone="01009990011")
    _rollup_invoice(db_session, customer.customer_id, "INV-ROLL-1", 300, discount=30)
    _rollup_invoice(db_session, customer.customer_id, "INV-ROLL-2", 100, method="card")
    db_session.add(
        Expense(
            title="Rent share",
            amount=Decimal("50"),
            category="rent",
            status="approved",
            business_date=datetime(2026, 11, 10).date(),
        )
    )
    db_session.commit()

    url = "/api/v1/reports/daily-rollup?from_date=2026-11-10&to_date=2026-11-10"
    first = client.get(url, headers=headers)
    assert first.status_code == 200, first.text
    day = first.json()["days"][0]
    assert day["date"] == "2026-11-10"
    assert day["total_sales"] == 400.0
    assert day["gross_sales"] == 400.0
    assert day["discounts"] == 30.0
    assert day["net_sales"] == 370.0
    assert day["cash_sales"] == 300.0
    assert day["card_sales"] == 100.0
    assert day["invoice_count"] == 2
    assert day["expenses_total"] == 50.0

    # A later sale does not rewrite the stored past-day row...
    _rollup_invoice(db_session, customer.customer_id, "INV-ROLL-3", 700)
    again = client.get(url, headers=headers).json()["days"][0]
    assert again["invoice_count"] == 2

    # ...until an explicit refresh recomputes it.
    refreshed = client.get(url + "&refresh=true", headers=headers).json()["days"][0]
    assert refreshed["invoice_count"] == 3
    assert refreshed["total_sales"] == 1100.0

    wide = client.get(
        "/api/v1/reports/daily-rollup?from_date=2025-01-01&to_date=2026-12-31",
        headers=headers,
    )
    assert wide.status_code == 422, wide.text


def test_payroll_transfers_export_resolves_accounts(client, db_session):
    from app.models.employee import Employee as _Employee
    from app.models.payroll_record import PayrollRecord

    headers = _owner_headers(client, db_session)
    wallet_emp = _Employee(
        full_name="Wallet Worker",
        phone_primary="01009990021",
        job_title="barber",
        wallet_number="01012345678",
        payment_method="instapay",
    )
    bank_emp = _Employee(
        full_name="Bank Worker",
        phone_primary="01009990022",
        job_title="barber",
        payment_method="bank_transfer",
    )
    db_session.add_all([wallet_emp, bank_emp])
    db_session.commit()
    for emp, amount, method in (
        (wallet_emp, "1500", "instapay"),
        (bank_emp, "900", "bank_transfer"),
    ):
        db_session.add(
            PayrollRecord(
                employee_id=emp.id,
                employee_name_snapshot=emp.full_name,
                period_month=11,
                period_year=2026,
                base_salary=Decimal(amount),
                net_salary=Decimal(amount),
                payment_method=method,
                status="paid",
            )
        )
    db_session.commit()

    resp = client.get(
        "/api/v1/exports/payroll/transfers?month=11&year=2026", headers=headers
    )
    assert resp.status_code == 200, resp.text
    body = resp.text
    assert "Wallet Worker" in body
    assert "01012345678" in body
    assert "جاهز" in body
    assert "ناقص بيانات الحساب" in body  # bank employee has no account on file


def test_data_quality_counts_known_issues(client, db_session):
    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session, phone="01009990031")
    cashier = make_user(db_session, username="dq-cashier", role="cashier")

    # Unattributed recent invoice (no barber), an old draft, a stale shift.
    # The data-quality window is the rolling last 30 days from *today*, so
    # the invoice must be dated relative to now — a fixed calendar date
    # silently ages out of the window (this test's original Nov-10 fixture
    # started failing on Dec 11 for exactly that reason).
    db_session.add(
        Invoice(
            invoice_no="INV-DQ-1",
            customer_id=customer.customer_id,
            payment_method="cash",
            subtotal_amount=Decimal("100"),
            discount_amount=Decimal("0"),
            total_amount=Decimal("100"),
            created_at=datetime.utcnow() - timedelta(days=1),
        )
    )
    old_draft = Invoice(
        invoice_no="INV-DQ-DRAFT",
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal("10"),
        total_amount=Decimal("10"),
        is_draft=True,
        created_at=datetime(2026, 10, 1, 12),
    )
    db_session.add(old_draft)
    db_session.add(
        PosShift(
            user_id=cashier.id,
            status="open",
            opened_at=datetime(2026, 12, 3, 9),
        )
    )
    db_session.commit()

    resp = client.get("/api/v1/reports/data-quality", headers=headers)
    assert resp.status_code == 200, resp.text
    checks = {c["key"]: c["count"] for c in resp.json()["checks"]}
    assert checks["unattributed_invoices"] >= 1
    assert checks["stale_drafts"] >= 1
    assert checks["stale_open_shifts"] == 1
    assert resp.json()["total_issues"] >= 3


# ---------------------------------------------------------------------------
# Demand heatmap + retention cohorts (read-only analytics).
# ---------------------------------------------------------------------------

def test_demand_heatmap_buckets_by_salon_weekday_hour(client, db_session):
    headers = _owner_headers(client, db_session)
    customer = _seed_customer(db_session, phone="01009990041")
    # Wed 2026-11-11 15:00 UTC = 17:00 Cairo (UTC+2 in November).
    _rollup_invoice(db_session, customer.customer_id, "INV-HEAT-1", 100, day=11)
    # Move the seeded invoice to 15:00 UTC for an unambiguous local hour.
    invoice = db_session.query(Invoice).filter(Invoice.invoice_no == "INV-HEAT-1").first()
    invoice.created_at = datetime(2026, 11, 11, 15)
    db_session.commit()

    resp = client.get(
        "/api/v1/reports/demand-heatmap?from_date=2026-11-09&to_date=2026-11-15",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    matrix = resp.json()["invoices"]
    assert len(matrix) == 7 and len(matrix[0]) == 24
    assert matrix[2][17] == 1  # Wednesday (Mon=0), 17:00 salon time
    assert sum(sum(row) for row in matrix) == 1


def test_customer_cohorts_retention(client, db_session):
    headers = _owner_headers(client, db_session)
    cust_a = _seed_customer(db_session, phone="01009990051")
    cust_b = _seed_customer(db_session, phone="01009990052")
    for customer_id, no, month in (
        (cust_a.customer_id, "INV-COH-A1", 9),
        (cust_a.customer_id, "INV-COH-A2", 11),
        (cust_b.customer_id, "INV-COH-B1", 9),
    ):
        invoice = Invoice(
            invoice_no=no,
            customer_id=customer_id,
            payment_method="cash",
            subtotal_amount=Decimal("100"),
            total_amount=Decimal("100"),
            created_at=datetime(2026, month, 15, 12),
        )
        db_session.add(invoice)
    db_session.commit()

    resp = client.get("/api/v1/reports/customer-cohorts", headers=headers)
    assert resp.status_code == 200, resp.text
    cohorts = {c["cohort"]: c for c in resp.json()["cohorts"]}
    sept = cohorts["2026-09"]
    assert sept["size"] == 2
    assert sept["retention"][0] == 100.0
    assert sept["retention"][2] == 50.0  # only A returned in November


# ---------------------------------------------------------------------------
# WhatsApp payslip delivery.
# ---------------------------------------------------------------------------

def test_send_payslip_whatsapp(client, db_session, monkeypatch):
    from app.models.payroll_record import PayrollRecord

    headers = _owner_headers(client, db_session)
    employee = _seed_employee(db_session, "Whats Worker")
    employee.phone_primary = "01012345678"
    db_session.commit()
    record = PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name,
        period_month=11,
        period_year=2026,
        base_salary=Decimal("1500"),
        net_salary=Decimal("1500"),
        payment_method="cash",
        status="paid",
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)

    sent = {}

    def _fake_upload(db, *, to_phone, pdf_path, filename, caption=None, **kwargs):
        sent.update(to_phone=to_phone, filename=filename, caption=caption)
        return {"status": "sent"}

    monkeypatch.setattr(
        "app.services.meta_whatsapp_service.upload_and_send_pdf", _fake_upload
    )

    resp = client.post(f"/api/v1/payroll/{record.id}/send-whatsapp", headers=headers)
    assert resp.status_code == 200, resp.text
    assert sent["to_phone"] == "01012345678"
    assert sent["filename"].endswith(".pdf")


def test_send_payslip_whatsapp_requires_phone(client, db_session):
    from app.models.payroll_record import PayrollRecord

    headers = _owner_headers(client, db_session)
    employee = _seed_employee(db_session, "No Phone Worker")
    employee.phone_primary = ""
    db_session.commit()
    record = PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name,
        period_month=11,
        period_year=2026,
        base_salary=Decimal("900"),
        net_salary=Decimal("900"),
        status="paid",
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)

    resp = client.post(f"/api/v1/payroll/{record.id}/send-whatsapp", headers=headers)
    assert resp.status_code == 400, resp.text


# ---------------------------------------------------------------------------
# Service charge on manual invoices.
# ---------------------------------------------------------------------------

def test_service_charge_applied_and_taxable_flag(client, db_session):
    from app.services.financial_policy import save_financial_policy
    from tests.test_dashboard import _seed_customer as _seed_cust
    from tests.test_invoice_create import _item, _seed_barber, _seed_service

    make_user(db_session, username="charge-owner", role="owner")
    headers = auth_headers(client, username="charge-owner")
    customer = _seed_cust(db_session, phone="01009990061")
    service = _seed_service(db_session)
    barber = _seed_barber(db_session)

    def _create(no):
        return client.post(
            "/api/v1/invoices/manual",
            json={
                "customer_id": customer.customer_id,
                "payment_method": "cash",
                "items": [_item(service.id, barber.id)],
            },
            headers=headers,
        )

    def _put_policy(payload):
        version = client.get("/api/v1/financial-rules", headers=headers).json()["version"]
        saved = client.put(
            "/api/v1/financial-rules",
            json={**payload, "expectedVersion": version},
            headers=headers,
        )
        assert saved.status_code == 200, saved.text

    # 10% charge, not itself VAT-taxed, VAT 0% → 200 + 20.
    _put_policy({"serviceChargeRate": 10, "serviceChargeTaxable": False, "taxRate": 0})
    resp = _create("INV-CHG-1")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert float(body["service_charge_amount"]) == 20.0
    assert float(body["total_amount"]) == 220.0

    # Taxable charge: VAT 10% applies to (200 + 20) → 22; total 242.
    _put_policy({"serviceChargeRate": 10, "serviceChargeTaxable": True, "taxRate": 10})
    resp = _create("INV-CHG-2")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert float(body["service_charge_amount"]) == 20.0
    assert float(body["tax_amount"]) == 22.0
    assert float(body["total_amount"]) == 242.0


# ---------------------------------------------------------------------------
# Report-shaped indexes are declared on the models (create_all parity).
# ---------------------------------------------------------------------------

def test_report_indexes_declared_on_models():
    expected = {
        "invoices": {
            "ix_invoices_draft_voided_created",
            "ix_invoices_barber_draft_voided_created",
        },
        "expenses": {"ix_expenses_status_business_date"},
        "cash_transactions": {"ix_cash_transactions_voided_date"},
        "payroll_records": {"ix_payroll_period_status"},
        "salary_advances": {"ix_salary_advances_deducted_date"},
        "report_schedules": {"ix_report_schedules_active_next"},
    }
    for table_name, index_names in expected.items():
        declared = {idx.name for idx in Base.metadata.tables[table_name].indexes}
        assert index_names <= declared, (table_name, declared)
