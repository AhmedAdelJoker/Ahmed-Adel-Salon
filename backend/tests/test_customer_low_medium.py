"""AUDIT V3.1 customers Low/Medium batch (CUST-14/15/16/19/26).

Each test pins the behavior the audit asked for, not the implementation:
- CUST-14: archived rows are not readable/editable through the public detail routes.
- CUST-15: PII writes are audited atomically with a field-name-only diff.
- CUST-16: phone/email/notes validation is shared and bounded.
- CUST-19: a duplicate-group merge commits once or not at all.
- CUST-26: the points sweep serialises on the row and expires a balance once.
"""
from datetime import datetime, timedelta
from decimal import Decimal

from app.models.activity_log import ActivityLog
from app.models.business_settings import BusinessSettings
from app.models.customer import Customer
from app.models.loyalty_ledger import LoyaltyLedgerEntry
from app.services.loyalty_service import sweep_expired_points
from tests.helpers import auth_headers, make_user


def _owner_headers(client, db_session, username="owner_lm"):
    make_user(db_session, username=username, role="owner")
    return auth_headers(client, username=username)


def _archived(db_session, phone="01000001401"):
    customer = Customer(
        first_name="Old",
        last_name="Row",
        phone=phone,
        is_deleted=True,
        deleted_at=datetime(2026, 1, 1, 9, 0),
        archive_reason="اختبار",
    )
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)
    return customer


# ---------------------------------------------------------------------------
# CUST-14 — archived rows on the public detail routes
# ---------------------------------------------------------------------------

def test_archived_customer_detail_is_404_and_update_is_409(client, db_session):
    headers = _owner_headers(client, db_session)
    archived = _archived(db_session)
    cid = archived.customer_id

    detail = client.get(f"/api/v1/customers/{cid}", headers=headers)
    assert detail.status_code == 404, detail.text

    update = client.put(
        f"/api/v1/customers/{cid}",
        json={"first_name": "New", "last_name": "Name", "phone": "01000001402"},
        headers=headers,
    )
    assert update.status_code == 409, update.text
    db_session.refresh(archived)
    assert archived.first_name == "Old"


def test_active_customer_detail_still_works(client, db_session):
    headers = _owner_headers(client, db_session)
    customer = Customer(first_name="Live", last_name="One", phone="01000001403")
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)

    detail = client.get(f"/api/v1/customers/{customer.customer_id}", headers=headers)
    assert detail.status_code == 200, detail.text


# ---------------------------------------------------------------------------
# CUST-15 — atomic audit with a PII-free diff
# ---------------------------------------------------------------------------

def _customer_logs(db_session, customer_id, action):
    return (
        db_session.query(ActivityLog)
        .filter(
            ActivityLog.entity_type == "customer",
            ActivityLog.entity_id == customer_id,
            ActivityLog.action == action,
        )
        .all()
    )


