"""Archive enhancements: server sort, bulk delete, lock list, export
columns/selection, payslip signature, anomaly bulletin.
"""

from datetime import datetime
from decimal import Decimal

from app.models.employee import Employee
from app.models.payroll_record import PayrollRecord
from app.models.salary_advance import SalaryAdvance
from tests.helpers import auth_headers, make_user


def _user(client, db_session, username, role="owner"):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _employee(db_session, name, phone):
    employee = Employee(full_name=name, phone_primary=phone, job_title="barber", is_active=True)
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def _record(db_session, employee, *, month, year=2026, net, status="calculated", commission="0"):
    record = PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name,
        role_snapshot="BARBER",
        period_month=month,
        period_year=year,
        base_salary=Decimal(net),
        commission_amount=Decimal(commission),
        bonus_amount=Decimal("0"),
        deduction_amount=Decimal("0"),
        advance_amount=Decimal("0"),
        net_salary=Decimal(net),
        status=status,
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)
    return record


def _ids(body):
    return [item["id"] for item in body["items"]]


def _seed_nets(db_session):
    emp = _employee(db_session, "Sort Emp", "01009005501")
    other = _employee(db_session, "Sort Emp Two", "01009005502")
    r1 = _record(db_session, emp, month=1, net="300")
    r2 = _record(db_session, emp, month=2, net="100")
    r3 = _record(db_session, other, month=1, net="200")
    r4 = _record(db_session, other, month=2, net="400", status="paid")
    return [r1, r2, r3, r4]


def test_archive_server_sort_cursor_walk(client, db_session):
    headers = _user(client, db_session, "sort-owner")
    records = _seed_nets(db_session)
    by_net_desc = [records[3].id, records[0].id, records[2].id, records[1].id]

    walked = []
    cursor = None
    while True:
        url = "/api/v1/payroll/archive?sort=-net_salary&limit=2" + (f"&cursor={cursor}" if cursor else "")
        page = client.get(url, headers=headers)
        assert page.status_code == 200, page.text
        walked.extend(_ids(page.json()))
        cursor = page.json()["nextCursor"]
        if cursor is None:
            break
    assert walked == by_net_desc

    asc = client.get("/api/v1/payroll/archive?sort=net_salary&limit=100", headers=headers)
    assert _ids(asc.json()) == list(reversed(by_net_desc))

    bad = client.get("/api/v1/payroll/archive?sort=bogus", headers=headers)
    assert bad.status_code == 400

    # A cursor minted for one sort must not be replayed against another.
    first = client.get("/api/v1/payroll/archive?sort=-net_salary&limit=2", headers=headers)
    mismatch = client.get(
        f"/api/v1/payroll/archive?sort=period&cursor={first.json()['nextCursor']}", headers=headers
    )
    assert mismatch.status_code == 400


def test_period_locks_list_and_bulk_delete(client, db_session):
    headers = _user(client, db_session, "bulk-owner")
    records = _seed_nets(db_session)

    client.post("/api/v1/payroll/periods/2026/1/lock", json={"reason": "close"}, headers=headers)
    listing = client.get("/api/v1/payroll/period-locks", headers=headers)
    assert listing.status_code == 200, listing.text
    locks = {(item["periodYear"], item["periodMonth"]) for item in listing.json()["locks"]}
    assert (2026, 1) in locks

    # Bulk delete refuses while any target sits in a locked period.
    blocked = client.post(
        "/api/v1/payroll/archive/bulk-delete", json={"ids": [records[0].id]}, headers=headers
    )
    assert blocked.status_code == 400

    client.post("/api/v1/payroll/periods/2026/1/unlock", headers=headers)

    # A paid record in the batch fails the whole batch atomically.
    mixed = client.post(
        "/api/v1/payroll/archive/bulk-delete",
        json={"ids": [records[1].id, records[3].id]},
        headers=headers,
    )
    assert mixed.status_code == 400
    db_session.refresh(records[1])
    assert records[1].status != "cancelled"

    # Managers cannot bulk-delete (owner/admin only, like single delete).
    manager = _user(client, db_session, "bulk-manager", role="manager")
    forbidden = client.post(
        "/api/v1/payroll/archive/bulk-delete", json={"ids": [records[1].id]}, headers=manager
    )
    assert forbidden.status_code == 403

    deleted = client.post(
        "/api/v1/payroll/archive/bulk-delete",
        json={"ids": [records[1].id, records[2].id]},
        headers=headers,
    )
    assert deleted.status_code == 200, deleted.text
    assert deleted.json()["cancelledCount"] == 2
    db_session.refresh(records[1])
    assert records[1].status == "cancelled"


