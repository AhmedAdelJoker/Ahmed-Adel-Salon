"""GET /employee-reports/summary field narrowing (no SELECT * leaks)."""

from datetime import datetime
from decimal import Decimal

from app.models.employee import Employee
from app.models.payroll_record import PayrollRecord
from app.models.salary_advance import SalaryAdvance
from tests.helpers import auth_headers, make_user


def _headers(client, db_session, username="er-owner", role="owner"):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def test_summary_excludes_sensitive_employee_fields(client, db_session):
    headers = _headers(client, db_session)
    employee = Employee(
        full_name="Report Employee",
        phone_primary="01009007701",
        job_title="barber",
        is_active=True,
        base_salary=Decimal("5000"),
        wallet_number="01009007702",
        bank_account="EG00-1234-5678",
    )
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)

    db_session.add(
        PayrollRecord(
            employee_id=employee.id,
            employee_name_snapshot=employee.full_name,
            period_month=11,
            period_year=2026,
            base_salary=Decimal("5000"),
            commission_amount=Decimal("0"),
            bonus_amount=Decimal("0"),
            deduction_amount=Decimal("0"),
            advance_amount=Decimal("0"),
            net_salary=Decimal("1000"),
            status="paid",
        )
    )
    db_session.add(
        SalaryAdvance(
            employee_id=employee.id,
            amount=Decimal("200"),
            advance_date=datetime(2026, 11, 5),
            is_deducted=False,
        )
    )
    db_session.commit()

    response = client.get(
        f"/api/v1/employee-reports/summary?employee_id={employee.id}&month=11&year=2026",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    body = response.json()

    # Wallet/bank details must not ride along to every OM role.
    assert "wallet_number" not in body["employee"]
    assert "bank_account" not in body["employee"]
    assert body["employee"]["base_salary"] in (5000, 5000.0)

    assert body["payroll"]["totals"]["paid_total"] == 1000.0
    latest = body["payroll"]["latest"]
    assert latest["net_salary"] in (1000, 1000.0)
    assert "expense_id" not in latest  # narrowed column list, not SELECT *

    assert body["advances"]["open_total"] == 200.0


def test_summary_rejects_cashier(client, db_session):
    cashier = _headers(client, db_session, username="er-cashier", role="cashier")
    response = client.get(
        "/api/v1/employee-reports/summary?employee_id=1&month=11&year=2026",
        headers=cashier,
    )
    assert response.status_code == 403, response.text
