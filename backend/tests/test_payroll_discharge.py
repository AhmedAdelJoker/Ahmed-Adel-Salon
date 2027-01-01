"""End-to-end coverage for the Egyptian-style monthly discharge ("كشف الاستحقاقات")."""

from calendar import monthrange
from decimal import Decimal

from app.core.clock import utc_now_naive
from app.crud.core_business import create_cash_transaction
from app.models.employee import Employee
from app.models.salary_discharge import SalaryDischarge
from app.services.payroll_discharge_service import (
    approve_discharge,
    build_discharge,
    pay_discharge,
)
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    make_user(db_session, username="discharge-owner", role="owner")
    return auth_headers(client, username="discharge-owner")


def _employee(db_session, **kwargs):
    fields = dict(full_name="Alex Pro", phone_primary="01009009001", job_title="barber", is_active=True)
    fields.update(kwargs)
    employee = Employee(**fields)
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def _month_for_testing(previous=False):
    today = utc_now_naive()
    if previous:
        if today.month == 1:
            return 11, today.year - 1
        return today.month - 1, today.year
    return today.month, today.year


def _fund(db_session, amount=100000):
    """Put money in the cashbox.

    Paying a sheet now really moves money, so a sheet that pays a salary
    needs a vault to pay from -- otherwise the overdraft guard refuses the
    payout and the test fails for the wrong reason.
    """
    create_cash_transaction(
        db_session,
        direction="in",
        amount=amount,
        transaction_type="opening_balance",
    )


def test_build_generates_sheet_and_rejects_duplicates_after_approval(client, db_session):
    headers = _owner(client, db_session)
    employee = _employee(db_session, base_salary=Decimal("3000"))
    month, year = _month_for_testing()

    response = client.post("/api/v1/payroll/discharges", json={"month": month, "year": year}, headers=headers)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["status"] == "draft"
    assert any(item["employeeNameSnapshot"] == employee.full_name for item in body["items"]), body["items"]
    assert all(float(item["netSalary"]) >= 0 for item in body["items"])

    # Regeneration refreshes the same draft instead of creating a second sheet.
    regen = client.post("/api/v1/payroll/discharges", json={"month": month, "year": year}, headers=headers)
    assert regen.status_code == 201, regen.text
    assert db_session.query(SalaryDischarge).count() == 1

    # Once approved, regeneration and re-approval are rejected by the service.
    discharge = db_session.query(SalaryDischarge).first()
    approve_discharge(db_session, discharge)
    try:
        build_discharge(db_session, month, year)
    except ValueError as exc:
        assert "already approved or paid" in str(exc)
    else:
        raise AssertionError("rebuilding a discharge that is approved should raise")


def test_resignation_uses_day_rate_for_the_departure_day(client, db_session):
    headers = _owner(client, db_session)
    today = utc_now_naive()
    month = today.month
    day_number = 5 if today.day > 5 else 10
    employee = _employee(
        db_session,
        base_salary=Decimal("3000"),
        is_active=False,
        status="resigned",
        archived_at=today.replace(day=day_number),
    )

    discharge = build_discharge(db_session, month, employee.archived_at.year)
    item = next((row for row in discharge.items if row.employee_id == employee.id), None)
    assert item is not None
    assert item.days_worked_in_month == day_number
    assert item.departure_day == day_number

    month_days = monthrange(employee.archived_at.year, month)[1]
    expected_base = Decimal("3000") * Decimal(day_number) / Decimal(month_days)
    assert abs(item.base_salary - expected_base) < Decimal("0.02")
    assert item.net_salary >= 0


def test_pay_and_reject_after_paid(client, db_session):
    headers = _owner(client, db_session)
    employee = _employee(db_session, base_salary=Decimal("2000"), is_active=False)
    month, year = _month_for_testing()
    response = client.post("/api/v1/payroll/discharges", json={"month": month, "year": year}, headers=headers)
    assert response.status_code == 201, response.text
    discharge = db_session.query(SalaryDischarge).first()
    approve_discharge(db_session, discharge)
    db_session.refresh(discharge)
    # Paying the sheet moves the salary out of the vault, so the vault needs
    # the money first.
    _fund(db_session)
    outcome = pay_discharge(db_session, discharge)
    assert outcome["paid_count"] >= 1
    assert discharge.status == "paid"

    again = client.post(f"/api/v1/payroll/discharges/{discharge.id}/pay", headers=headers)
    assert again.status_code == 400
    redo = client.post(f"/api/v1/payroll/discharges/{discharge.id}/approve", headers=headers)
    assert redo.status_code == 400


def test_approve_and_cancel_endpoints(client, db_session):
    headers = _owner(client, db_session)
    _employee(db_session, base_salary=Decimal("4000"), is_active=False)
    month, year = _month_for_testing()
    response = client.post("/api/v1/payroll/discharges", json={"month": month, "year": year}, headers=headers)
    assert response.status_code == 201, response.text
    discharge = db_session.query(SalaryDischarge).first()
    assert discharge.status == "draft"

    cancel = client.post(f"/api/v1/payroll/discharges/{discharge.id}/cancel", headers=headers)
    assert cancel.status_code == 200, cancel.text
    db_session.expire_all()
    assert discharge.status == "cancelled"
    cancelled_again = client.post(f"/api/v1/payroll/discharges/{discharge.id}/cancel", headers=headers)
    assert cancelled_again.status_code == 400


def test_locked_payroll_period_blocks_discharge_build_and_approve(client, db_session):
    """A sealed payroll period must not be rewritten through the discharge API.

    The regular payroll endpoints call `ensure_payroll_period_open`; discharge
    build/approve write the same `payroll_records` and must honour the same lock
    (rather than forcing a 400 only via the month-elapsed check).
    """
    headers = _owner(client, db_session)
    _employee(db_session, base_salary=Decimal("3000"), is_active=False)
    # A past month so `_require_month_elapsed` passes on approve and a 400 can
    # only come from the period lock.
    month, year = _month_for_testing(previous=True)

    created = client.post("/api/v1/payroll/discharges", json={"month": month, "year": year}, headers=headers)
    assert created.status_code == 201, created.text
    discharge_id = created.json()["id"]

    lock = client.post(
        f"/api/v1/payroll/periods/{year}/{month}/lock", json={"reason": "close"}, headers=headers
    )
    assert lock.status_code == 200, lock.text

    rebuild = client.post("/api/v1/payroll/discharges", json={"month": month, "year": year}, headers=headers)
    assert rebuild.status_code == 400, rebuild.text
    assert "locked" in rebuild.json()["detail"].lower()

    approved = client.post(f"/api/v1/payroll/discharges/{discharge_id}/approve", headers=headers)
    assert approved.status_code == 400, approved.text
    assert "locked" in approved.json()["detail"].lower()
    db_session.expire_all()
    assert (
        db_session.query(SalaryDischarge).filter(SalaryDischarge.id == discharge_id).first().status
        == "draft"
    )
