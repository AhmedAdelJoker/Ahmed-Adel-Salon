"""Governance of manual payroll adjustments.

`PUT /api/v1/payroll/{id}` is an intentional manual-adjustment feature: it
recomputes `net_salary` from the submitted components, refuses a disagreeing
client net, honours period/paid locks and writes an atomic before/after audit.
This file pins the parity gaps that used to exist only on `POST /api/v1/payroll`
(arbitrary net, no atomic audit, spoofable identity snapshot) plus the
read/audit-only accountant role boundary on payroll writes.
"""

import json

from app.crud.core_business import create_cash_transaction
from app.models.activity_log import ActivityLog
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.payroll_record import PayrollRecord
from tests.helpers import auth_headers, make_user


def _user(client, db_session, username, role):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _employee(db_session, name="Real Employee"):
    employee = Employee(full_name=name, phone_primary="01009998877", job_title="barber", is_active=True)
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def _create_payload(employee, **overrides):
    payload = {
        "employeeId": employee.id,
        "employeeNameSnapshot": employee.full_name,
        "roleSnapshot": "BARBER",
        "periodMonth": 11,
        "periodYear": 2026,
        "baseSalary": 1000,
        "commissionAmount": 200,
        "bonusAmount": 100,
        "deductionAmount": 50,
        "advanceAmount": 150,
        "netSalary": 1100,
    }
    payload.update(overrides)
    return payload


def _create_audits(db_session, record_id):
    return (
        db_session.query(ActivityLog)
        .filter_by(action="create_payroll", entity_type="payroll_record", entity_id=record_id)
        .all()
    )


def test_create_payroll_derives_net_and_rejects_invalid_components(client, db_session):
    headers = _user(client, db_session, "pgov-owner-1", "owner")
    employee = _employee(db_session)

    # A crafted client net (9999) is ignored: net is derived from components.
    resp = client.post(
        "/api/v1/payroll",
        json=_create_payload(employee, netSalary=9999),
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    assert float(resp.json()["netSalary"]) == 1100.0

    # Deleting the record frees the period; a net-only POST cannot invent money.
    db_session.query(PayrollRecord).filter(PayrollRecord.id == resp.json()["id"]).delete()
    db_session.commit()
    net_only = client.post(
        "/api/v1/payroll",
        json={
            "employeeId": employee.id,
            "employeeNameSnapshot": employee.full_name,
            "periodMonth": 11,
            "periodYear": 2026,
            "netSalary": 9999,
        },
        headers=headers,
    )
    assert net_only.status_code == 201, net_only.text
    assert float(net_only.json()["netSalary"]) == 0.0

    db_session.query(PayrollRecord).filter(PayrollRecord.id == net_only.json()["id"]).delete()
    db_session.commit()
    bad = client.post(
        "/api/v1/payroll",
        json=_create_payload(employee, deductionAmount=5000),
        headers=headers,
    )
    assert bad.status_code == 400, bad.text
    assert "cannot exceed" in bad.json()["detail"]

    negative = client.post(
        "/api/v1/payroll",
        json=_create_payload(employee, baseSalary=-1),
        headers=headers,
    )
    assert negative.status_code == 422, negative.text


def test_create_payroll_writes_atomic_audit_log(client, db_session):
    headers = _user(client, db_session, "pgov-owner-2", "owner")
    employee = _employee(db_session)
    resp = client.post("/api/v1/payroll", json=_create_payload(employee), headers=headers)
    assert resp.status_code == 201, resp.text
    rid = resp.json()["id"]

    db_session.expire_all()
    audits = _create_audits(db_session, rid)
    assert len(audits) == 1
    details = json.loads(audits[0].description.split(" [", 1)[0])
    for key in ("base_salary", "commission_amount", "bonus_amount", "deduction_amount", "advance_amount", "net_salary"):
        assert key in details["after"]
    assert float(details["after"]["net_salary"]) == 1100.0

    # A duplicate POST rolls back along with its audit row (no orphan log).
    dup = client.post("/api/v1/payroll", json=_create_payload(employee), headers=headers)
    assert dup.status_code == 409, dup.text
    db_session.expire_all()
    assert len(_create_audits(db_session, rid)) == 1


def test_create_payroll_snapshots_identity_from_employee_master(client, db_session):
    headers = _user(client, db_session, "pgov-owner-3", "owner")
    employee = _employee(db_session, name="Real Name")
    resp = client.post(
        "/api/v1/payroll",
        json=_create_payload(employee, employeeNameSnapshot="Spoofed", roleSnapshot="OWNER"),
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["employeeNameSnapshot"] == "Real Name"
    assert resp.json()["roleSnapshot"] == "BARBER"


def test_payroll_write_roles_exclude_accountant(client, db_session):
    accountant = _user(client, db_session, "pgov-accountant", "accountant")
    manager = _user(client, db_session, "pgov-manager", "manager")
    employee = _employee(db_session)

    # Accountant keeps read/audit access but cannot write payroll figures.
    blocked = client.post("/api/v1/payroll", json=_create_payload(employee), headers=accountant)
    assert blocked.status_code == 403, blocked.text

    manager_created = client.post("/api/v1/payroll", json=_create_payload(employee), headers=manager)
    assert manager_created.status_code == 201, manager_created.text
    rid = manager_created.json()["id"]

    blocked_put = client.put(f"/api/v1/payroll/{rid}", json={"bonusAmount": 500}, headers=accountant)
    assert blocked_put.status_code == 403, blocked_put.text
    assert client.get("/api/v1/payroll", headers=accountant).status_code == 200

    manager_put = client.put(f"/api/v1/payroll/{rid}", json={"bonusAmount": 500}, headers=manager)
    assert manager_put.status_code == 200, manager_put.text
    # 1000 base + 200 commission + 500 bonus - 50 deduction - 150 advance
    assert float(manager_put.json()["netSalary"]) == 1500.0


def test_manual_adjustment_survives_calculate_and_pays_its_derived_net(client, db_session):
    headers = _user(client, db_session, "pgov-owner-4", "owner")
    employee = _employee(db_session)
    # Manual adjustments live on calculated/audited slips — /calculate skips
    # records whose status is not ("cancelled", "draft") (payroll.py:497-499).
    created = client.post(
        "/api/v1/payroll", json=_create_payload(employee, status="calculated"), headers=headers
    )
    assert created.status_code == 201, created.text
    rid = created.json()["id"]

    edited = client.put(f"/api/v1/payroll/{rid}", json={"bonusAmount": 700}, headers=headers)
    assert edited.status_code == 200, edited.text
    assert float(edited.json()["netSalary"]) == 1700.0

    # /calculate skips calculated/audited records — the manual edit is preserved.
    recalc = client.post("/api/v1/payroll/calculate", json={"month": 11, "year": 2026}, headers=headers)
    assert recalc.status_code in (200, 201), recalc.text
    db_session.expire_all()
    assert float(db_session.query(PayrollRecord).filter(PayrollRecord.id == rid).one().net_salary) == 1700.0

    create_cash_transaction(db_session, direction="in", amount=100000.0, transaction_type="opening_balance")
    paid = client.post(f"/api/v1/payroll/{rid}/pay", json={"paymentMethod": "cash"}, headers=headers)
    assert paid.status_code == 200, paid.text
    db_session.expire_all()
    expense = db_session.query(Expense).filter(Expense.reference_id == rid).first()
    assert expense is not None
    assert float(expense.amount) == 1700.0
