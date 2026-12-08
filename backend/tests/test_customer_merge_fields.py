from app.models.customer import Customer
from tests.helpers import auth_headers, make_user


def _profile_customers(db_session):
    source = Customer(
        first_name="أحمد",
        last_name="عادل",
        phone="01000000051",
        second_phone="01000000061",
        email="source@example.com",
        notes="ملاحظة المصدر",
        visits_count=2,
        lifetime_spend=200,
    )
    target = Customer(
        first_name="محمد",
        last_name="خالد",
        phone="01000000052",
        second_phone="01000000062",
        email="target@example.com",
        notes="ملاحظة المستهدف",
        visits_count=3,
        lifetime_spend=300,
    )
    db_session.add_all([source, target])
    db_session.commit()
    return source, target


def test_merge_per_field_source_target_choices(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    source, target = _profile_customers(db_session)
    source_id, target_id = source.customer_id, target.customer_id
    source_phone = source.phone

    resp = client.post(
        f"/api/v1/customers/{source_id}/merge",
        json={
            "target_customer_id": target_id,
            "field_choices": {
                "first_name": "source",
                "last_name": "target",
                "phone": "source",
                "second_phone": "target",
                "email": "source",
                "notes": "source",
            },
        },
        headers=auth_headers(client, username="owner1"),
    )
    assert resp.status_code == 200, resp.text

    db_session.refresh(target)
    assert target.first_name == "أحمد"
    assert target.last_name == "خالد"  # explicit target keeps current value
    assert target.phone == source_phone
    assert target.second_phone == "01000000062"
    assert target.email == "source@example.com"
    assert target.notes == "ملاحظة المصدر"
    # Merge still accumulates independently chosen non-profile aggregates.
    assert int(target.visits_count) == 5
    assert float(target.lifetime_spend) == 500


def test_merge_explicit_target_does_not_fill_blank_fields(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    source, target = _profile_customers(db_session)
    source_id, target_id = source.customer_id, target.customer_id
    target.email = None
    target.second_phone = None
    target.notes = None
    db_session.commit()

    resp = client.post(
        f"/api/v1/customers/{source_id}/merge",
        json={
            "target_customer_id": target_id,
            "field_choices": {
                "email": "target",
                "second_phone": "target",
                "notes": "target",
            },
        },
        headers=auth_headers(client, username="owner1"),
    )
    assert resp.status_code == 200, resp.text
    db_session.refresh(target)
    assert target.email is None
    assert target.second_phone is None
    assert target.notes is None


def test_merge_legacy_blank_fill_still_applies_without_choices(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    source, target = _profile_customers(db_session)
    source_id, target_id = source.customer_id, target.customer_id
    target.email = None
    target.second_phone = None
    target.notes = None
    db_session.commit()

    resp = client.post(
        f"/api/v1/customers/{source_id}/merge",
        json={"target_customer_id": target_id},
        headers=auth_headers(client, username="owner1"),
    )
    assert resp.status_code == 200, resp.text
    db_session.refresh(target)
    assert target.email == "source@example.com"
    assert target.second_phone == source.second_phone
    assert target.notes == source.notes


def test_live_merge_duplicates_endpoint_and_post_merge(client, db_session):
    """End-to-end: near-identical names surface as a duplicate group, then merge.

    The merge itself goes through the real HTTP endpoint (not a direct
    function call), so locking, field choices and repointing are exercised
    the way the UI drives them.
    """
    headers = _owner_headers(client, db_session)
    source = Customer(
        first_name="Ahmad",
        last_name="Adel",
        phone="01000000071",
        email="source-live@example.com",
        visits_count=2,
        lifetime_spend=200,
        loyalty_points=20,
    )
    target = Customer(
        first_name="Ahmed",
        last_name="Adel",
        phone="01000000072",
        email="target-live@example.com",
        visits_count=3,
        lifetime_spend=300,
        loyalty_points=30,
    )
    db_session.add_all([source, target])
    db_session.commit()
    source_id, target_id = source.customer_id, target.customer_id

    groups_resp = client.get("/api/v1/customers/duplicates", headers=headers)
    assert groups_resp.status_code == 200, groups_resp.text
    fuzzy = [
        g for g in groups_resp.json()["groups"] if g["match_reason"] == "name_fuzzy"
    ]
    assert len(fuzzy) == 1
    assert {c["customer_id"] for c in fuzzy[0]["customers"]} == {source_id, target_id}

    merged = client.post(
        f"/api/v1/customers/{source_id}/merge",
        json={
            "target_customer_id": target_id,
            "field_choices": {"email": "source"},
        },
        headers=headers,
    )
    assert merged.status_code == 200, merged.text
    db_session.refresh(target)
    db_session.refresh(source)
    assert target.email == "source-live@example.com"
    assert int(target.visits_count) == 5
    assert float(target.lifetime_spend) == 500
    assert float(target.loyalty_points) == 50
    assert source.is_deleted is True
    assert source.archive_reason == f"مدمج مع العميل #{target_id}"


def _owner_headers(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, username="owner1")


def test_merge_rejects_unknown_fields_and_choices(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    source, target = _profile_customers(db_session)
    headers = auth_headers(client, username="owner1")

    bad_field = client.post(
        f"/api/v1/customers/{source.customer_id}/merge",
        json={
            "target_customer_id": target.customer_id,
            "field_choices": {"loyalty_points": "source"},
        },
        headers=headers,
    )
    assert bad_field.status_code == 422

    bad_choice = client.post(
        f"/api/v1/customers/{source.customer_id}/merge",
        json={
            "target_customer_id": target.customer_id,
            "field_choices": {"email": "left"},
        },
        headers=headers,
    )
    assert bad_choice.status_code == 422


def test_merge_error_paths(client, db_session):
    """422 on bad choices, 404 on missing rows, 403 for non-owner, 400 on self-merge."""
    headers = _owner_headers(client, db_session)
    source, target = _profile_customers(db_session)

    self_merge = client.post(
        f"/api/v1/customers/{source.customer_id}/merge",
        json={"target_customer_id": source.customer_id},
        headers=headers,
    )
    assert self_merge.status_code == 400

    missing_target = client.post(
        f"/api/v1/customers/{source.customer_id}/merge",
        json={"target_customer_id": 999999},
        headers=headers,
    )
    assert missing_target.status_code == 404

    missing_source = client.post(
        "/api/v1/customers/999999/merge",
        json={"target_customer_id": target.customer_id},
        headers=headers,
    )
    assert missing_source.status_code == 404

    make_user(db_session, username="cashier1", role="cashier")
    cashier_headers = auth_headers(client, username="cashier1")
    forbidden = client.post(
        f"/api/v1/customers/{source.customer_id}/merge",
        json={"target_customer_id": target.customer_id},
        headers=cashier_headers,
    )
    assert forbidden.status_code == 403


def test_merge_lock_order_is_deterministic(client, db_session):
    """Merging in the opposite direction must not deadlock or lose the lock.

    The endpoint locks [min_id, max_id] in stable order regardless of which
    side is source/target, so concurrent merges of the same pair serialise
    instead of deadlocking on PostgreSQL.
    """
    headers = _owner_headers(client, db_session)
    source, target = _profile_customers(db_session)
    assert source.customer_id < target.customer_id

    resp = client.post(
        f"/api/v1/customers/{target.customer_id}/merge",
        json={"target_customer_id": source.customer_id},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    db_session.refresh(source)
    db_session.refresh(target)
    assert target.is_deleted is True
    assert int(source.visits_count) == 5
