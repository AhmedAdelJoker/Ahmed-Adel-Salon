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
