"""Phase-0 accounting corrections (Dec 2026 report).

Each test pins one silent money bug found in the six-page audit:
commission on draft/void invoices, pre-period advances deducted twice,
archive month filters dropped + page-only KPI totals, discharge
build/approve/pay by one person, and financial-rules persistence.
"""

from datetime import date, datetime
from decimal import Decimal

from app.api.v1.endpoints.payroll import _pay_record, _settle_covered_advances
from app.crud.core_business import create_cash_transaction
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.payroll_record import PayrollRecord
from app.models.salary_advance import SalaryAdvance
from app.services.payroll_discharge_service import approve_discharge, build_discharge, pay_discharge
from app.services.payroll_service import calculate_expected_net_salary
from tests.helpers import auth_headers, make_user


def _user(client, db_session, username, role="owner"):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _employee(db_session, name="Phase Zero", phone="01009009900", **kwargs):
    fields = dict(full_name=name, phone_primary=phone, job_title="barber", is_active=True)
    fields.update(kwargs)
    employee = Employee(**fields)
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def _record(db_session, employee, *, month=11, year=2026, net="1000", status="calculated", **kwargs):
    record = PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name,
        role_snapshot="BARBER",
        period_month=month,
        period_year=year,
        base_salary=Decimal(kwargs.pop("base_salary", net)),
        commission_amount=Decimal(kwargs.pop("commission_amount", "0")),
        bonus_amount=Decimal(kwargs.pop("bonus_amount", "0")),
        deduction_amount=Decimal(kwargs.pop("deduction_amount", "0")),
        advance_amount=Decimal(kwargs.pop("advance_amount", "0")),
        net_salary=Decimal(net),
        status=status,
        **kwargs,
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)
    return record


def _fund(db_session, amount=100000):
    create_cash_transaction(
        db_session,
        direction="in",
        amount=amount,
        transaction_type="opening_balance",
    )


def _previous_month():
    today = date.today()
    if today.month == 1:
        return 11, today.year - 1
    return today.month - 1, today.year


# ---------------------------------------------------------------------------
# 1. Commission must exclude drafts and voids (is_closed is the void flag).
# ---------------------------------------------------------------------------

def test_commission_excludes_draft_and_void_invoices(db_session):
    employee = _employee(db_session)
    customer = Customer(first_name="Cust", last_name="Zero", phone="01009009901")
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)

    def _invoice(no, commission, **flags):
        invoice = Invoice(
            invoice_no=no,
            customer_id=customer.customer_id,
            barber_id=employee.id,
            payment_method="cash",
            subtotal_amount=Decimal("1000"),
            total_amount=Decimal("1000"),
            created_at=datetime(2026, 11, 10, 12),
            **flags,
        )
        db_session.add(invoice)
        db_session.commit()
        db_session.refresh(invoice)
        db_session.add(
            InvoiceItem(
                invoice_id=invoice.id,
                employee_id=employee.id,
                service_name="Cut",
                quantity=1,
                unit_price=Decimal("1000"),
                total_price=Decimal("1000"),
                commission_amount=Decimal(commission),
            )
        )
        db_session.commit()

    _invoice("INV-P0-OK", "100")
    _invoice("INV-P0-DRAFT", "500", is_draft=True)
    _invoice("INV-P0-VOID", "700", is_closed=True)

    calc = calculate_expected_net_salary(db_session, employee.id, 11, 2026)
    assert calc["commission_amount"] == Decimal("100")


# ---------------------------------------------------------------------------
# 2. Pre-period advances deducted by a payslip must settle there (FIFO).
# ---------------------------------------------------------------------------

def test_settlement_covers_pre_period_advances(db_session):
    employee = _employee(db_session)
    record = _record(db_session, employee, month=11, year=2026, advance_amount="500")
    pre_period = SalaryAdvance(
        employee_id=employee.id, amount=Decimal("300"),
        advance_date=datetime(2026, 10, 15), is_deducted=False,
    )
    in_period = SalaryAdvance(
        employee_id=employee.id, amount=Decimal("200"),
        advance_date=datetime(2026, 11, 5), is_deducted=False,
    )
    next_month = SalaryAdvance(
        employee_id=employee.id, amount=Decimal("999"),
        advance_date=datetime(2026, 12, 1), is_deducted=False,
    )
    db_session.add_all([pre_period, in_period, next_month])
    db_session.commit()

    _settle_covered_advances(db_session, record)
    db_session.commit()
    for advance in (pre_period, in_period, next_month):
        db_session.refresh(advance)

    assert pre_period.is_deducted is True
    assert pre_period.payroll_record_id == record.id
    assert in_period.is_deducted is True
    assert next_month.is_deducted is False
    assert next_month.payroll_record_id is None


