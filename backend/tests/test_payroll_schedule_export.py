"""Scheduled payroll-archive exports ride the report-schedule runner.

A payroll_archive schedule stores the export recipe (columns/format/
filters) from the archive builder; run-now (and the APScheduler due-run)
generates the file and delivers it through the schedule's channel.
"""

from decimal import Decimal
from pathlib import Path

from app.models.employee import Employee
from app.models.payroll_record import PayrollRecord
from app.utils.media import get_upload_path
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    make_user(db_session, username="sched-owner", role="owner")
    return auth_headers(client, username="sched-owner")


def _seed_record(db_session):
    employee = Employee(
        full_name="Scheduled Emp", phone_primary="01009004401", job_title="barber", is_active=True
    )
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    record = PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name,
        role_snapshot="BARBER",
        period_month=11,
        period_year=2026,
        base_salary=Decimal("4000"),
        commission_amount=Decimal("0"),
        bonus_amount=Decimal("0"),
        deduction_amount=Decimal("0"),
        advance_amount=Decimal("0"),
        net_salary=Decimal("4000"),
        status="paid",
    )
    db_session.add(record)
    db_session.commit()
    return record


def test_scheduled_payroll_archive_export_runs_and_delivers(client, db_session):
    headers = _owner(client, db_session)
    _seed_record(db_session)

    created = client.post(
        "/api/v1/report-schedules",
        json={
            "name": "أرشيف الرواتب اليومي",
            "frequency": "daily",
            "channel": "notification",
            "report_type": "payroll_archive",
            "export_params": {"columns": "employee,net", "format": "csv", "start_year": 2026},
        },
        headers=headers,
    )
    assert created.status_code == 200, created.text
    body = created.json()
    assert body["report_type"] == "payroll_archive"
    assert body["export_params"]["columns"] == "employee,net"
    schedule_id = body["id"]

    ran = client.post(f"/api/v1/report-schedules/{schedule_id}/run-now", headers=headers)
    assert ran.status_code == 200, ran.text
    result = ran.json()
    assert result["status"] == "ok", result
    assert result["summary"]["records"] == 1
    assert result["pdf_url"].endswith(".csv")

    listed = client.get("/api/v1/report-schedules", headers=headers)
    row = next(item for item in listed.json() if item["id"] == schedule_id)
    assert row["last_status"] == "ok"
    assert row["last_pdf_url"] == result["pdf_url"]

    file_path = get_upload_path("scheduled_reports") / Path(result["pdf_url"]).name
    assert file_path.exists()
    content = file_path.read_text(encoding="utf-8-sig")
    assert "الموظف" in content and "الصافي" in content
    assert "Scheduled Emp" in content
    file_path.unlink(missing_ok=True)


def test_schedule_rejects_unknown_report_type(client, db_session):
    headers = _owner(client, db_session)
    resp = client.post(
        "/api/v1/report-schedules",
        json={"frequency": "daily", "channel": "notification", "report_type": "moon_phase"},
        headers=headers,
    )
    assert resp.status_code == 422
