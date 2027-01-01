"""Read/audit-only accountant boundary across the payroll surface.

`backend/app/api/deps.py:65-68` declares the accountant read/audit only while
payroll decisions stay with owner/admin. After narrowing POST/PUT /payroll,
several payroll-adjacent write endpoints still admitted accountants — letting
them recalculate figures, seal periods, build/approve discharge sheets and move
cash via salary advances. This pins the complete write boundary while keeping
every read/audit endpoint open to accountants.
"""

from calendar import monthrange

from app.crud.core_business import create_cash_transaction
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.payroll_period_lock import PayrollPeriodLock
from app.models.payroll_record import PayrollRecord
from app.models.salary_advance import SalaryAdvance
from app.models.salary_discharge import SalaryDischarge
from tests.helpers import auth_headers, make_user


def _user(client, db_session, username, role):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _employee(db_session, phone="01007776655"):
    employee = Employee(
        full_name="Payroll Readonly Emp",
        phone_primary=phone,
        job_title="barber",
        is_active=True,
    )
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def _previous_month():
    from app.core.clock import utc_now_naive

    today = utc_now_naive()
    if today.month == 1:
        return 11, today.year - 1
    return today.month - 1, today.year


def test_accountant_cannot_calculate_payroll(client, db_session):
    accountant = _user(client, db_session, "ro-acct-1", "accountant")
    manager = _user(client, db_session, "ro-mgr-1", "manager")
    _employee(db_session)

    blocked = client.post("/api/v1/payroll/calculate", json={"month": 11, "year": 2026}, headers=accountant)
    assert blocked.status_code == 403, blocked.text
    assert db_session.query(PayrollRecord).count() == 0

    allowed = client.post("/api/v1/payroll/calculate", json={"month": 11, "year": 2026}, headers=manager)
    assert allowed.status_code in (200, 201), allowed.text
    assert db_session.query(PayrollRecord).count() >= 1


def test_accountant_cannot_lock_or_unlock_payroll_period(client, db_session):
    accountant = _user(client, db_session, "ro-acct-2", "accountant")
    manager = _user(client, db_session, "ro-mgr-2", "manager")
    owner = _user(client, db_session, "ro-owner-2", "owner")

    blocked = client.post("/api/v1/payroll/periods/2026/11/lock", json={"reason": "close"}, headers=accountant)
    assert blocked.status_code == 403, blocked.text
    assert db_session.query(PayrollPeriodLock).filter_by(period_year=2026, period_month=11).first() is None

    assert client.get("/api/v1/payroll/periods/2026/11/lock", headers=accountant).status_code == 200
    assert client.post("/api/v1/payroll/periods/2026/11/lock", json={"reason": "close"}, headers=manager).status_code == 200
    assert client.post("/api/v1/payroll/periods/2026/11/unlock", headers=accountant).status_code == 403
    assert client.post("/api/v1/payroll/periods/2026/11/unlock", headers=owner).status_code == 200


def test_accountant_cannot_send_whatsapp_payslip(client, db_session, monkeypatch):
    accountant = _user(client, db_session, "ro-acct-3", "accountant")
    owner = _user(client, db_session, "ro-owner-3", "owner")
    employee = _employee(db_session)
    record = PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name,
        role_snapshot="BARBER",
        period_month=11,
        period_year=2026,
        base_salary=1000,
        net_salary=1000,
        status="paid",
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)

    calls = []
    monkeypatch.setattr(
        "app.services.meta_whatsapp_service.upload_and_send_pdf",
        lambda *args, **kwargs: calls.append((args, kwargs)),
    )
    blocked = client.post(f"/api/v1/payroll/{record.id}/send-whatsapp", headers=accountant)
    assert blocked.status_code == 403, blocked.text
    assert calls == []

    allowed = client.post(f"/api/v1/payroll/{record.id}/send-whatsapp", headers=owner)
    assert allowed.status_code == 200, allowed.text
    assert len(calls) == 1


