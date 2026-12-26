from app.models.employee import Employee
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    make_user(db_session, username="owner_export", role="owner")
    return auth_headers(client, username="owner_export")


def _seed(db_session, name, phone, status="active", **kwargs):
    emp = Employee(
        full_name=name,
        phone_primary=phone,
        job_title=kwargs.pop("job_title", "barber"),
        status=status,
        is_active=(status == "active"),
        **kwargs,
    )
    db_session.add(emp)
    db_session.commit()
    return emp


def test_export_csv_contains_roster_and_honours_filters(client, db_session):
    headers = _owner(client, db_session)
    _seed(db_session, "Active One", "01012345678", base_salary=7000)
    _seed(db_session, "Left One", "01012345679", status="resigned")

    resp = client.get("/api/v1/employees/export", headers=headers)
    assert resp.status_code == 200, resp.text
    assert "employees-" in resp.headers.get("content-disposition", "")
    body = resp.text  # BOM + Arabic headers survive the test client decode
    assert "01012345678" in body
    assert "01012345679" in body

    resp = client.get(
        "/api/v1/employees/export",
        params={"status": "active"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.text
    assert "01012345678" in body
    assert "01012345679" not in body


def test_export_requires_manage_permission(client, db_session):
    _owner(client, db_session)
    make_user(db_session, username="cashier_export", role="cashier")
    cashier = auth_headers(client, username="cashier_export")

    resp = client.get("/api/v1/employees/export", headers=cashier)
    assert resp.status_code == 403

    unauthenticated = client.get("/api/v1/employees/export")
    assert unauthenticated.status_code in (401, 403)
