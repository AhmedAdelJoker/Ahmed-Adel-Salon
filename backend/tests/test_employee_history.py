from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from fastapi import HTTPException

from app.models.employee import Employee
from app.models.employment_history import EmployeeCompensation, EmploymentContract
from app.models.user import User
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    make_user(db_session, username="owner_hist", role="owner")
    return auth_headers(client, username="owner_hist")


def _create(client, headers, **overrides):
    data = {"fullName": "History Person", "phonePrimary": "01012345678"}
    data.update(overrides)
    resp = client.post("/api/v1/employees", json=data, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


def test_create_writes_initial_contract_and_compensation(client, db_session):
    headers = _owner(client, db_session)
    emp_id = _create(
        client,
        headers,
        jobTitle="barber",
        employmentType="part_time",
        contractEndDate="2027-01-01",
        baseSalary=7000,
        commissionRate=2,
        fixedBonus=150,
    )

    contracts = client.get(f"/api/v1/employees/{emp_id}/contracts", headers=headers)
    assert contracts.status_code == 200, contracts.text
    rows = contracts.json()
    assert len(rows) == 1
    assert rows[0]["contractType"] == "part_time"
    assert rows[0]["endDate"] == "2027-01-01"
    assert rows[0]["status"] == "active"

    comps = client.get(f"/api/v1/employees/{emp_id}/compensations", headers=headers)
    assert comps.status_code == 200, comps.text
    rows = comps.json()
    assert len(rows) == 1
    assert Decimal(rows[0]["baseSalary"]) == Decimal("7000")
    assert Decimal(rows[0]["commissionRate"]) == Decimal("2")
    assert rows[0]["effectiveTo"] is None


def test_salary_update_appends_and_closes_previous(client, db_session):
    headers = _owner(client, db_session)
    emp_id = _create(client, headers, baseSalary=5000)

    # Simulate a tenured employee: the initial package has been running for
    # a month, so today's raise closes it instead of replacing it.
    initial = (
        db_session.query(EmployeeCompensation)
        .filter(EmployeeCompensation.employee_id == emp_id)
        .one()
    )
    initial.effective_from = date.today() - timedelta(days=30)
    db_session.commit()

    resp = client.put(f"/api/v1/employees/{emp_id}", json={"baseSalary": 6500}, headers=headers)
    assert resp.status_code == 200, resp.text

    rows = client.get(f"/api/v1/employees/{emp_id}/compensations", headers=headers).json()
    assert len(rows) == 2
    assert Decimal(rows[0]["baseSalary"]) == Decimal("6500")
    assert rows[0]["effectiveTo"] is None
    assert Decimal(rows[1]["baseSalary"]) == Decimal("5000")
    newest_from = date.fromisoformat(rows[0]["effectiveFrom"])
    assert date.fromisoformat(rows[1]["effectiveTo"]) < newest_from

    # Re-saving the same package is not a new agreement.
    again = client.put(f"/api/v1/employees/{emp_id}", json={"baseSalary": 6500}, headers=headers)
    assert again.status_code == 200, again.text
    rows = client.get(f"/api/v1/employees/{emp_id}/compensations", headers=headers).json()
    assert len(rows) == 2


def test_same_day_salary_correction_replaces_todays_row(client, db_session):
    """A raise the day someone is hired corrects today's package; it does not
    close it with an end date before its own start (the check constraint
    would reject that, and a zero-length agreement is not history)."""
    headers = _owner(client, db_session)
    emp_id = _create(client, headers, baseSalary=5000)

    resp = client.put(f"/api/v1/employees/{emp_id}", json={"baseSalary": 6500}, headers=headers)
    assert resp.status_code == 200, resp.text

    rows = client.get(f"/api/v1/employees/{emp_id}/compensations", headers=headers).json()
    assert len(rows) == 1
    assert Decimal(rows[0]["baseSalary"]) == Decimal("6500")
    assert rows[0]["effectiveTo"] is None


def test_contract_update_supersedes_previous(client, db_session):
    headers = _owner(client, db_session)
    emp_id = _create(
        client,
        headers,
        employmentType="full_time",
        contractEndDate="2027-01-01",
    )

    resp = client.put(
        f"/api/v1/employees/{emp_id}",
        json={"contractEndDate": "2027-06-01"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    rows = client.get(f"/api/v1/employees/{emp_id}/contracts", headers=headers).json()
    assert len(rows) == 2
    assert rows[0]["status"] == "active"
    assert rows[0]["endDate"] == "2027-06-01"
    assert rows[1]["status"] == "superseded"

    # An unrelated edit writes no history.
    resp = client.put(f"/api/v1/employees/{emp_id}", json={"city": "القاهرة"}, headers=headers)
    assert resp.status_code == 200, resp.text
    rows = client.get(f"/api/v1/employees/{emp_id}/contracts", headers=headers).json()
    assert len(rows) == 2
    comps = client.get(f"/api/v1/employees/{emp_id}/compensations", headers=headers).json()
    assert len(comps) == 1


def test_compensations_are_manage_gated_and_unknown_employee_404(client, db_session):
    headers = _owner(client, db_session)
    emp_id = _create(client, headers)

    make_user(db_session, username="cashier_hist", role="cashier")
    cashier = auth_headers(client, username="cashier_hist")
    resp = client.get(f"/api/v1/employees/{emp_id}/compensations", headers=cashier)
    assert resp.status_code == 403

    missing = client.get("/api/v1/employees/999999/contracts", headers=headers)
    assert missing.status_code == 404
    missing = client.get("/api/v1/employees/999999/compensations", headers=headers)
    assert missing.status_code == 404


# ---------------------------------------------------------------------------
# Clock unification (hire_date window): the column stores naive UTC
# (server_default=func.now()), while history/absence/payroll rows are keyed by
# BUSINESS day and compared against salon_now().date(). Every site that derives
# a calendar day from the stamp must convert UTC -> salon wall clock first, or
# hires made in the early-morning window (00:00..offset salon time == the
# previous UTC day) land on the wrong business day.
#
# The stamps below are 22:30/22:35 UTC on Dec 19 — with Cairo at UTC+2 (winter)
# or UTC+3 (summer) that is 00:30/01:30 LOCAL on Dec 20 in both cases, so the
# expected salon day (2026-12-20) is stable regardless of DST state.
# ---------------------------------------------------------------------------


def test_history_start_uses_salon_day_of_stored_utc_stamp():
    from app.services.hr import employee_service

    naive = Employee(hire_date=datetime(2026, 12, 19, 22, 30))
    assert employee_service._history_start(naive) == date(2026, 12, 20)

    aware = Employee(hire_date=datetime(2026, 12, 19, 22, 30, tzinfo=timezone.utc))
    assert employee_service._history_start(aware) == date(2026, 12, 20)

    # A midday stamp is the same day in both clocks — conversion must not move it.
    midday = Employee(hire_date=datetime(2026, 12, 19, 12, 0))
    assert employee_service._history_start(midday) == date(2026, 12, 19)


def test_history_start_none_falls_back_to_salon_today(monkeypatch):
    from app.services.hr import employee_service

    monkeypatch.setattr(
        employee_service, "salon_now", lambda: datetime(2026, 12, 20, 0, 35)
    )
    assert employee_service._history_start(Employee(hire_date=None)) == date(2026, 12, 20)


def test_same_day_correction_works_in_early_morning_window(client, db_session, monkeypatch):
    """The payroll-window regression: a hire stamped 22:35 UTC (00:35 salon on
    Dec 20) whose salary is corrected minutes later must REPLACE the day's
    package (1 row) — before the fix the UTC/local day mismatch made it
    close-and-append (2 rows) between 00:00 and the salon offset."""
    from app.services.hr import employee_service

    headers = _owner(client, db_session)
    emp_id = _create(client, headers, baseSalary=5000)
    actor = db_session.query(User).filter(User.username == "owner_hist").one()

    employee = db_session.query(Employee).filter(Employee.id == emp_id).one()
    # Simulate a creation inside the window: stored stamp is naive UTC of the
    # previous day; re-seed the history with it exactly as the create flow does.
    employee.hire_date = datetime(2026, 12, 19, 22, 35)
    db_session.query(EmployeeCompensation).filter(
        EmployeeCompensation.employee_id == emp_id
    ).delete()
    db_session.query(EmploymentContract).filter(
        EmploymentContract.employee_id == emp_id
    ).delete()
    db_session.commit()
    employee_service.record_initial_history(db_session, employee, actor.id)
    db_session.commit()

    seeded = db_session.query(EmployeeCompensation).filter(
        EmployeeCompensation.employee_id == emp_id
    ).all()
    assert len(seeded) == 1
    # The package opens on the SALON day (Dec 20), not the UTC day (Dec 19).
    assert seeded[0].effective_from == date(2026, 12, 20)

    # Salon "today" is still 00:40 on the same business day; the raise corrects.
    monkeypatch.setattr(
        employee_service, "salon_now", lambda: datetime(2026, 12, 20, 0, 40)
    )
    employee.base_salary = Decimal("6500")
    employee_service.record_compensation_if_changed(
        db_session, employee, actor.id, (Decimal("5000"), Decimal("0"), Decimal("0"))
    )
    db_session.commit()

    rows = db_session.query(EmployeeCompensation).filter(
        EmployeeCompensation.employee_id == emp_id
    ).all()
    assert len(rows) == 1  # pre-fix: 2 (close-and-append across the UTC midnight)
    assert rows[0].base_salary == Decimal("6500")
    assert rows[0].effective_from == date(2026, 12, 20)
    assert rows[0].effective_to is None


def test_hire_date_helper_returns_salon_day():
    from app.services.absence_service import _hire_date

    window = Employee(hire_date=datetime(2026, 12, 19, 22, 30))
    assert _hire_date(window) == date(2026, 12, 20)

    plain = Employee(hire_date=date(2026, 12, 1))
    assert _hire_date(plain) == date(2026, 12, 1)

    assert _hire_date(Employee(hire_date=None)) is None


def test_archive_instant_compares_against_salon_hire_day(monkeypatch):
    from app.services.hr.employee_service import archive_instant

    monkeypatch.setattr(
        "app.services.hr.employee_service.salon_now",
        lambda: datetime(2026, 12, 20, 0, 40),
    )
    hire = datetime(2026, 12, 19, 22, 35)  # 00:35 salon on Dec 20

    # Dec 19 is BEFORE the salon hire day — must be rejected (pre-fix the UTC
    # day Dec 19 made the comparison pass).
    with pytest.raises(HTTPException) as exc:
        archive_instant(date(2026, 12, 19), hire)
    assert exc.value.status_code == 400

    # The salon hire day itself is allowed.
    result = archive_instant(date(2026, 12, 20), hire)
    assert isinstance(result, datetime)
