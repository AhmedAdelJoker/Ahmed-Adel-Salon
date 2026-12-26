"""Employee onboarding checklist: template by role, completion stamps, gates."""

from app.models.employee import Employee
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    make_user(db_session, username="owner_onb", role="owner")
    return auth_headers(client, username="owner_onb")


def _create(client, headers, phone, **overrides):
    data = {"fullName": "Onboard Person", "phonePrimary": phone}
    data.update(overrides)
    resp = client.post("/api/v1/employees", json=data, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


def test_barber_creation_opens_the_full_checklist(client, db_session):
    headers = _owner(client, db_session)
    emp_id = _create(client, headers, "01012345678", jobTitle="barber")

    resp = client.get(f"/api/v1/employees/{emp_id}/onboarding", headers=headers)
    assert resp.status_code == 200, resp.text
    rows = resp.json()
    keys = [r["stepKey"] for r in rows]
    assert keys == [
        "contract_signed",
        "national_id_copy",
        "health_certificate",
        "tools_kit",
        "first_shadow_shift",
        "uniform_received",
    ]
    assert all(r["status"] == "pending" for r in rows)
    assert rows[0]["titleAr"] == "نسخة العقد الموقعة"


def test_cashier_template_has_front_desk_steps_not_health(client, db_session):
    headers = _owner(client, db_session)
    emp_id = _create(client, headers, "01012345679", jobTitle="cashier")

    rows = client.get(f"/api/v1/employees/{emp_id}/onboarding", headers=headers).json()
    keys = [r["stepKey"] for r in rows]
    assert "pos_training" in keys
    assert "cash_policy_signed" in keys
    assert "health_certificate" not in keys


def test_marking_done_stamps_who_and_when_and_pending_clears_it(client, db_session):
    headers = _owner(client, db_session)
    emp_id = _create(client, headers, "01012345680", jobTitle="barber")
    rows = client.get(f"/api/v1/employees/{emp_id}/onboarding", headers=headers).json()
    step_id = rows[0]["id"]

    done = client.put(
        f"/api/v1/employees/{emp_id}/onboarding/{step_id}",
        json={"status": "done"},
        headers=headers,
    )
    assert done.status_code == 200, done.text
    assert done.json()["status"] == "done"
    assert done.json()["completedAt"] is not None
    assert done.json()["completedById"] is not None

    pending = client.put(
        f"/api/v1/employees/{emp_id}/onboarding/{step_id}",
        json={"status": "pending"},
        headers=headers,
    )
    assert pending.status_code == 200, pending.text
    assert pending.json()["completedAt"] is None
    assert pending.json()["completedById"] is None


def test_lazy_ensure_for_pre_existing_employees(client, db_session):
    headers = _owner(client, db_session)
    emp = Employee(
        full_name="Legacy Hire",
        phone_primary="01012345681",
        job_title="barber_assistant",
        status="active",
        is_active=True,
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)

    first = client.get(f"/api/v1/employees/{emp.id}/onboarding", headers=headers)
    assert first.status_code == 200, first.text
    keys = [r["stepKey"] for r in first.json()]
    assert "supervisor_intro" in keys
    assert "health_certificate" in keys

    second = client.get(f"/api/v1/employees/{emp.id}/onboarding", headers=headers)
    assert [r["id"] for r in second.json()] == [r["id"] for r in first.json()]


def test_gates_and_unknowns(client, db_session):
    headers = _owner(client, db_session)
    emp_id = _create(client, headers, "01012345682", jobTitle="barber")
    rows = client.get(f"/api/v1/employees/{emp_id}/onboarding", headers=headers).json()
    step_id = rows[0]["id"]

    make_user(db_session, username="cashier_onb", role="cashier")
    cashier = auth_headers(client, username="cashier_onb")
    put = client.put(
        f"/api/v1/employees/{emp_id}/onboarding/{step_id}",
        json={"status": "done"},
        headers=cashier,
    )
    assert put.status_code == 403

    missing_emp = client.get("/api/v1/employees/999999/onboarding", headers=headers)
    assert missing_emp.status_code == 404

    missing_step = client.put(
        f"/api/v1/employees/{emp_id}/onboarding/999999",
        json={"status": "done"},
        headers=headers,
    )
    assert missing_step.status_code == 404

    bad_status = client.put(
        f"/api/v1/employees/{emp_id}/onboarding/{step_id}",
        json={"status": "maybe"},
        headers=headers,
    )
    assert bad_status.status_code == 422
