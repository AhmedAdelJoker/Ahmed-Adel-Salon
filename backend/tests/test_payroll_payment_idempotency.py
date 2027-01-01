"""Idempotency for payroll payment endpoints (P2).

Double payment is already prevented by `_pay_record`'s atomic status claim and
the cashbox's unique live reference. The gap addressed here is replay semantics:
with an optional `idempotency_key`, a retried payment returns the ORIGINAL
result (200) instead of a 400 "already paid", while a different intent under the
same key returns 409. Keyless requests keep the exact existing behaviour.
"""

import json
from decimal import Decimal

from app.crud.core_business import create_cash_transaction
from app.models.cash_transaction import CashTransaction
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.activity_log import ActivityLog
from app.models.payroll_period_lock import PayrollPeriodLock
from app.models.payroll_record import PayrollRecord
from tests.helpers import auth_headers, make_user


def _user(client, db_session, username, role="owner"):
    user = make_user(db_session, username=username, password="Ownerpass1", role=role)
    return user, auth_headers(client, username=username, password="Ownerpass1")


def _employee(db_session, phone="01008887766"):
    emp = Employee(full_name="Pay Emp", phone_primary=phone, job_title="barber", is_active=True)
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    return emp


def _record(db_session, employee, month=11, year=2026, net="1000", status="calculated"):
    rec = PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name,
        role_snapshot="BARBER",
        period_month=month,
        period_year=year,
        base_salary=Decimal(net),
        net_salary=Decimal(net),
        status=status,
    )
    db_session.add(rec)
    db_session.commit()
    db_session.refresh(rec)
    return rec


def _fund(db_session, amount=100000.0):
    create_cash_transaction(db_session, direction="in", amount=amount, transaction_type="opening_balance")


def _audit_details(db_session, action):
    from app.core.payroll_idempotency import parse_audit_description
    rows = (
        db_session.query(ActivityLog)
        .filter_by(action=action)
        .order_by(ActivityLog.id)
        .all()
    )
    return [parse_audit_description(r.description) for r in rows]


def test_single_pay_replay_returns_original_result_without_second_movement(client, db_session):
    owner, headers = _user(client, db_session, "pp-owner-1")
    emp = _employee(db_session)
    rec = _record(db_session, emp)
    _fund(db_session)

    body = {"payment_method": "cash", "idempotency_key": "pay-key-1"}
    first = client.post(f"/api/v1/payroll/{rec.id}/pay", json=body, headers=headers)
    assert first.status_code == 200, first.text
    db_session.expire_all()
    expense_ids = [e.id for e in db_session.query(Expense).all()]
    cash_ids = [c.id for c in db_session.query(CashTransaction).all()]

    replay = client.post(f"/api/v1/payroll/{rec.id}/pay", json=body, headers=headers)
    assert replay.status_code == 200, replay.text
    assert replay.json() == first.json()

    db_session.expire_all()
    assert [e.id for e in db_session.query(Expense).all()] == expense_ids
    assert [c.id for c in db_session.query(CashTransaction).all()] == cash_ids
    details = _audit_details(db_session, "pay_payroll")
    assert len(details) == 1
    assert details[0]["idempotency_key"] == "pay-key-1"
    assert len(details[0]["request_fingerprint"]) == 64
    assert details[0]["response"]["id"] == rec.id


def test_single_pay_key_conflict_on_method_or_record(client, db_session):
    _, headers = _user(client, db_session, "pp-owner-2")
    emp = _employee(db_session)
    rec_a = _record(db_session, emp, net="1000")
    rec_b = _record(db_session, emp, month=10, net="2000")
    _fund(db_session)

    key = "pay-key-2"
    assert client.post(f"/api/v1/payroll/{rec_a.id}/pay", json={"payment_method": "cash", "idempotency_key": key}, headers=headers).status_code == 200

    conflict_method = client.post(f"/api/v1/payroll/{rec_a.id}/pay", json={"payment_method": "card", "idempotency_key": key}, headers=headers)
    assert conflict_method.status_code == 409, conflict_method.text
    assert "مفتاح عدم التكرار" in conflict_method.json()["detail"]

    conflict_record = client.post(f"/api/v1/payroll/{rec_b.id}/pay", json={"payment_method": "cash", "idempotency_key": key}, headers=headers)
    assert conflict_record.status_code == 409, conflict_record.text
    assert db_session.query(Expense).count() == 1


def test_single_pay_no_key_still_400_on_double_pay(client, db_session):
    _, headers = _user(client, db_session, "pp-owner-3")
    emp = _employee(db_session)
    rec = _record(db_session, emp)
    _fund(db_session)

    assert client.post(f"/api/v1/payroll/{rec.id}/pay", json={"payment_method": "cash"}, headers=headers).status_code == 200
    again = client.post(f"/api/v1/payroll/{rec.id}/pay", json={"payment_method": "cash"}, headers=headers)
    assert again.status_code == 400
    assert db_session.query(Expense).count() == 1


def test_single_pay_key_replays_even_after_period_sealed(client, db_session):
    _, headers = _user(client, db_session, "pp-owner-4")
    emp = _employee(db_session)
    rec = _record(db_session, emp)
    _fund(db_session)
    body = {"payment_method": "cash", "idempotency_key": "pay-key-4"}
    first = client.post(f"/api/v1/payroll/{rec.id}/pay", json=body, headers=headers)
    assert first.status_code == 200, first.text

    db_session.add(PayrollPeriodLock(period_year=2026, period_month=11, locked_by_id=1))
    db_session.commit()

    replay = client.post(f"/api/v1/payroll/{rec.id}/pay", json=body, headers=headers)
    assert replay.status_code == 200, replay.text
    assert replay.json() == first.json()