# ---------------------------------------------------------------------------
# 3. Archive: month filter applies; aggregates cover the filtered set.
# ---------------------------------------------------------------------------

def test_archive_month_filter_and_filtered_aggregates(client, db_session):
    headers = _user(client, db_session, "arch-owner")
    first = _employee(db_session, "Arch One", "01009009911")
    second = _employee(db_session, "Arch Two", "01009009912")

    _record(db_session, first, month=3, year=2026, net="1000", status="paid")
    _record(db_session, first, month=4, year=2026, net="2000", status="calculated")
    _record(db_session, second, month=3, year=2026, net="500", status="cancelled")
    _record(db_session, second, month=4, year=2026, net="300", status="paid")

    march = client.get(
        "/api/v1/payroll/archive?month=3&start_year=2026&end_year=2026", headers=headers
    )
    assert march.status_code == 200, march.text
    body = march.json()
    assert body["total"] == 2
    # Cancelled 500 is excluded from the money aggregates.
    assert float(body["filteredNetTotal"]) == 1000.0
    assert float(body["filteredPaidTotal"]) == 1000.0
    assert body["filteredPaidCount"] == 1
    assert body["filteredActiveCount"] == 1
    assert float(body["filteredAverageNet"]) == 1000.0

    legacy = client.get(
        "/api/v1/payroll/archive?start_month=4&end_month=4&start_year=2026&end_year=2026",
        headers=headers,
    )
    assert legacy.status_code == 200, legacy.text
    assert legacy.json()["total"] == 2

    bad_status = client.get("/api/v1/payroll/archive?status=bogus", headers=headers)
    assert bad_status.status_code == 400


# ---------------------------------------------------------------------------
# 4. Discharge maker-checker: builder cannot approve or pay; pay is
#    owner/admin only; retry totals count only what the retry paid.
# ---------------------------------------------------------------------------

def test_discharge_maker_checker_and_pay_gate(client, db_session):
    maker = _user(client, db_session, "mc-maker")
    checker = _user(client, db_session, "mc-checker")
    accountant = _user(client, db_session, "mc-accountant", role="accountant")
    _employee(db_session, base_salary=Decimal("2000"), is_active=False)
    month, year = _previous_month()
    _fund(db_session)

    created = client.post(
        "/api/v1/payroll/discharges", json={"month": month, "year": year}, headers=maker
    )
    assert created.status_code == 201, created.text
    discharge_id = created.json()["id"]

    own_approve = client.post(f"/api/v1/payroll/discharges/{discharge_id}/approve", headers=maker)
    assert own_approve.status_code == 400, own_approve.text
    assert "Maker-checker" in own_approve.json()["detail"]

    approved = client.post(f"/api/v1/payroll/discharges/{discharge_id}/approve", headers=checker)
    assert approved.status_code == 200, approved.text

    own_pay = client.post(f"/api/v1/payroll/discharges/{discharge_id}/pay", headers=maker)
    assert own_pay.status_code == 400, own_pay.text
    assert "Maker-checker" in own_pay.json()["detail"]

    accountant_pay = client.post(
        f"/api/v1/payroll/discharges/{discharge_id}/pay", headers=accountant
    )
    assert accountant_pay.status_code == 403, accountant_pay.text

    paid = client.post(f"/api/v1/payroll/discharges/{discharge_id}/pay", headers=checker)
    assert paid.status_code == 200, paid.text
    assert paid.json()["paidCount"] >= 1


def test_discharge_pay_total_counts_only_this_call(db_session):
    first = _employee(db_session, "Pay One", "01009009921", base_salary=Decimal("2000"), is_active=False)
    second = _employee(db_session, "Pay Two", "01009009922", base_salary=Decimal("3000"), is_active=False)
    month, year = _previous_month()
    _fund(db_session)

    discharge = build_discharge(db_session, month, year)
    approve_discharge(db_session, discharge)
    db_session.refresh(discharge)
    items = {item.employee_id: item for item in discharge.items}
    assert first.id in items and second.id in items

    # Pay the first record directly (outside the discharge), then settle the
    # sheet: the outcome must report only the second employee's amount.
    _pay_record(db_session, items[first.id].payroll_record, payment_method="cash", user_id=None)
    db_session.commit()

    outcome = pay_discharge(db_session, discharge)
    assert outcome["paid_count"] == 1
    assert outcome["total_amount"] == items[second.id].net_salary