def test_accountant_cannot_write_discharges(client, db_session):
    accountant = _user(client, db_session, "ro-acct-4", "accountant")
    manager = _user(client, db_session, "ro-mgr-4", "manager")
    owner = _user(client, db_session, "ro-owner-4", "owner")
    _employee(db_session)
    month, year = _previous_month()

    blocked = client.post("/api/v1/payroll/discharges", json={"month": month, "year": year}, headers=accountant)
    assert blocked.status_code == 403, blocked.text
    assert db_session.query(SalaryDischarge).count() == 0

    created = client.post("/api/v1/payroll/discharges", json={"month": month, "year": year}, headers=manager)
    assert created.status_code == 201, created.text
    did = created.json()["id"]
    assert client.get("/api/v1/payroll/discharges", headers=accountant).status_code == 200
    assert client.get(f"/api/v1/payroll/discharges/{did}", headers=accountant).status_code == 200

    # Manager created; owner approves (Maker-checker) — accountant blocked.
    assert client.post(f"/api/v1/payroll/discharges/{did}/approve", headers=accountant).status_code == 403
    owner_approve = client.post(f"/api/v1/payroll/discharges/{did}/approve", headers=owner)
    assert owner_approve.status_code == 200, owner_approve.text

    created_2 = client.post(
        "/api/v1/payroll/discharges", json={"month": month - 1 if month > 1 else 12, "year": year}, headers=manager
    )
    assert created_2.status_code == 201, created_2.text
    did_2 = created_2.json()["id"]
    assert client.post(f"/api/v1/payroll/discharges/{did_2}/cancel", headers=accountant).status_code == 403
    assert client.post(f"/api/v1/payroll/discharges/{did_2}/cancel", headers=owner).status_code == 200


def test_accountant_cannot_write_salary_advances(client, db_session):
    accountant = _user(client, db_session, "ro-acct-5", "accountant")
    owner = _user(client, db_session, "ro-owner-5", "owner")
    employee = _employee(db_session)
    create_cash_transaction(db_session, direction="in", amount=10000.0, transaction_type="opening_balance")
    payload = {"employeeId": employee.id, "amount": 100, "description": "سلفة اختبار"}

    blocked = client.post("/api/v1/salary-advances", json=payload, headers=accountant)
    assert blocked.status_code == 403, blocked.text
    assert db_session.query(SalaryAdvance).count() == 0
    assert client.get("/api/v1/salary-advances", headers=accountant).status_code == 200

    created = client.post("/api/v1/salary-advances", json=payload, headers=owner)
    assert created.status_code == 201, created.text
    aid = created.json()["id"]
    assert db_session.query(Expense).filter_by(reference_type="salary_advance", reference_id=aid).count() == 1

    assert client.delete(f"/api/v1/salary-advances/{aid}", headers=accountant).status_code == 403
    assert client.delete(f"/api/v1/salary-advances/{aid}", headers=owner).status_code == 204


def test_accountant_reads_stay_open_across_payroll_surface(client, db_session):
    accountant = _user(client, db_session, "ro-acct-6", "accountant")
    endpoints = [
        ("GET", "/api/v1/payroll"),
        ("GET", "/api/v1/payroll/all"),
        ("GET", "/api/v1/payroll/summary?month=11&year=2026"),
        ("GET", "/api/v1/payroll/insights?month=11&year=2026"),
        ("GET", "/api/v1/payroll/archive"),
        ("GET", "/api/v1/payroll/analytics/monthly"),
        ("GET", "/api/v1/payroll/period-locks"),
        ("GET", "/api/v1/payroll/exchange-rates"),
        ("GET", "/api/v1/payroll/anomalies?month=11&year=2026"),
        ("GET", "/api/v1/payroll/discharges"),
        ("GET", "/api/v1/salary-advances"),
    ]
    for method, url in endpoints:
        resp = client.request(method, url, headers=accountant)
        assert resp.status_code == 200, f"{method} {url}: {resp.status_code} {resp.text}"
