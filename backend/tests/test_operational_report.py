"""Server-side operational report (Phase 1 unification).

Pins the definitions the browser aggregation used to compute — operating
cash flow, allocated net sales with snapshot commission, product/service
split, appointment buckets — against the single server endpoint, and the
employee-performance alignment to the same per-line truth.
"""

from datetime import date, datetime, time
from decimal import Decimal

from app.models.appointment import Appointment
from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.product import Product
from app.models.service import Service
from tests.helpers import auth_headers, make_user


def _headers(client, db_session, username="op-owner", role="owner"):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _seed_world(db_session):
    owner_emp = Employee(
        full_name="Barber A", phone_primary="01009008801", job_title="barber",
        is_active=True, commission_rate=Decimal("99"),
    )
    second = Employee(
        full_name="Barber B", phone_primary="01009008802", job_title="barber",
        is_active=True, commission_rate=Decimal("10"),
    )
    db_session.add_all([owner_emp, second])
    customer = Customer(first_name="Sara", last_name="Client", phone="01009008803")
    service = Service(name="Haircut")
    product = Product(name="Gel")
    db_session.add_all([customer, service, product])
    db_session.commit()
    for row in (owner_emp, second, customer, service, product):
        db_session.refresh(row)
    return owner_emp, second, customer, service, product