def test_create_and_update_are_audited_without_pii_values(client, db_session):
    headers = _owner_headers(client, db_session)

    created = client.post(
        "/api/v1/customers",
        json={"first_name": "Aud", "last_name": "Ited", "phone": "01000001501"},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    cid = created.json()["customer_id"]
    assert _customer_logs(db_session, cid, "create_customer")

    updated = client.put(
        f"/api/v1/customers/{cid}",
        json={
            "first_name": "Aud",
            "last_name": "Ited",
            "phone": "01000001502",
            "email": "audited@example.com",
        },
        headers=headers,
    )
    assert updated.status_code == 200, updated.text

    logs = _customer_logs(db_session, cid, "update_customer")
    assert logs
    description = logs[-1].description or ""
    # Field names are recorded…
    assert "phone" in description and "email" in description
    # …but never the values themselves.
    assert "01000001502" not in description
    assert "audited@example.com" not in description


# ---------------------------------------------------------------------------
# CUST-16 — shared validation rule
# ---------------------------------------------------------------------------

def test_customer_validation_rejects_bad_phone_email_and_long_notes(client, db_session):
    make_user(db_session, username="cashier16", role="cashier")
    headers = auth_headers(client, username="cashier16")

    def post(**overrides):
        payload = {"first_name": "Val", "last_name": "Id", "phone": "01000001601"}
        payload.update(overrides)
        return client.post("/api/v1/customers", json=payload, headers=headers)

    assert post(phone="abcde").status_code == 422
    assert post(phone="1" * 20).status_code == 422
    assert post(email="not-an-email").status_code == 422
    assert post(notes="x" * 1001).status_code == 422

    # International spelling is valid (the form used to truncate to 11 digits).
    ok = post(phone="+20 100 000 1602")
    assert ok.status_code == 201, ok.text


# ---------------------------------------------------------------------------
# CUST-19 — group merge is one transaction
# ---------------------------------------------------------------------------

def _group(db_session):
    target = Customer(first_name="Target", last_name="One", phone="01000001901", visits_count=1)
    first = Customer(first_name="First", last_name="Two", phone="01000001902", visits_count=1)
    second = Customer(first_name="Second", last_name="Three", phone="01000001903", visits_count=1)
    db_session.add_all([target, first, second])
    db_session.commit()
    for row in (target, first, second):
        db_session.refresh(row)
    return target, first, second


def test_merge_group_merges_every_source_once(client, db_session):
    headers = _owner_headers(client, db_session, username="owner19")
    target, first, second = _group(db_session)
    target_id, first_id, second_id = (
        target.customer_id,
        first.customer_id,
        second.customer_id,
    )

    resp = client.post(
        "/api/v1/customers/merge-group",
        json={
            "target_customer_id": target_id,
            "merges": [
                {"source_customer_id": first_id},
                {"source_customer_id": second_id},
            ],
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    db_session.expire_all()
    target = db_session.get(Customer, target_id)
    first = db_session.get(Customer, first_id)
    second = db_session.get(Customer, second_id)
    assert target.is_deleted is False
    assert first.is_deleted is True
    assert second.is_deleted is True
    assert int(target.visits_count) == 3


def test_merge_group_missing_source_changes_nothing(client, db_session):
    headers = _owner_headers(client, db_session, username="owner19b")
    target, first, _second = _group(db_session)
    target_id, first_id = target.customer_id, first.customer_id

    resp = client.post(
        "/api/v1/customers/merge-group",
        json={
            "target_customer_id": target_id,
            "merges": [
                {"source_customer_id": first_id},
                {"source_customer_id": 999999},
            ],
        },
        headers=headers,
    )
    assert resp.status_code == 404, resp.text

    db_session.expire_all()
    target = db_session.get(Customer, target_id)
    first = db_session.get(Customer, first_id)
    assert target.is_deleted is False
    assert int(target.visits_count) == 1
    assert first.is_deleted is False


# ---------------------------------------------------------------------------
# CUST-26 — the sweep expires a balance once
# ---------------------------------------------------------------------------

def test_sweep_expires_balance_once_and_is_idempotent(db_session):
    db_session.add(
        BusinessSettings(
            salon_name="Test",
            loyalty_settings={
                "enabled": True,
                "points_per_egp": 0.1,
                "points_expiry_months": 1,
                "tiers": [],
            },
        )
    )
    customer = Customer(
        first_name="Loyal",
        last_name="One",
        phone="01000002601",
        loyalty_points=Decimal("25.00"),
        loyalty_points_earned_at=datetime.utcnow() - timedelta(days=60),
    )
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)

    assert sweep_expired_points(db_session, [customer]) is True
    db_session.commit()
    # Second pass sees the zeroed balance: nothing stale, nothing written.
    assert sweep_expired_points(db_session, [customer]) is False
    db_session.commit()

    entries = (
        db_session.query(LoyaltyLedgerEntry)
        .filter(
            LoyaltyLedgerEntry.customer_id == customer.customer_id,
            LoyaltyLedgerEntry.entry_type == "expire",
        )
        .all()
    )
    assert len(entries) == 1
    assert Decimal(str(entries[0].points)) == Decimal("-25.00")
