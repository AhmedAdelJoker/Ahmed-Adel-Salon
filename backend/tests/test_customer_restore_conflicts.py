"""Restore must fail clearly (409) when the phone now belongs to an active customer.

An archived row keeps its historical number. A newer active customer can own
the same normalized phone, so reactivating the archived row would violate
`uq_customers_phone_norm_active`. The endpoints precheck that before mutating
anything and name the active owner instead of leaking an IntegrityError/500.
"""

from datetime import datetime

from app.models.customer import Customer
from tests.helpers import auth_headers, make_user


def _owner_headers(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, username="owner1")


def _archived(db_session, **kwargs):
    defaults = {
        "first_name": "Archived",
        "last_name": "Customer",
        "phone": "01000000081",
        "is_deleted": True,
        "deleted_at": datetime(2026, 1, 1, 10, 0),
        "archive_reason": "اختبار",
    }
    defaults.update(kwargs)
    customer = Customer(**defaults)
    db_session.add(customer)
    db_session.commit()
    return customer


def _assert_still_archived(db_session, customer, *, reason="اختبار"):
    db_session.refresh(customer)
    assert customer.is_deleted is True
    assert customer.deleted_at is not None
    assert customer.archive_reason == reason


def test_single_restore_conflict_is_409_and_leaves_row_archived(client, db_session):
    headers = _owner_headers(client, db_session)
    active = Customer(
        first_name="Active", last_name="Owner", phone="+201000000081"
    )
    db_session.add(active)
    db_session.commit()
    archived = _archived(db_session)

    resp = client.post(
        f"/api/v1/customers/{archived.customer_id}/restore", headers=headers
    )

    assert resp.status_code == 409, resp.text
    detail = resp.json()["detail"]
    assert "لا يمكن استعادة العميل" in detail
    assert "Active Owner" in detail
    assert f"#{active.customer_id}" in detail
    _assert_still_archived(db_session, archived)


def test_single_restore_conflict_with_legacy_null_phone_norm(client, db_session):
    headers = _owner_headers(client, db_session)
    active = Customer(first_name="Legacy", last_name="Active", phone="+201000000082")
    db_session.add(active)
    db_session.commit()
    # Legacy rows can carry a stored +20 phone with no normalized form; the
    # conflict check must still find them via phone variants.
    db_session.query(Customer).filter(
        Customer.customer_id == active.customer_id
    ).update({"phone_norm": None}, synchronize_session=False)
    db_session.commit()
    archived = _archived(db_session, phone="01000000082")

    resp = client.post(
        f"/api/v1/customers/{archived.customer_id}/restore", headers=headers
    )

    assert resp.status_code == 409, resp.text
    assert "Legacy Active" in resp.json()["detail"]
    _assert_still_archived(db_session, archived)


def test_single_restore_placeholder_phone_never_conflicts(client, db_session):
    headers = _owner_headers(client, db_session)
    db_session.add(
        Customer(first_name="Walkin", last_name="Active", phone="0000000000")
    )
    db_session.commit()
    archived = _archived(
        db_session, first_name="Walkin", last_name="Archived", phone="0000000000"
    )

    resp = client.post(
        f"/api/v1/customers/{archived.customer_id}/restore", headers=headers
    )

    assert resp.status_code == 200, resp.text
    db_session.refresh(archived)
    assert archived.is_deleted is False


def test_bulk_restore_conflict_is_atomic_and_names_owner(client, db_session):
    headers = _owner_headers(client, db_session)
    db_session.add(
        Customer(first_name="Active", last_name="Owner", phone="01000000083")
    )
    db_session.commit()
    conflicted = _archived(db_session, phone="01000000083")
    clean = _archived(
        db_session,
        first_name="Clean",
        last_name="Archived",
        phone="01000000084",
    )

    resp = client.post(
        "/api/v1/customers/bulk/restore",
        json={"customer_ids": [conflicted.customer_id, clean.customer_id]},
        headers=headers,
    )

    assert resp.status_code == 409, resp.text
    detail = resp.json()["detail"]
    assert "تعذّرت الاستعادة الجماعية" in detail
    assert "Active Owner" in detail
    # Atomic precheck: the clean row must not be restored either.
    _assert_still_archived(db_session, conflicted)
    _assert_still_archived(db_session, clean)


def test_bulk_restore_rejects_duplicate_phone_inside_batch(client, db_session):
    headers = _owner_headers(client, db_session)
    first = _archived(db_session, phone="01000000085")
    second = _archived(
        db_session,
        first_name="Second",
        last_name="Archived",
        phone="+201000000085",
    )

    resp = client.post(
        "/api/v1/customers/bulk/restore",
        json={"customer_ids": [first.customer_id, second.customer_id]},
        headers=headers,
    )

    assert resp.status_code == 409, resp.text
    assert "مكرر داخل العملاء المحددين" in resp.json()["detail"]
    _assert_still_archived(db_session, first)
    _assert_still_archived(db_session, second)


def test_reactivate_via_create_reports_active_owner_and_keeps_archive(
    client, db_session
):
    headers = _owner_headers(client, db_session)
    db_session.add(
        Customer(first_name="Active", last_name="Owner", phone="+201000000086")
    )
    db_session.commit()
    archived = _archived(db_session, phone="01000000086", archive_reason="قديم")

    resp = client.post(
        "/api/v1/customers",
        json={
            "first_name": "New",
            "last_name": "Attempt",
            "phone": "01000000086",
        },
        headers=headers,
    )

    assert resp.status_code in (400, 409), resp.text
    detail = resp.json()["detail"]
    assert "Active Owner" in detail
    _assert_still_archived(db_session, archived, reason="قديم")
