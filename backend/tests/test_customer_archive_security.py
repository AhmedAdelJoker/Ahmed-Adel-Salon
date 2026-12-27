"""Security + integrity fixes for the customer archive (AUDIT V3.1 batch 1).

Covers:
- CA-01: no PII (name/phone) in activity/audit logs for restore + permanent delete.
- CA-02: single permanent delete refuses an ACTIVE customer (409).
- CA-03: restore/bulk-restore API gate is owner/admin/manager (cashier rejected).
- EMP-01: a non-management caller asking for another employee's expected net gets
  an explicit 403 instead of a silent redirect to their own row.
"""

from datetime import datetime

from app.models.activity_log import ActivityLog
from app.models.customer import Customer
from app.models.employee import Employee
from tests.helpers import auth_headers, make_user


def _owner_headers(client, db_session):
    make_user(db_session, username="owner_sec", role="owner")
    return auth_headers(client, username="owner_sec")


def _archived(db_session, *, first="Secret", last="Person", phone="01000000901"):
    customer = Customer(
        first_name=first,
        last_name=last,
        phone=phone,
        is_deleted=True,
        deleted_at=datetime(2026, 1, 1, 10, 0),
        archive_reason="اختبار",
    )
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)
    return customer


# ---------------------------------------------------------------------------
# CA-02 — permanent delete must refuse an active customer
# ---------------------------------------------------------------------------

def test_permanent_delete_refuses_active_customer(client, db_session):
    headers = _owner_headers(client, db_session)
    active = Customer(first_name="Live", last_name="Customer", phone="01000000902")
    db_session.add(active)
    db_session.commit()
    db_session.refresh(active)

    resp = client.delete(
        f"/api/v1/customers/{active.customer_id}/permanent", headers=headers
    )

    assert resp.status_code == 409, resp.text
    # The row must survive.
    db_session.refresh(active)
    assert active.is_deleted is False


def test_permanent_delete_allows_archived_customer(client, db_session):
    headers = _owner_headers(client, db_session)
    archived = _archived(db_session, phone="01000000903")
    cid = archived.customer_id

    resp = client.delete(f"/api/v1/customers/{cid}/permanent", headers=headers)

    assert resp.status_code == 204, resp.text
    assert db_session.query(Customer).filter(Customer.customer_id == cid).first() is None


# ---------------------------------------------------------------------------
# CA-01 — no PII in the audit trail
# ---------------------------------------------------------------------------

def _logs_for(db_session, customer_id):
    return (
        db_session.query(ActivityLog)
        .filter(
            ActivityLog.entity_type == "customer",
            ActivityLog.entity_id == customer_id,
        )
        .all()
    )


def test_restore_log_contains_no_pii(client, db_session):
    headers = _owner_headers(client, db_session)
    archived = _archived(db_session, first="Aya", last="Khalil", phone="01000000904")
    cid = archived.customer_id

    resp = client.post(f"/api/v1/customers/{cid}/restore", headers=headers)
    assert resp.status_code == 200, resp.text

    for log in _logs_for(db_session, cid):
        assert "Aya" not in (log.description or ""), log.description
        assert "Khalil" not in (log.description or ""), log.description
        assert "01000000904" not in (log.description or ""), log.description
        # The customer_id reference is kept so the trail is still actionable.
        assert str(cid) in (log.description or ""), log.description


def test_single_archive_log_contains_no_pii(client, db_session):
    headers = _owner_headers(client, db_session)
    customer = Customer(
        first_name="Mona", last_name="Saleh", phone="01000000910"
    )
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)
    cid = customer.customer_id

    resp = client.request(
        "DELETE",
        f"/api/v1/customers/{cid}",
        json={"archive_reason": "طلب العميل"},
        headers=headers,
    )
    assert resp.status_code == 204, resp.text

    logs = _logs_for(db_session, cid)
    assert logs
    for log in logs:
        description = log.description or ""
        assert "Mona" not in description, description
        assert "Saleh" not in description, description
        assert "01000000910" not in description, description
    # The archival entry itself still references the customer id.
    soft = [log for log in logs if log.action == "soft_delete"]
    assert soft and all(str(cid) in (log.description or "") for log in soft)


