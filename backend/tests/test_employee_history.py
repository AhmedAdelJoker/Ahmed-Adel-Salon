from datetime import date, timedelta
from decimal import Decimal

from app.models.employment_history import EmployeeCompensation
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
