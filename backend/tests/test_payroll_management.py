"""Payroll management contract: scoping, locks, atomic bulk pay, insights.

These cover the behaviours the redesigned page depends on. They are written
against the HTTP surface rather than the ORM because the bugs they guard were
contract bugs (a filter ignored, a lock missing, a page size silently discarded).
"""

from datetime import datetime, timedelta
from decimal import Decimal

from app.crud.core_business import create_cash_transaction, get_cash_balance
from app.models.activity_log import ActivityLog
from app.models.approval_event import ApprovalEvent
from app.models.cash_transaction import CashTransaction
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.month_closure import MonthClosure
from app.models.payroll_record import PayrollRecord
from app.models.salary_advance import SalaryAdvance
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    make_user(db_session, username="payroll-owner", role="owner")
    return auth_headers(client, username="payroll-owner")


def _employee(db_session, name="Payroll Employee", phone="01009009000", **kwargs):
    employee = Employee(full_name=name, phone_primary=phone, job_title="barber", is_active=True, **kwargs)
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def _money(value):
    return Decimal(str(value))


def _record(db_session, employee, *, month=11, year=2026, net="1000", status="calculated", **kwargs):
    record = PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name,
        role_snapshot="BARBER",
        period_month=month,
        period_year=year,
        base_salary=_money(kwargs.pop("base_salary", net)),
        commission_amount=_money(kwargs.pop("commission_amount", 0)),
        bonus_amount=_money(kwargs.pop("bonus_amount", 0)),
        deduction_amount=_money(kwargs.pop("deduction_amount", 0)),
        advance_amount=_money(kwargs.pop("advance_amount", 0)),
        net_salary=_money(net),
        status=status,
        **kwargs,
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)
    return record


def _fund(db_session, amount=100000, user_id=None):
    create_cash_transaction(
        db_session,
        direction="in",
        amount=amount,
        transaction_type="opening_balance",
        user_id=user_id,
    )


