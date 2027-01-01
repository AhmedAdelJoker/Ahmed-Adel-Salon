from datetime import datetime, time, timedelta

from app.core.clock import salon_now
from app.models.employee import Employee
from app.models.employee_document import EmployeeDocument
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    make_user(db_session, username="owner_filters", role="owner")
    return auth_headers(client, username="owner_filters")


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
    db_session.refresh(emp)
    return emp


def _doc(db_session, employee_id, title, expiry):
    db_session.add(
        EmployeeDocument(
            employee_id=employee_id,
            title=title,
            file_url=f"/uploads/{title}.pdf",
            expiry_date=expiry,
        )
    )


def _roster():
    # (name, phone, department, contract_end offset days or None, status)
    return [
        ("Contract Soon", "01120000001", "الصالون", 10, "active"),
        ("Contract Later", "01120000002", "الإدارة", 90, "active"),
        ("No Contract", "01120000003", "الصالون", None, "active"),
        ("Left Soon", "01120000004", "الصالون", 5, "resigned"),
    ]


def _seed_roster(db_session):
    today = salon_now().date()
    created = {}
    for name, phone, dept, offset, status in _roster():
        created[name] = _seed(
            db_session,
            name,
            phone,
            status=status,
            department=dept,
            contract_end_date=(today + timedelta(days=offset)) if offset is not None else None,
        )
    _doc(db_session, created["Contract Soon"].id, "valid-id", datetime.combine(today + timedelta(days=300), time.min))
    _doc(db_session, created["Contract Later"].id, "expired-id", datetime.combine(today - timedelta(days=1), time.min))
    db_session.commit()
    return created


def _names(resp):
    assert resp.status_code == 200, resp.text
    return {e["fullName"] for e in resp.json()}


def test_departments_lists_distinct_nonempty(client, db_session):
    headers = _owner(client, db_session)
    _seed_roster(db_session)

    resp = client.get("/api/v1/employees/departments", headers=headers)
    assert resp.status_code == 200, resp.text
    assert set(resp.json()) == {"الصالون", "الإدارة"}


def test_department_and_contract_filters(client, db_session):
    headers = _owner(client, db_session)
    _seed_roster(db_session)

    resp = client.get(
        "/api/v1/employees",
        params={"department": "الصالون", "excludeStatus": "resigned"},
        headers=headers,
    )
    assert _names(resp) == {"Contract Soon", "No Contract"}

    resp = client.get(
        "/api/v1/employees",
        params={"contractEndWithinDays": 30, "excludeStatus": "resigned"},
        headers=headers,
    )
    assert _names(resp) == {"Contract Soon"}


def test_document_state_filters(client, db_session):
    headers = _owner(client, db_session)
    _seed_roster(db_session)

    resp = client.get(
        "/api/v1/employees",
        params={"documentState": "missing", "excludeStatus": "resigned"},
        headers=headers,
    )
    assert _names(resp) == {"No Contract"}

    resp = client.get(
        "/api/v1/employees",
        params={"documentState": "expired", "excludeStatus": "resigned"},
        headers=headers,
    )
    assert _names(resp) == {"Contract Later"}


def test_export_honours_the_same_filters(client, db_session):
    headers = _owner(client, db_session)
    _seed_roster(db_session)

    resp = client.get(
        "/api/v1/employees/export",
        params={"department": "الصالون", "excludeStatus": "resigned"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert "01120000001" in resp.text
    assert "01120000003" in resp.text
    assert "01120000002" not in resp.text