def test_single_pay_failed_attempt_does_not_store_key(client, db_session):
    _, headers = _user(client, db_session, "pp-owner-5")
    emp = _employee(db_session)
    rec = _record(db_session, emp)
    # No cash funded -> overdraft failure, no audit row stored.
    body = {"payment_method": "cash", "idempotency_key": "pay-key-5"}
    failed = client.post(f"/api/v1/payroll/{rec.id}/pay", json=body, headers=headers)
    assert failed.status_code == 400, failed.text
    assert db_session.query(ActivityLog).filter_by(action="pay_payroll").count() == 0

    _fund(db_session)
    paid = client.post(f"/api/v1/payroll/{rec.id}/pay", json=body, headers=headers)
    assert paid.status_code == 200, paid.text


def test_bulk_pay_replay_and_conflict(client, db_session):
    _, headers = _user(client, db_session, "pp-owner-6")
    emp = _employee(db_session)
    rec_a = _record(db_session, emp, net="1000")
    rec_b = _record(db_session, emp, month=10, net="2000")
    _fund(db_session)

    body = {"ids": [rec_a.id, rec_b.id], "paymentMethod": "cash", "idempotencyKey": "bulk-key-1"}
    first = client.post("/api/v1/payroll/pay-bulk", json=body, headers=headers)
    assert first.status_code == 200, first.text
    db_session.expire_all()
    expense_ids = [e.id for e in db_session.query(Expense).all()]

    replay = client.post("/api/v1/payroll/pay-bulk", json=body, headers=headers)
    assert replay.status_code == 200, replay.text
    assert replay.json() == first.json()

    conflict = client.post(
        "/api/v1/payroll/pay-bulk",
        json={"ids": [rec_a.id], "paymentMethod": "cash", "idempotencyKey": "bulk-key-1"},
        headers=headers,
    )
    assert conflict.status_code == 409, conflict.text

    db_session.expire_all()
    assert [e.id for e in db_session.query(Expense).all()] == expense_ids
    details = _audit_details(db_session, "pay_payroll_bulk")
    assert len(details) == 1
    assert details[0]["idempotency_key"] == "bulk-key-1"
    assert len(details[0]["request_fingerprint"]) == 64
    assert details[0]["response"]["paidCount"] == 2


def test_cross_action_key_reuse_returns_409(client, db_session):
    _, headers = _user(client, db_session, "pp-owner-7")
    emp = _employee(db_session)
    rec = _record(db_session, emp)
    _fund(db_session)
    key = "shared-key-7"
    assert client.post(f"/api/v1/payroll/{rec.id}/pay", json={"payment_method": "cash", "idempotency_key": key}, headers=headers).status_code == 200

    conflict = client.post(
        "/api/v1/payroll/pay-bulk",
        json={"ids": [rec.id], "paymentMethod": "cash", "idempotencyKey": key},
        headers=headers,
    )
    assert conflict.status_code == 409, conflict.text


def test_discharge_pay_replay_and_conflict(client, db_session):
    from app.core.clock import utc_now_naive
    from datetime import timedelta
    from app.models.salary_discharge import SalaryDischarge, SalaryDischargeItem

    owner, owner_headers = _user(client, db_session, "pp-owner-8")
    mgr, mgr_headers = _user(client, db_session, "pp-mgr-8", "manager")
    emp = _employee(db_session)
    _fund(db_session)
    month, year = 11, 2026

    discharge = SalaryDischarge(month=month, year=year, status="approved", created_by_id=mgr.id, approved_by_id=owner.id)
    db_session.add(discharge)
    db_session.flush()
    rec = _record(db_session, emp, month=month, year=year, net="1000", status="calculated")
    item = SalaryDischargeItem(
        discharge_id=discharge.id, payroll_record_id=rec.id, employee_id=emp.id,
        employee_name_snapshot=emp.full_name, role_snapshot="BARBER",
        base_salary=Decimal("1000"), net_salary=Decimal("1000"), days_worked_in_month=30,
    )
    db_session.add(item)
    rec.discharge_id = discharge.id
    db_session.commit()

    headers = {"Idempotency-Key": "discharge-key-8"}
    first = client.post(f"/api/v1/payroll/discharges/{discharge.id}/pay", headers={**owner_headers, **headers})
    assert first.status_code == 200, first.text
    db_session.expire_all()
    expense_ids = [e.id for e in db_session.query(Expense).all()]

    replay = client.post(f"/api/v1/payroll/discharges/{discharge.id}/pay", headers={**owner_headers, **headers})
    assert replay.status_code == 200, replay.text
    assert replay.json() == first.json()

    conflict = client.post(
        f"/api/v1/payroll/discharges/{discharge.id}/pay?payment_method=card",
        headers={**owner_headers, **headers},
    )
    assert conflict.status_code == 409, conflict.text

    db_session.expire_all()
    assert [e.id for e in db_session.query(Expense).all()] == expense_ids
    details = _audit_details(db_session, "pay_salary_discharge")
    assert len(details) == 1
    assert details[0]["idempotency_key"] == "discharge-key-8"
    assert len(details[0]["request_fingerprint"]) == 64