def test_summary_excludes_cancelled_and_honours_employee_scope(client, db_session):
    headers = _owner(client, db_session)
    first = _employee(db_session, "First Employee", "01009009001")
    second = _employee(db_session, "Second Employee", "01009009002")
    third = _employee(db_session, "Cancelled Employee", "01009009003")

    _record(db_session, first, net="1000", status="calculated")
    _record(db_session, second, net="2000", status="paid")
    _record(db_session, third, net="5000", status="cancelled")

    response = client.get("/api/v1/payroll/summary?month=11&year=2026", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()

    assert float(body["totalNetSalary"]) == 3000.0
    assert float(body["paidTotal"]) == 2000.0
    assert float(body["unpaidTotal"]) == 1000.0
    assert body["employeesCount"] == 2
    assert body["paidCount"] == 1
    assert body["unpaidCount"] == 1
    assert body["cancelledCount"] == 1
    assert float(body["averageNetSalary"]) == 1500.0

    scoped = client.get(
        f"/api/v1/payroll/summary?month=11&year=2026&employee_id={first.id}",
        headers=headers,
    )
    assert scoped.status_code == 200, scoped.text
    scoped_body = scoped.json()
    assert float(scoped_body["totalNetSalary"]) == 1000.0
    assert scoped_body["employeesCount"] == 1
    assert scoped_body["cancelledCount"] == 0


def test_list_accepts_size_alias_and_paginates_with_headers(client, db_session):
    headers = _owner(client, db_session)
    employees = [
        _employee(db_session, f"Page Employee {index}", f"0100900901{index}")
        for index in range(1, 4)
    ]
    for employee, net, status in zip(employees, ("300", "100", "200"), ("calculated", "paid", "audited")):
        _record(db_session, employee, net=net, status=status)

    response = client.get(
        "/api/v1/payroll?month=11&year=2026&page=2&size=1&sort=net_salary",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert response.headers["X-Total-Count"] == "3"
    assert response.headers["X-Page-Size"] == "1"
    assert response.headers["X-Page"] == "2"
    body = response.json()
    assert len(body) == 1
    assert float(body[0]["netSalary"]) == 200.0


def test_list_search_and_status_filter(client, db_session):
    headers = _owner(client, db_session)
    first = _employee(db_session, "Nour Hassan", "01009009013")
    second = _employee(db_session, "Mona Adel", "01009009014")
    _record(db_session, first, net="700", status="calculated")
    _record(db_session, second, net="900", status="paid")

    search = client.get("/api/v1/payroll?month=11&year=2026&q=nour", headers=headers)
    assert search.status_code == 200, search.text
    assert [row["employeeNameSnapshot"] for row in search.json()] == ["Nour Hassan"]

    filtered = client.get("/api/v1/payroll?month=11&year=2026&status=paid", headers=headers)
    assert filtered.status_code == 200, filtered.text
    assert [row["employeeNameSnapshot"] for row in filtered.json()] == ["Mona Adel"]

    invalid = client.get("/api/v1/payroll?month=11&year=2026&status=nope", headers=headers)
    assert invalid.status_code == 400


def test_paid_record_cannot_be_cancelled(client, db_session):
    headers = _owner(client, db_session)
    employee = _employee(db_session)
    record = _record(db_session, employee, net="1000", status="paid")

    response = client.post(f"/api/v1/payroll/{record.id}/cancel", headers=headers)
    assert response.status_code == 400
    db_session.refresh(record)
    assert record.status == "paid"


def test_cancelled_record_cannot_be_paid_or_recancelled(client, db_session):
    headers = _owner(client, db_session)
    employee = _employee(db_session)
    record = _record(db_session, employee, net="1000", status="cancelled")

    response = client.post(f"/api/v1/payroll/{record.id}/pay", headers=headers)
    assert response.status_code == 400
    again = client.post(f"/api/v1/payroll/{record.id}/cancel", headers=headers)
    assert again.status_code == 400
    db_session.refresh(record)
    assert record.status == "cancelled"


def test_paid_record_is_locked_but_notes_remain_editable(client, db_session):
    headers = _owner(client, db_session)
    employee = _employee(db_session)
    record = _record(db_session, employee, net="1000", status="paid")

    blocked = client.put(
        f"/api/v1/payroll/{record.id}",
        json={"base_salary": 1200, "net_salary": 1200},
        headers=headers,
    )
    assert blocked.status_code == 400

    notes = client.put(f"/api/v1/payroll/{record.id}", json={"notes": "paid adjustment note"}, headers=headers)
    assert notes.status_code == 200, notes.text
    assert notes.json()["notes"] == "paid adjustment note"


def test_update_recomputes_net_from_components(client, db_session):
    headers = _owner(client, db_session)
    employee = _employee(db_session)
    record = _record(
        db_session,
        employee,
        base_salary="1000",
        commission_amount="200",
        bonus_amount="100",
        deduction_amount="50",
        advance_amount="150",
        net="1100",
    )

    response = client.put(
        f"/api/v1/payroll/{record.id}",
        json={"base_salary": 1200},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert float(body["netSalary"]) == 1300.0

    mismatched = client.put(
        f"/api/v1/payroll/{record.id}",
        json={"net_salary": 9999},
        headers=headers,
    )
    assert mismatched.status_code == 400


def test_bulk_pay_is_atomic(client, db_session):
    headers = _owner(client, db_session)
    first = _employee(db_session, "Bulk One", "01009009015")
    second = _employee(db_session, "Bulk Two", "01009009016")
    one = _record(db_session, first, net="1000", status="calculated")
    two = _record(db_session, second, net="2000", status="audited")
    _fund(db_session)

    paid = client.post(
        "/api/v1/payroll/pay-bulk",
        json={"ids": [one.id, two.id], "payment_method": "cash"},
        headers=headers,
    )
    assert paid.status_code == 200, paid.text
    assert paid.json()["paidCount"] == 2
    assert float(paid.json()["totalAmount"]) == 3000.0
    assert db_session.query(Expense).count() == 2

    pending = _record(db_session, first, month=12, net="500", status="calculated")
    rejected = client.post(
        "/api/v1/payroll/pay-bulk",
        json={"ids": [two.id, pending.id], "payment_method": "cash"},
        headers=headers,
    )
    assert rejected.status_code == 400
    db_session.refresh(pending)
    assert pending.status == "calculated"

    missing = client.post(
        "/api/v1/payroll/pay-bulk",
        json={"ids": [999999], "payment_method": "cash"},
        headers=headers,
    )
    assert missing.status_code == 404


def test_closed_month_rejects_payroll_payment_without_payroll_or_cash_mutation(
    client, db_session, monkeypatch
):
    headers = _owner(client, db_session)
    employee = _employee(db_session)
    record = _record(
        db_session,
        employee,
        month=1,
        year=2025,
        base_salary="1000",
        advance_amount="300",
        net="700",
        status="calculated",
    )
    advance = SalaryAdvance(
        employee_id=employee.id,
        amount=Decimal("300"),
        advance_date=datetime(2025, 1, 10),
        is_deducted=False,
    )
    db_session.add(advance)
    db_session.commit()
    db_session.refresh(advance)
    _fund(db_session)
    db_session.add(
        MonthClosure(
            year=2025,
            month=1,
            closed_at=datetime(2025, 2, 1),
        )
    )
    db_session.commit()
    monkeypatch.setattr(
        "app.api.v1.endpoints.payroll.salon_now",
        lambda: datetime(2025, 1, 20, 12),
    )
    balance_before = get_cash_balance(db_session, "cash")
    cash_count_before = db_session.query(CashTransaction).count()

    response = client.post(f"/api/v1/payroll/{record.id}/pay", headers=headers)

    assert response.status_code == 400, response.text
    assert "معتمد" in response.json()["detail"]
    db_session.expire_all()
    record = db_session.query(PayrollRecord).filter_by(id=record.id).one()
    advance = db_session.query(SalaryAdvance).filter_by(id=advance.id).one()
    assert record.status == "calculated"
    assert record.payment_date is None
    assert record.payment_method is None
    assert record.expense_id is None
    assert record.net_salary == Decimal("700")
    assert advance.is_deducted is False
    assert advance.payroll_record_id is None
    assert db_session.query(Expense).count() == 0
    assert db_session.query(CashTransaction).count() == cash_count_before
    assert get_cash_balance(db_session, "cash") == balance_before


def test_audit_endpoint_is_logged_and_locks_paid(client, db_session):
    headers = _owner(client, db_session)
    employee = _employee(db_session)
    record = _record(db_session, employee, status="calculated")

    response = client.post(f"/api/v1/payroll/{record.id}/audit", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "audited"
    assert (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "audit_payroll", ActivityLog.entity_id == record.id)
        .count()
        == 1
    )
    assert (
        db_session.query(ApprovalEvent)
        .filter(ApprovalEvent.kind == "payroll", ApprovalEvent.source_id == record.id)
        .count()
        == 1
    )

    paid = _record(db_session, employee, month=12, status="paid")
    blocked = client.post(f"/api/v1/payroll/{paid.id}/audit", headers=headers)
    assert blocked.status_code == 400

    # A draft was never computed: auditing it would seal figures that
    # `calculate` then refuses to recompute.
    draft = _record(db_session, employee, month=10, status="draft")
    refused = client.post(f"/api/v1/payroll/{draft.id}/audit", headers=headers)
    assert refused.status_code == 409, refused.text
    db_session.refresh(draft)
    assert draft.status == "draft"


def test_pay_settles_only_the_advances_the_payslip_covered(client, db_session):
    headers = _owner(client, db_session)
    employee = _employee(db_session)
    record = _record(db_session, employee, net="700", status="calculated", advance_amount="300")
    _fund(db_session)

    # The advances have to sit INSIDE the payslip's period: an advance is
    # settled by the payslip that covers the period it was taken in, so one
    # dated before November belongs to October's payslip and would not be
    # settled here at all. Fixed dates keep the test independent of when it runs.
    first = SalaryAdvance(
        employee_id=employee.id,
        amount=Decimal("100"),
        advance_date=datetime(2026, 11, 5),
        is_deducted=False,
    )
    second = SalaryAdvance(
        employee_id=employee.id,
        amount=Decimal("200"),
        advance_date=datetime(2026, 11, 10),
        is_deducted=False,
    )
    third = SalaryAdvance(
        employee_id=employee.id,
        amount=Decimal("400"),
        advance_date=datetime(2026, 11, 15),
        is_deducted=False,
    )
    db_session.add_all([first, second, third])
    db_session.commit()
    for advance in (first, second, third):
        db_session.refresh(advance)

    response = client.post(f"/api/v1/payroll/{record.id}/pay", headers=headers)
    assert response.status_code == 200, response.text

    db_session.refresh(first)
    db_session.refresh(second)
    db_session.refresh(third)
    assert first.is_deducted is True
    assert second.is_deducted is True
    assert third.is_deducted is False
    assert third.payroll_record_id is None


def test_insights_are_consistent_with_the_records(client, db_session):
    headers = _owner(client, db_session)
    first = _employee(db_session, "Top Earner", "01009009017")
    second = _employee(db_session, "Second Earner", "01009009018")
    third = _employee(db_session, "Cancelled Earner", "01009009019")
    _record(
        db_session,
        first,
        base_salary="2000",
        commission_amount="300",
        bonus_amount="100",
        deduction_amount="50",
        advance_amount="150",
        net="2200",
        status="paid",
        payment_method="card",
    )
    _record(db_session, second, net="900", status="calculated")
    _record(db_session, third, net="8000", status="cancelled")

    today = datetime.utcnow()
    db_session.add(
        SalaryAdvance(
            employee_id=first.id,
            amount=Decimal("50"),
            advance_date=today - timedelta(days=5),
            is_deducted=False,
        )
    )
    db_session.add(
        SalaryAdvance(
            employee_id=second.id,
            amount=Decimal("120"),
            advance_date=today - timedelta(days=75),
            is_deducted=False,
        )
    )
    db_session.commit()

    response = client.get("/api/v1/payroll/insights?month=11&year=2026", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["headcount"] == 2
    assert body["paidCount"] == 1
    assert body["unpaidCount"] == 1
    assert body["cancelledCount"] == 1
    assert body["topEarners"][0]["name"] == "Top Earner"
    assert float(body["composition"]["net"]) == 3100.0
    assert float(body["composition"]["gross"]) == 3300.0
    assert body["paymentMethods"][0]["method"] == "card"
    assert float(body["paymentMethods"][0]["amount"]) == 2200.0
    assert body["pendingAdvancesCount"] == 2
    buckets = {row["bucket"]: row for row in body["advanceAging"]}
    assert buckets["0-30"]["count"] == 1
    assert buckets["61-90"]["count"] == 1
    assert float(buckets["61-90"]["amount"]) == 120.0