# ---------------------------------------------------------------------------
# 5. Financial rules: owner-only, and the save is durable on return.
# ---------------------------------------------------------------------------

def test_financial_rules_persist_and_gate(client, db_session):
    headers = _user(client, db_session, "rules-owner")
    manager = _user(client, db_session, "rules-manager", role="manager")

    current = client.get("/api/v1/financial-rules", headers=headers)
    assert current.status_code == 200, current.text
    version = current.json()["version"]

    denied = client.put("/api/v1/financial-rules", json={"taxRate": 14}, headers=manager)
    assert denied.status_code == 403, denied.text

    saved = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14, "expectedVersion": version},
        headers=headers,
    )
    assert saved.status_code == 200, saved.text
    assert float(saved.json()["taxRate"]) == 14.0
    assert saved.json()["version"] == version + 1

    reread = client.get("/api/v1/financial-rules", headers=headers)
    assert reread.status_code == 200, reread.text
    assert float(reread.json()["taxRate"]) == 14.0
    assert reread.json()["version"] == version + 1


# ---------------------------------------------------------------------------
# 6. Partial advance settlement: covered part settles, remainder carries.
# ---------------------------------------------------------------------------

def test_partial_advance_settlement_carries_remainder(db_session):
    employee = _employee(db_session, base_salary=Decimal("2000"))
    record = _record(db_session, employee, month=11, year=2026, advance_amount="300")
    advance = SalaryAdvance(
        employee_id=employee.id, amount=Decimal("800"),
        advance_date=datetime(2026, 10, 15), is_deducted=False,
    )
    db_session.add(advance)
    db_session.commit()

    _settle_covered_advances(db_session, record)
    db_session.commit()
    db_session.refresh(advance)

    # 300 was recovered by this payslip; the other 500 is still owed, not
    # forgiven and not marked deducted.
    assert advance.settled_amount == Decimal("300.00")
    assert advance.is_deducted is False
    assert advance.remaining_amount == Decimal("500.00")

    # The next calc snapshots only the remainder.
    calc = calculate_expected_net_salary(db_session, employee.id, 11, 2026)
    assert calc["pending_advance_remaining"] == Decimal("500.00")
    assert calc["advance_amount"] == Decimal("500.00")


def test_advance_snapshot_capped_by_recoverable_pay(db_session):
    employee = _employee(
        db_session, "Low Paid", "01009009931", base_salary=Decimal("100")
    )
    db_session.add(
        SalaryAdvance(
            employee_id=employee.id, amount=Decimal("800"),
            advance_date=datetime(2026, 10, 15), is_deducted=False,
        )
    )
    db_session.commit()

    calc = calculate_expected_net_salary(db_session, employee.id, 11, 2026)
    # Only 100 can leave this payslip; the snapshot must not claim 800 was
    # deducted (which would erase the debt) nor push the net below zero.
    assert calc["advance_amount"] == Decimal("100.00")
    assert calc["pending_advance_remaining"] == Decimal("800.00")
    assert calc["net_salary"] == Decimal("0.00")


# ---------------------------------------------------------------------------
# 7. Discharge period scope: leavers stop after their month; audited safe.
# ---------------------------------------------------------------------------

def test_discharge_skips_leaver_after_departure_month(db_session):
    leaver = _employee(
        db_session, "Left October", "01009009941",
        base_salary=Decimal("3000"), is_active=False,
        status="resigned", archived_at=datetime(2026, 10, 15),
    )

    october = build_discharge(db_session, 10, 2026)
    oct_item = next(i for i in october.items if i.employee_id == leaver.id)
    assert oct_item.departure_day == 15

    november = build_discharge(db_session, 11, 2026)
    assert all(i.employee_id != leaver.id for i in november.items)


def test_discharge_build_never_rewrites_audited_record(db_session):
    employee = _employee(
        db_session, "Audited One", "01009009951", base_salary=Decimal("3000")
    )
    audited = _record(
        db_session, employee, month=10, year=2026, net="999", status="audited"
    )

    discharge = build_discharge(db_session, 10, 2026)
    assert all(i.employee_id != employee.id for i in discharge.items)

    db_session.refresh(audited)
    assert audited.net_salary == Decimal("999")
    assert audited.status == "audited"