def test_archive_export_columns_and_selection_scope(client, db_session):
    headers = _user(client, db_session, "export-owner")
    records = _seed_nets(db_session)

    selected = client.get(
        f"/api/v1/exports/payroll/archive/csv?columns=employee,net&ids={records[1].id},{records[3].id}",
        headers=headers,
    )
    assert selected.status_code == 200, selected.text
    text = selected.text
    assert "الموظف" in text and "الصافي" in text
    assert "الراتب الأساسي" not in text.splitlines()[0]
    assert text.count("Sort Emp") == 2  # both selected employees, nothing else

    excel = client.get("/api/v1/exports/payroll/archive/excel?columns=net&sort=-net_salary", headers=headers)
    assert excel.status_code == 200, excel.text
    assert "spreadsheet" in excel.headers.get("content-type", "") or "octet-stream" in excel.headers.get("content-type", "")

    bad = client.get("/api/v1/exports/payroll/archive/csv?columns=nope", headers=headers)
    assert bad.status_code == 400


def test_payslip_signature_roundtrip_and_tamper(client, db_session, monkeypatch):
    # Pin the HMAC path: the dev .env now configures a real RSA key, which
    # would otherwise (correctly) sign with RSA and break the prefix checks.
    from app.core.config import settings

    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PRIVATE_KEY", "")
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PRIVATE_KEY_FILE", "")
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PUBLIC_KEY", "")
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PUBLIC_KEY_FILE", "")
    headers = _user(client, db_session, "sig-owner")
    records = _seed_nets(db_session)
    record = records[0]

    issued = client.get(f"/api/v1/payroll/{record.id}/signature", headers=headers)
    assert issued.status_code == 200, issued.text
    signature = issued.json()["signature"]
    assert issued.json()["algorithm"] == "HMAC-SHA256"
    assert signature.startswith("hmac:")
    assert len(signature) == 5 + 64

    verified = client.post(
        "/api/v1/payroll/verify-signature",
        json={"payrollId": record.id, "signature": signature},
        headers=headers,
    )
    assert verified.json()["valid"] is True

    forged = client.post(
        "/api/v1/payroll/verify-signature",
        json={"payrollId": record.id, "signature": "0" * 64},
        headers=headers,
    )
    assert forged.json()["valid"] is False

    # Editing a figure invalidates the printed signature.
    record.net_salary = Decimal("9999")
    db_session.commit()
    after_edit = client.post(
        "/api/v1/payroll/verify-signature",
        json={"payrollId": record.id, "signature": signature},
        headers=headers,
    )
    assert after_edit.json()["valid"] is False


def test_anomaly_bulletin_flags_spike_and_zero_net(client, db_session):
    headers = _user(client, db_session, "anomaly-owner")
    spike_emp = _employee(db_session, "Spike Emp", "01009005511")
    zero_emp = _employee(db_session, "Zero Emp", "01009005512")
    steady_emp = _employee(db_session, "Steady Emp", "01009005513")

    for month in (8, 9, 10):
        _record(db_session, spike_emp, month=month, net="1000")
        _record(db_session, steady_emp, month=month, net="1000")
    _record(db_session, spike_emp, month=11, net="1600")
    _record(db_session, steady_emp, month=11, net="1050")
    zero = _record(db_session, zero_emp, month=11, net="0")
    _record(db_session, zero_emp, month=10, net="1200")

    advance = SalaryAdvance(
        employee_id=zero_emp.id,
        amount=Decimal("500"),
        advance_date=datetime(2026, 10, 1),
        is_deducted=False,
    )
    db_session.add(advance)
    db_session.commit()
    _ = zero

    response = client.get("/api/v1/payroll/anomalies?year=2026&month=11", headers=headers)
    assert response.status_code == 200, response.text
    findings = response.json()
    by_kind_emp = {(f["kind"], f["employeeId"]) for f in findings}
    assert ("net_spike", spike_emp.id) in by_kind_emp
    assert ("zero_net_with_advances", zero_emp.id) in by_kind_emp
    assert all(f["employeeId"] != steady_emp.id for f in findings)

    spike = next(f for f in findings if f["kind"] == "net_spike")
    assert float(spike["changePct"]) == 60.0
    danger = next(f for f in findings if f["kind"] == "zero_net_with_advances")
    assert danger["severity"] == "danger"
    assert float(danger["detailAmount"]) == 500.0
