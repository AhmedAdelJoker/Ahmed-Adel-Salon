"""GET /barbers is a staff picker for any staff role.

It must not carry payroll or personal-contact fields: a barber or cashier
calling it used to receive base_salary and phone_primary for every colleague.
The full roster stays on GET /employees behind the manage-employees gate.
"""
from app.models.employee import Employee
from tests.helpers import auth_headers, make_user


def _seed_employee(db_session, name, phone):
    emp = Employee(
        full_name=name,
        phone_primary=phone,
        job_title="barber",
        status="active",
        is_active=True,
        base_salary=5000,
        commission_rate=15,
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    return emp


def test_staff_picker_hides_salary_and_phone(client, db_session):
    make_user(db_session, username="barber1", role="barber")
    headers = auth_headers(client, username="barber1")
    _seed_employee(db_session, "Colleague One", "01090000001")

    resp = client.get("/api/v1/barbers", headers=headers)
    assert resp.status_code == 200, resp.text
    rows = resp.json()
    assert len(rows) == 1
    row = rows[0]

    # Payroll and contact fields must be absent in both naming styles.
    for field in (
        "phone_primary",
        "phonePrimary",
        "base_salary",
        "baseSalary",
    ):
        assert field not in row, f"{field} leaked from the staff picker"

    # The picker contract the frontend actually consumes stays intact.
    for field in ("id", "fullName", "jobTitle", "isActive", "serviceIds"):
        assert field in row


def test_staff_picker_requires_auth(client):
    resp = client.get("/api/v1/barbers")
    assert resp.status_code in (401, 403)