# ---------------------------------------------------------------------------
# 8. Financial rules: partial PUT merges; stale writer still gets 409.
# ---------------------------------------------------------------------------

def test_financial_rules_partial_put_merges_and_guards(client, db_session):
    headers = _user(client, db_session, "merge-owner")
    version = client.get("/api/v1/financial-rules", headers=headers).json()["version"]

    first = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14, "expectedVersion": version},
        headers=headers,
    )
    assert first.status_code == 200, first.text

    second = client.put(
        "/api/v1/financial-rules",
        json={"cashierDiscountLimit": 20, "expectedVersion": version + 1},
        headers=headers,
    )
    assert second.status_code == 200, second.text
    # The untouched tax rate survived the second, partial write.
    assert float(second.json()["taxRate"]) == 14.0
    assert float(second.json()["cashierDiscountLimit"]) == 20.0
    assert second.json()["version"] == version + 2

    stale = client.put(
        "/api/v1/financial-rules",
        json={"cashierDiscountLimit": 30, "expectedVersion": version + 1},
        headers=headers,
    )
    assert stale.status_code == 409, stale.text


# ---------------------------------------------------------------------------
# 9. Payroll create conflict, month bounds, export gate + search filter.
# ---------------------------------------------------------------------------

def test_payroll_create_duplicate_is_409_and_month_bounds(client, db_session):
    headers = _user(client, db_session, "create-owner")
    employee = _employee(db_session, "Dup Check", "01009009961")
    _record(db_session, employee, month=11, year=2026)

    duplicate = client.post(
        "/api/v1/payroll",
        json={
            "employeeId": employee.id,
            "employeeNameSnapshot": employee.full_name,
            "periodMonth": 11,
            "periodYear": 2026,
            "netSalary": 500,
        },
        headers=headers,
    )
    assert duplicate.status_code == 409, duplicate.text

    bad_month = client.post(
        "/api/v1/payroll/calculate",
        json={"month": 13, "year": 2026},
        headers=headers,
    )
    assert bad_month.status_code == 422, bad_month.text


def test_payroll_export_matches_page_gate_and_search(client, db_session):
    manager = _user(client, db_session, "export-manager", role="manager")
    accountant = _user(client, db_session, "export-accountant", role="accountant")
    employee = _employee(db_session, "Exportable Person", "01009009971")
    _record(db_session, employee, month=11, year=2026)

    for who, headers in (("manager", manager), ("accountant", accountant)):
        found = client.get(
            "/api/v1/exports/payroll/csv?month=11&year=2026&q=Exportable",
            headers=headers,
        )
        assert found.status_code == 200, (who, found.text)
        assert "Exportable Person" in found.text

        missing = client.get(
            "/api/v1/exports/payroll/csv?month=11&year=2026&q=NoSuchPerson",
            headers=headers,
        )
        assert missing.status_code == 200, (who, missing.text)
        assert "Exportable Person" not in missing.text


# ---------------------------------------------------------------------------
# 10. Closed-shift lock: the previously dead owner rule now bites.
# ---------------------------------------------------------------------------

def test_closed_shift_locks_its_invoices_when_rule_on(db_session):
    import pytest
    from fastapi import HTTPException

    from app.api.v1.endpoints.invoices import _ensure_invoice_shift_unlocked
    from app.models.pos_shift import PosShift
    from app.services.financial_policy import save_financial_policy

    cashier = make_user(db_session, username="lock-cashier", role="cashier")
    closed = PosShift(user_id=cashier.id, status="closed")
    db_session.add(closed)
    db_session.commit()
    db_session.refresh(closed)

    invoice = Invoice(invoice_no="INV-LOCK-1", shift_id=closed.id)

    save_financial_policy(db_session, {"lockInvoicesAfterShiftClose": True})
    db_session.commit()
    with pytest.raises(HTTPException) as excinfo:
        _ensure_invoice_shift_unlocked(db_session, invoice)
    assert excinfo.value.status_code == 409

    # Turning the owner rule off frees the invoice again.
    save_financial_policy(db_session, {"lockInvoicesAfterShiftClose": False})
    db_session.commit()
    _ensure_invoice_shift_unlocked(db_session, invoice)
