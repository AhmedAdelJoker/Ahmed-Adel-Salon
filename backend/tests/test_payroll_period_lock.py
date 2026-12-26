"""Payroll period lock (compliance close) contract.

A locked period refuses every money-moving change: calculate, create,
pay, financial edit, audit, cancel and advances dated inside it. Notes
stay editable (evidence, not figures). Unlocking is owner/admin only,
double-lock is a 409, and unlocking an open period is a 404.
"""

from decimal import Decimal

from app.crud.core_business import create_cash_transaction
from app.models.employee import Employee
from app.models.payroll_record import PayrollRecord
from tests.helpers import auth_headers, make_user


def _user(client, db_session, username, role="owner"):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _employee(db_session, name="Lock Employee", phone="01009006601", **kwargs):
    employee = Employee(full_name=name, phone_primary=phone, job_title="barber", is_active=True, **kwargs)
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
        commission_amount=Decimal("0"),
        bonus_amount=Decimal("0"),
        deduction_amount=Decimal("0"),
        advance_amount=Decimal("0"),
        net_salary=Decimal(net),
        status=status,
        **kwargs,
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)
    return record


def _fund(db_session):
    create_cash_transaction(
        db_session, direction="in", amount=100000, transaction_type="opening_balance"
    )


def test_lock_lifecycle_and_gates(client, db_session):
    headers = _user(client, db_session, "lock-owner")
    _fund(db_session)
    employee = _employee(db_session)
    record = _record(db_session, employee)

    status = client.get("/api/v1/payroll/periods/2026/11/lock", headers=headers)
    assert status.status_code == 200, status.text
    assert status.json()["locked"] is False

    locked = client.post(
        "/api/v1/payroll/periods/2026/11/lock", json={"reason": "closed"}, headers=headers
    )
    assert locked.status_code == 200, locked.text
    assert locked.json()["locked"] is True
    assert locked.json()["reason"] == "closed"

    again = client.post("/api/v1/payroll/periods/2026/11/lock", json={}, headers=headers)
    assert again.status_code == 409

    # Calculate / create / pay / edit / cancel are all refused while sealed.
    calc = client.post("/api/v1/payroll/calculate", json={"month": 11, "year": 2026}, headers=headers)
    assert calc.status_code == 400 and "locked" in calc.json()["detail"]

    created = client.post(
        "/api/v1/payroll",
        json={
            "employeeId": employee.id,
            "employeeNameSnapshot": employee.full_name,
            "periodMonth": 11,
            "periodYear": 2026,
            "baseSalary": 100,
            "netSalary": 100,
        },
        headers=headers,
    )
    assert created.status_code == 400

    paid = client.post(f"/api/v1/payroll/{record.id}/pay", json={}, headers=headers)
    assert paid.status_code == 400 and "locked" in paid.json()["detail"]

    edited = client.put(
        f"/api/v1/payroll/{record.id}", json={"base_salary": 2000}, headers=headers
    )
    assert edited.status_code == 400 and "locked" in edited.json()["detail"]

    # Notes are evidence, not figures: still editable under the lock.
    noted = client.put(f"/api/v1/payroll/{record.id}", json={"notes": "sealed"}, headers=headers)
    assert noted.status_code == 200, noted.text
    assert noted.json()["notes"] == "sealed"

    audited = client.post(f"/api/v1/payroll/{record.id}/audit", headers=headers)
    assert audited.status_code == 400

    cancelled = client.post(f"/api/v1/payroll/{record.id}/cancel", headers=headers)
    assert cancelled.status_code == 400

    advance = client.post(
        "/api/v1/salary-advances",
        json={"employee_id": employee.id, "amount": 100, "advance_date": "2026-11-15T10:00:00"},
        headers=headers,
    )
    assert advance.status_code == 400 and "locked" in advance.json()["detail"]

    # Unlock is owner/admin only.
    manager = _user(client, db_session, "lock-manager", role="manager")
    forbidden = client.post("/api/v1/payroll/periods/2026/11/unlock", headers=manager)
    assert forbidden.status_code == 403

    unlocked = client.post("/api/v1/payroll/periods/2026/11/unlock", headers=headers)
    assert unlocked.status_code == 200, unlocked.text
    assert unlocked.json()["locked"] is False

    missing = client.post("/api/v1/payroll/periods/2026/11/unlock", headers=headers)
    assert missing.status_code == 404

    # Open again: calculation flows.
    calc_ok = client.post("/api/v1/payroll/calculate", json={"month": 11, "year": 2026}, headers=headers)
    assert calc_ok.status_code == 200, calc_ok.text