def test_reactivation_log_contains_no_pii(client, db_session):
    headers = _owner_headers(client, db_session)
    archived = _archived(
        db_session, first="Hany", last="Mostafa", phone="01000000911"
    )
    cid = archived.customer_id

    resp = client.post(
        "/api/v1/customers",
        json={
            "first_name": "Hany",
            "last_name": "Mostafa",
            "phone": "01000000911",
        },
        headers=headers,
    )
    assert resp.status_code in (200, 201), resp.text

    logs = _logs_for(db_session, cid)
    reactivated = [log for log in logs if log.action == "reactivate"]
    assert reactivated
    for log in logs:
        description = log.description or ""
        assert "Hany" not in description, description
        assert "Mostafa" not in description, description
        assert "01000000911" not in description, description


def test_merge_log_contains_no_pii(client, db_session):
    headers = _owner_headers(client, db_session)
    source = Customer(first_name="Sami", last_name="Nabil", phone="01000000912")
    target = Customer(first_name="Tarek", last_name="Adel", phone="01000000913")
    db_session.add_all([source, target])
    db_session.commit()
    db_session.refresh(source)
    db_session.refresh(target)
    target_id = target.customer_id

    resp = client.post(
        f"/api/v1/customers/{source.customer_id}/merge",
        json={"target_customer_id": target_id},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    logs = _logs_for(db_session, target_id)
    merge_logs = [log for log in logs if log.action == "merge"]
    assert merge_logs
    for log in logs:
        description = log.description or ""
        for pii in ("Sami", "Nabil", "Tarek", "Adel", "01000000912", "01000000913"):
            assert pii not in description, description


def test_permanent_delete_log_contains_no_pii(client, db_session):
    headers = _owner_headers(client, db_session)
    archived = _archived(db_session, first="Nour", last="Farouk", phone="01000000905")
    cid = archived.customer_id

    resp = client.delete(f"/api/v1/customers/{cid}/permanent", headers=headers)
    assert resp.status_code == 204, resp.text

    # The customer row is gone, but its log rows remain — they must not carry PII.
    for log in _logs_for(db_session, cid):
        assert "Nour" not in (log.description or ""), log.description
        assert "Farouk" not in (log.description or ""), log.description
        assert "01000000905" not in (log.description or ""), log.description


# ---------------------------------------------------------------------------
# CA-03 — restore gate is owner/admin/manager, not cashier
# ---------------------------------------------------------------------------

def test_manager_can_restore_single(client, db_session):
    make_user(db_session, username="mgr_sec", role="manager")
    headers = auth_headers(client, username="mgr_sec")
    archived = _archived(db_session, phone="01000000906")

    resp = client.post(
        f"/api/v1/customers/{archived.customer_id}/restore", headers=headers
    )

    assert resp.status_code == 200, resp.text
    db_session.refresh(archived)
    assert archived.is_deleted is False


def test_cashier_cannot_bulk_restore(client, db_session):
    make_user(db_session, username="cash_sec", role="cashier")
    headers = auth_headers(client, username="cash_sec")
    archived = _archived(db_session, phone="01000000907")

    resp = client.post(
        "/api/v1/customers/bulk/restore",
        json={"customer_ids": [archived.customer_id]},
        headers=headers,
    )

    assert resp.status_code == 403, resp.text


# ---------------------------------------------------------------------------
# EMP-01 — expected-net: explicit 403 for another employee's data
# ---------------------------------------------------------------------------

def _linked_employee(db_session, user, *, name, phone):
    employee = Employee(
        full_name=name,
        phone_primary=phone,
        job_title="barber",
        is_active=True,
        user_id=user.id,
    )
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def test_expected_net_self_service_allowed_other_forbidden(client, db_session):
    # A cashier linked to their own employee record (self-service must work).
    cashier_user = make_user(db_session, username="cash_emp", role="cashier")
    own = _linked_employee(db_session, cashier_user, name="Self Person", phone="01000000908")
    other = Employee(
        full_name="Other Person", phone_primary="01000000909", job_title="barber", is_active=True
    )
    db_session.add(other)
    db_session.commit()
    db_session.refresh(other)

    headers = auth_headers(client, username="cash_emp")

    # Asking for someone else's expected net → explicit 403 (no silent redirect).
    resp = client.get(
        "/api/v1/payroll/expected-net",
        params={"employee_id": other.id},
        headers=headers,
    )
    assert resp.status_code == 403, resp.text

    # Asking for your own → allowed.
    resp_self = client.get(
        "/api/v1/payroll/expected-net",
        params={"employee_id": own.id},
        headers=headers,
    )
    assert resp_self.status_code == 200, resp_self.text
