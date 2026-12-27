from tests.helpers import auth_headers, make_user
from tests.test_appointments import _seed_barber, _seed_service
from tests.test_dashboard import _seed_customer


def test_fast_walkin_creates_customer_and_booking(client, db_session):
    make_user(db_session)
    headers = auth_headers(client)
    barber = _seed_barber(db_session)
    service = _seed_service(db_session)

    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "first_name": "Walk",
            "phone": "01008009000",
            "barber_id": barber.id,
            "service_ids": [service.id],
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["customer_id"]
    assert body["barber_id"] == barber.id
    assert body["booking_source"] == "walk_in"
    # Regression: SessionLocal(autoflush=False) used to make this read the
    # still-pending service rows as an empty table, so the session was created
    # with 0.00 and no visible services.
    assert len(body["services"]) == 1
    assert float(body["total_estimated_price"]) == 100
    assert body["total_estimated_duration_minutes"] == 30


def test_fast_walkin_reuses_existing_customer(client, db_session):
    make_user(db_session)
    headers = auth_headers(client)
    customer = _seed_customer(db_session, first_name="Known", phone="01007006000")
    barber = _seed_barber(db_session)

    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={"phone": "01007006000", "barber_id": barber.id},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["customer_id"] == customer.customer_id


def test_fast_walkin_requires_name_or_phone(client, db_session):
    make_user(db_session)
    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={"barber_id": 1},
        headers=auth_headers(client),
    )
    assert resp.status_code == 422


def test_fast_walkin_reuses_customer_across_phone_spellings(client, db_session):
    """Same person, other prefix spelling: raw equality used to mint a
    duplicate customer; normalized matching must reuse the record."""
    make_user(db_session)
    headers = auth_headers(client)
    existing = _seed_customer(db_session, first_name="Sara", phone="+201007006000")
    barber = _seed_barber(db_session)

    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "first_name": "Sara",
            "phone": "01007006000",
            "employee_id": barber.id,
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["customer_id"] == existing.customer_id


def test_fast_walkin_matches_second_phone(client, db_session):
    make_user(db_session)
    headers = auth_headers(client)
    existing = _seed_customer(db_session, first_name="Sara", phone="01001112222")
    existing.second_phone = "01007006000"
    db_session.commit()
    barber = _seed_barber(db_session)

    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "first_name": "Sara",
            "phone": "01007006000",
            "employee_id": barber.id,
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["customer_id"] == existing.customer_id


def test_fast_walkin_does_not_reuse_deleted_customer(client, db_session):
    """A deleted (archived) record must not silently become bookable again;
    the walk-in creates a fresh customer instead."""
    make_user(db_session)
    headers = auth_headers(client)
    deleted = _seed_customer(
        db_session, first_name="Gone", phone="01007006000", is_deleted=True
    )
    barber = _seed_barber(db_session)

    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "first_name": "Gone",
            "phone": "01007006000",
            "employee_id": barber.id,
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["customer_id"] != deleted.customer_id