def _invoice(db_session, customer, barber, no, total, items, when, **flags):
    invoice = Invoice(
        invoice_no=no,
        customer_id=customer.customer_id,
        barber_id=barber.id if barber else None,
        payment_method="cash",
        subtotal_amount=Decimal(str(total)),
        total_amount=Decimal(str(total)),
        discount_amount=Decimal(flags.pop("discount", "0")),
        tax_amount=Decimal(flags.pop("tax", "0")),
        created_at=when,
        **flags,
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    for item_kwargs in items:
        db_session.add(InvoiceItem(invoice_id=invoice.id, quantity=1, **item_kwargs))
    db_session.commit()
    return invoice


def _cash(db_session, no, direction, tx_type, amount, when, **kwargs):
    db_session.add(
        CashTransaction(
            transaction_no=no,
            direction=direction,
            type=tx_type,
            amount=Decimal(str(amount)),
            payment_method="cash",
            transaction_date=when,
            created_at=when,
            **kwargs,
        )
    )
    db_session.commit()


def _seed_period(db_session):
    emp_a, emp_b, customer, service, product = _seed_world(db_session)
    nov10 = datetime(2026, 11, 10, 12, 0)

    # Two-performer invoice: net 1000 allocated 600/400 by line gross.
    _invoice(
        db_session, customer, emp_a, "INV-OP-001", "1000",
        [
            dict(employee_id=emp_a.id, service_id=service.id, service_name="Haircut",
                 unit_price=Decimal("600"), total_price=Decimal("600"), commission_amount=Decimal("60")),
            dict(employee_id=emp_b.id, service_id=service.id, service_name="Haircut",
                 unit_price=Decimal("400"), total_price=Decimal("400"), commission_amount=Decimal("40")),
        ],
        nov10, discount="100", tax="50",
    )
    # Product-only invoice: revenue, but never staff/service credit.
    _invoice(
        db_session, customer, emp_a, "INV-OP-002", "300",
        [dict(product_id=product.id, service_name="Gel",
              unit_price=Decimal("300"), total_price=Decimal("300"), commission_amount=Decimal("0"))],
        nov10,
    )
    # Draft and void must not count as sales.
    _invoice(db_session, customer, emp_a, "INV-OP-DRAFT", "5000", [], nov10, is_draft=True)
    _invoice(db_session, customer, emp_a, "INV-OP-VOID", "700", [], nov10, is_voided=True)
    # Previous window (equal length before Nov 1-30 is Oct 2-31).
    _invoice(
        db_session, customer, emp_a, "INV-OP-PREV", "400",
        [dict(employee_id=emp_a.id, service_id=service.id, service_name="Haircut",
              unit_price=Decimal("400"), total_price=Decimal("400"), commission_amount=Decimal("10"))],
        datetime(2026, 10, 15, 12, 0),
    )

    _cash(db_session, "TX-OP-IN", "in", "invoice_payment", "1000", nov10)
    _cash(db_session, "TX-OP-EXP", "out", "expense_payment", "200", nov10)
    _cash(db_session, "TX-OP-PAY", "out", "payroll_payment", "300", nov10)
    _cash(db_session, "TX-OP-DEP", "in", "manual_deposit", "5000", nov10)
    _cash(db_session, "TX-OP-WD", "out", "manual_withdraw", "1000", nov10)
    _cash(db_session, "TX-OP-OPEN", "in", "opening_balance", "777", nov10)
    _cash(db_session, "TX-OP-ADV", "out", "salary_advance", "150", nov10)
    _cash(db_session, "TX-OP-REV", "in", "salary_advance_reversal", "150", nov10)
    _cash(db_session, "TX-OP-VOID", "out", "expense_payment", "999", nov10, is_voided=True, voided_at=nov10)
    _cash(db_session, "TX-OP-PREV", "in", "invoice_payment", "400", datetime(2026, 10, 15, 12, 0))

    for hour, status in [(10, "completed"), (11, "completed"), (12, "cancelled"), (13, "no_show"), (14, "pending")]:
        db_session.add(
            Appointment(
                customer_id=customer.customer_id,
                barber_id=emp_a.id,
                appointment_date=date(2026, 11, 10),
                appointment_time=time(hour, 0),
                status=status,
            )
        )
    db_session.commit()
    return emp_a, emp_b


def test_operational_report_matches_unified_definitions(client, db_session):
    headers = _headers(client, db_session)
    emp_a, emp_b = _seed_period(db_session)

    response = client.get(
        "/api/v1/reports/operational?from_date=2026-11-01&to_date=2026-11-30&compare=true",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["range"] == {"from": "2026-11-01", "to": "2026-11-30"}
    assert body["previous_range"] == {"from": "2026-10-02", "to": "2026-10-31"}
    assert body["failures"] == {
        "cash": False, "invoices": False, "appointments": False,
        "previous_cash": False, "previous_invoices": False,
    }, body["failures"]

    cash = body["cash"]
    assert cash["income"] == 1000.0
    assert cash["expenses"] == 500.0  # 200 + 300 + 150 advance - 150 reversal
    assert cash["net"] == 500.0
    assert cash["owner_deposits"] == 5000.0
    assert cash["owner_withdrawals"] == 1000.0
    assert cash["internal_net"] == 777.0
    assert cash["voided_count"] == 1
    assert len(cash["timeline"]) == 30
    nov10 = next(day for day in cash["timeline"] if day["date"] == "2026-11-10")
    assert nov10 == {"date": "2026-11-10", "label": "10/11", "income": 1000.0, "expenses": 500.0, "net": 500.0}
    assert cash["methods"][0]["value"] == 1000.0

    invoices = body["invoices"]
    assert invoices["count"] == 2
    assert invoices["revenue"] == 1300.0
    assert invoices["voided"] == 1
    assert invoices["voided_value"] == 700.0
    assert invoices["services"] == 2
    assert invoices["product_count"] == 1
    assert invoices["product_revenue"] == 300.0
    assert invoices["unattributed_revenue"] == 300.0
    staff = {row["id"]: row for row in invoices["staff_ranking"]}
    assert staff[emp_a.id]["revenue"] == 600.0
    assert staff[emp_a.id]["commission"] == 60.0
    assert staff[emp_a.id]["invoices"] == 1
    assert staff[emp_b.id]["revenue"] == 400.0
    assert staff[emp_b.id]["commission"] == 40.0

    appointments = body["appointments"]
    assert appointments["booked"] == 5
    assert appointments["completed"] == 2
    assert appointments["cancelled"] == 1
    assert appointments["no_show"] == 1
    assert appointments["scheduled"] == 1
    assert appointments["completion_pct"] == 40.0
    assert appointments["attendance_pct"] == 50.0
    assert next(h for h in appointments["by_hour"] if h["hour"] == "10:00")["count"] == 1

    assert body["previous"]["invoices"]["revenue"] == 400.0
    assert body["previous"]["cash"]["income"] == 400.0
    assert body["previous"]["cash"]["rows"] == []


def test_operational_target_progress(client, db_session):
    headers = _headers(client, db_session)
    _seed_period(db_session)

    # No settings row yet: target disabled, percentages null.
    unset = client.get(
        "/api/v1/reports/operational?from_date=2026-11-01&to_date=2026-11-30&compare=false",
        headers=headers,
    )
    assert unset.status_code == 200, unset.text
    assert unset.json()["target"]["monthly_target"] == 0.0
    assert unset.json()["target"]["pct"] is None

    from app.models.business_settings import BusinessSettings
    from app.core.clock import salon_now

    settings_row = db_session.query(BusinessSettings).first()
    if settings_row is None:
        settings_row = BusinessSettings(salon_name="S")
        db_session.add(settings_row)
    settings_row.monthly_revenue_target = Decimal("2600")
    db_session.commit()
    db_session.expire_all()

    body = client.get(
        "/api/v1/reports/operational?from_date=2026-11-01&to_date=2026-11-30&compare=false",
        headers=headers,
    ).json()
    target = body["target"]
    assert target["monthly_target"] == 2600.0
    assert target["range_revenue"] == 1300.0
    assert target["pct"] == 50.0
    assert target["in_single_month"] is True
    # Expected pace: covered days of November (full month once it has ended).
    today = salon_now().date()
    covered_end = min(date(2026, 11, 30), today)
    covered_days = (covered_end - date(2026, 11, 1)).days + 1
    expected = round(covered_days / 30 * 100, 1)
    assert target["expected_pct"] == expected
    assert target["pace_delta_pct"] == round(50.0 - expected, 1)

    # Multi-month range: no pace claim.
    wide = client.get(
        "/api/v1/reports/operational?from_date=2026-10-01&to_date=2026-11-30&compare=false",
        headers=headers,
    ).json()
    assert wide["target"]["in_single_month"] is False
    assert wide["target"]["pct"] is None


def test_operational_report_validation_and_roles(client, db_session):
    headers = _headers(client, db_session)
    cashier = _headers(client, db_session, username="op-cashier", role="cashier")

    too_wide = client.get(
        "/api/v1/reports/operational?from_date=2025-01-01&to_date=2026-12-31", headers=headers
    )
    assert too_wide.status_code == 422, too_wide.text

    bad_date = client.get("/api/v1/reports/operational?from_date=2026-13-40", headers=headers)
    assert bad_date.status_code == 400, bad_date.text

    denied = client.get("/api/v1/reports/operational", headers=cashier)
    assert denied.status_code == 403, denied.text


def test_employee_performance_uses_line_allocation_and_snapshot(client, db_session):
    headers = _headers(client, db_session)
    emp_a, emp_b = _seed_period(db_session)

    response = client.get(
        "/api/v1/reports/employee-performance?from_date=2026-11-01&to_date=2026-11-30",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    rows = {row["employee_id"]: row for row in body["items"]}

    # Barber A currently has a 99% rate; the snapshot stored at sale (60)
    # is what payroll pays, so it is what the report must show.
    assert rows[emp_a.id]["sales"] == 600.0
    assert rows[emp_a.id]["commission"] == 60.0
    assert rows[emp_b.id]["sales"] == 400.0
    assert rows[emp_b.id]["commission"] == 40.0
    assert body["summary"]["total_sales"] == 1000.0
    assert body["summary"]["total_commission"] == 100.0


def test_operational_excel_is_multi_sheet(client, db_session):
    headers = _headers(client, db_session)
    _seed_period(db_session)

    response = client.get(
        "/api/v1/exports/reports/operational/excel?from_date=2026-11-01&to_date=2026-11-30",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert "spreadsheetml" in response.headers["content-type"]

    from io import BytesIO

    from openpyxl import load_workbook

    workbook = load_workbook(BytesIO(response.content))
    assert set(workbook.sheetnames) == {
        "الملخص التنفيذي", "التدفق اليومي", "الموظفون", "الخدمات",
        "المصروفات", "طرق التحصيل", "حالات المواعيد", "الطلب بالساعة", "سجل الحركات",
    }
    summary_rows = [
        (row[0].value, row[1].value)
        for row in workbook["الملخص التنفيذي"].iter_rows(min_row=2)
    ]
    assert ("التحصيلات التشغيلية", 1000.0) in summary_rows
    assert ("صافي مبيعات الفواتير", 1300.0) in summary_rows
    staff_sheet = workbook["الموظفون"]
    assert staff_sheet.max_row == 3  # header + two performers


def test_operational_pdf_and_export_range_guard(client, db_session):
    headers = _headers(client, db_session)
    _seed_period(db_session)

    pdf = client.get(
        "/api/v1/exports/reports/operational/pdf?from_date=2026-11-01&to_date=2026-11-30",
        headers=headers,
    )
    assert pdf.status_code == 200, pdf.text
    assert pdf.headers["content-type"].startswith("application/pdf")
    assert pdf.content.startswith(b"%PDF")

    too_wide = client.get(
        "/api/v1/exports/reports/operational/excel?from_date=2025-01-01&to_date=2026-12-31",
        headers=headers,
    )
    assert too_wide.status_code == 422, too_wide.text


def test_operational_ledger_pagination_filters_and_voided_totals(client, db_session):
    headers = _headers(client, db_session)
    _seed_period(db_session)
    base = "/api/v1/reports/operational/ledger?from_date=2026-11-01&to_date=2026-11-30"

    page_one = client.get(f"{base}&page=1&page_size=4", headers=headers)
    assert page_one.status_code == 200, page_one.text
    body = page_one.json()
    assert body["total"] == 9  # every November movement incl. owner/internal/voided
    assert len(body["items"]) == 4
    assert body["voided_count"] == 1
    assert body["voided_value"] == 999.0

    page_three = client.get(f"{base}&page=3&page_size=4", headers=headers)
    assert page_three.status_code == 200, page_three.text
    assert len(page_three.json()["items"]) == 1

    outgoing = client.get(f"{base}&direction=out&page_size=200", headers=headers)
    assert outgoing.status_code == 200, outgoing.text
    assert outgoing.json()["total"] == 5  # expense, payroll, withdraw, advance, voided expense
    assert all(row["direction"] == "out" for row in outgoing.json()["items"])

    searched = client.get(f"{base}&q=payroll&page_size=200", headers=headers)
    assert searched.status_code == 200, searched.text
    assert searched.json()["total"] == 1
    assert searched.json()["items"][0]["type"] == "payroll_payment"

    # The main operational payload no longer ships ledger rows.
    main = client.get(
        "/api/v1/reports/operational?from_date=2026-11-01&to_date=2026-11-30&compare=false",
        headers=headers,
    )
    assert main.status_code == 200, main.text
    assert main.json()["cash"]["rows"] == []
    assert main.json()["cash"]["total"] == 9


def test_employee_performance_employee_filter(client, db_session):
    """The cockpit staff-table drill lands here: one employee, exact row."""
    headers = _headers(client, db_session)
    emp_a, _emp_b = _seed_period(db_session)
    base = "/api/v1/reports/employee-performance?from_date=2026-11-01&to_date=2026-11-30"

    all_rows = client.get(base, headers=headers)
    assert all_rows.status_code == 200, all_rows.text
    assert all_rows.json()["total"] >= 2

    filtered = client.get(f"{base}&employee_id={emp_a.id}", headers=headers)
    assert filtered.status_code == 200, filtered.text
    body = filtered.json()
    assert body["total"] == 1
    assert body["items"][0]["employee_id"] == emp_a.id


def test_cash_section_buckets_by_salon_day_not_utc(client, db_session):
    """A 22:30 UTC movement is already tomorrow at the salon (UTC+2 in Nov).

    The cash section aggregates in SQL now; the salon-day bucketing (PG
    `timezone()::date`, Python `_salon_day` on SQLite) must land on the
    same day the old per-row loop produced.
    """
    headers = _headers(client, db_session)
    _cash(db_session, "TX-BND-1200", "in", "invoice_payment", "300", datetime(2026, 11, 10, 12, 0))
    _cash(db_session, "TX-BND-2230", "in", "invoice_payment", "700", datetime(2026, 11, 10, 22, 30))

    single = client.get(
        "/api/v1/reports/operational?from_date=2026-11-10&to_date=2026-11-10&compare=false",
        headers=headers,
    )
    assert single.status_code == 200, single.text
    assert single.json()["cash"]["income"] == 300.0

    both = client.get(
        "/api/v1/reports/operational?from_date=2026-11-10&to_date=2026-11-11&compare=false",
        headers=headers,
    )
    assert both.status_code == 200, both.text
    timeline = {d["date"]: d for d in both.json()["cash"]["timeline"]}
    assert timeline["2026-11-10"]["income"] == 300.0
    assert timeline["2026-11-11"]["income"] == 700.0
    assert both.json()["cash"]["income"] == 1000.0


def test_cash_timeline_day_expression_compiles_for_postgres():
    """The PostgreSQL timeline branch is SQL-only; SQLite cannot run it.

    Compiling the day expression under the postgresql dialect is the closest
    proof available in the SQLite test environment that the branch still
    emits the DST-aware ``timezone(zone, ts)::date`` grouping the Python
    bucketing mirrors, instead of silently optimizing to something else.
    """
    from sqlalchemy import select
    from sqlalchemy.dialects import postgresql

    from app.services.operational_report import _salon_day_expr

    compiled = str(
        select(_salon_day_expr(CashTransaction.transaction_date).label("day")).compile(
            dialect=postgresql.dialect()
        )
    )
    assert "timezone(" in compiled
    assert "date(" in compiled
