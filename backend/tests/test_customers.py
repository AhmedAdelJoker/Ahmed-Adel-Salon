from tests.helpers import auth_headers, make_user
from app.models.customer import Customer


def _seed_customers(db_session):
    rows = [
        Customer(first_name="VIP", last_name="One", phone="01000000001", visits_count=20, lifetime_spend=5000),
        Customer(first_name="Regular", last_name="Two", phone="01000000002", visits_count=5, lifetime_spend=1000),
        Customer(first_name="New", last_name="Three", phone="01000000003", visits_count=0, lifetime_spend=0),
    ]
    db_session.add_all(rows)
    db_session.commit()
    # "Dup" intentionally shares Regular's raw phone to exercise duplicate
    # detection. The phone_norm partial unique index now forbids a second
    # ACTIVE row with the same normalized phone (and the model's listener
    # derives phone_norm from phone on insert), so the legacy duplicate is
    # inserted with a placeholder phone, then rewritten in one bulk UPDATE
    # (which bypasses ORM events) to the shared raw phone with norm NULL.
    dup = Customer(first_name="Dup", last_name="Four", phone="01000000099", visits_count=1, lifetime_spend=100)
    db_session.add(dup)
    db_session.commit()
    db_session.query(Customer).filter(
        Customer.first_name == "Dup"
    ).update({"phone": "01000000002", "phone_norm": None}, synchronize_session=False)
    db_session.commit()
    db_session.refresh(dup)
    rows.append(dup)
    return rows


def test_list_customers_requires_auth(client):
    resp = client.get("/api/v1/customers")
    assert resp.status_code in (401, 403)


def test_list_customers_empty(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/customers", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
    assert resp.json() == []


def test_get_customer_not_found(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/customers/999999", headers=auth_headers(client))
    assert resp.status_code == 404


def test_list_customers_pagination_and_total_header(client, db_session):
    make_user(db_session)
    _seed_customers(db_session)
    headers = auth_headers(client)
    page1 = client.get("/api/v1/customers", params={"limit": 2}, headers=headers)
    assert page1.status_code == 200, page1.text
    assert len(page1.json()) == 2
    assert page1.headers.get("x-total-count") == "4"
    page2 = client.get(
        "/api/v1/customers", params={"limit": 2, "offset": 2}, headers=headers
    )
    assert len(page2.json()) == 2
    ids1 = {c["customer_id"] for c in page1.json()}
    ids2 = {c["customer_id"] for c in page2.json()}
    assert ids1.isdisjoint(ids2)


def test_list_customers_skip_alias(client, db_session):
    make_user(db_session)
    _seed_customers(db_session)
    headers = auth_headers(client)
    resp = client.get(
        "/api/v1/customers", params={"limit": 2, "skip": 2}, headers=headers
    )
    assert resp.status_code == 200, resp.text
    assert len(resp.json()) == 2
    assert resp.headers.get("x-total-count") == "4"


def test_list_customers_search_q(client, db_session):
    make_user(db_session)
    _seed_customers(db_session)
    headers = auth_headers(client)
    by_name = client.get("/api/v1/customers", params={"q": "vip"}, headers=headers)
    assert by_name.status_code == 200, by_name.text
    assert len(by_name.json()) == 1
    assert by_name.json()[0]["first_name"] == "VIP"
    by_phone = client.get(
        "/api/v1/customers", params={"q": "01000000003"}, headers=headers
    )
    assert len(by_phone.json()) == 1
    assert by_phone.json()[0]["first_name"] == "New"


def test_list_customers_segment_filter(client, db_session):
    make_user(db_session)
    _seed_customers(db_session)
    headers = auth_headers(client)
    vip = client.get("/api/v1/customers", params={"segment": "vip"}, headers=headers)
    assert [c["first_name"] for c in vip.json()] == ["VIP"]
    new = client.get("/api/v1/customers", params={"segment": "new"}, headers=headers)
    assert {c["first_name"] for c in new.json()} == {"New", "Dup"}
    regular = client.get(
        "/api/v1/customers", params={"segment": "regular"}, headers=headers
    )
    assert [c["first_name"] for c in regular.json()] == ["Regular"]


def test_customers_stats(client, db_session):
    make_user(db_session)
    _seed_customers(db_session)
    headers = auth_headers(client)
    resp = client.get("/api/v1/customers/stats", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 4
    assert body["vip_count"] == 1
    assert body["regular_count"] == 1
    assert body["new_count"] == 2
    assert body["avg_spend"] == round((5000 + 1000 + 0 + 100) / 4, 2)
    assert body["duplicate_group_count"] == 1
    assert body["duplicate_customer_count"] == 2


def test_customers_stats_requires_auth(client):
    resp = client.get("/api/v1/customers/stats")
    assert resp.status_code in (401, 403)


def _seed_archived_customers(db_session):
    from datetime import datetime

    db_session.add_all([
        Customer(
            first_name="Archived", last_name="One", phone="01000000011",
            is_deleted=True, deleted_at=datetime(2026, 1, 1, 10, 0),
        ),
        Customer(
            first_name="Archived", last_name="Two", phone="01000000012",
            is_deleted=True, deleted_at=datetime(2026, 2, 1, 10, 0),
        ),
        Customer(
            first_name="Archived", last_name="Three", phone="01000000013",
            is_deleted=True, deleted_at=datetime(2026, 3, 1, 10, 0),
        ),
        Customer(first_name="Active", last_name="Only", phone="01000000014"),
    ])
    db_session.commit()


def test_archive_list_pagination_search_and_total(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    _seed_archived_customers(db_session)
    headers = auth_headers(client, username="owner1")

    page1 = client.get(
        "/api/v1/customers/archive", params={"limit": 2}, headers=headers
    )
    assert page1.status_code == 200, page1.text
    assert page1.headers.get("x-total-count") == "3"
    # Newest deletion first, and the active customer never appears.
    assert [c["last_name"] for c in page1.json()] == ["Three", "Two"]
    assert "archive_reason" in page1.json()[0]

    page2 = client.get(
        "/api/v1/customers/archive",
        params={"limit": 2, "offset": 2},
        headers=headers,
    )
    assert [c["last_name"] for c in page2.json()] == ["One"]

    by_phone = client.get(
        "/api/v1/customers/archive",
        params={"q": "01000000012"},
        headers=headers,
    )
    assert by_phone.status_code == 200, by_phone.text
    assert by_phone.headers.get("x-total-count") == "1"
    assert [c["last_name"] for c in by_phone.json()] == ["Two"]


def test_archive_list_denies_cashier(client, db_session):
    make_user(db_session)  # cashier
    resp = client.get(
        "/api/v1/customers/archive", headers=auth_headers(client)
    )
    assert resp.status_code == 403


def test_list_customers_server_sort(client, db_session):
    make_user(db_session)
    _seed_customers(db_session)
    headers = auth_headers(client)

    by_name = client.get(
        "/api/v1/customers", params={"sort": "name"}, headers=headers
    )
    assert [c["first_name"] for c in by_name.json()] == [
        "Dup", "New", "Regular", "VIP",
    ]

    by_visits_desc = client.get(
        "/api/v1/customers",
        params={"sort": "-visits_count"},
        headers=headers,
    )
    assert [c["first_name"] for c in by_visits_desc.json()] == [
        "VIP", "Regular", "Dup", "New",
    ]


def test_duplicates_include_conservative_fuzzy_names(client, db_session):
    make_user(db_session)
    db_session.add_all([
        Customer(first_name="Ahmad", last_name="Adel", phone="01000000061"),
        Customer(first_name="Ahmed", last_name="Adel", phone="01000000062"),
        Customer(first_name="Ahmed", last_name="Mohamed", phone="01000000064"),
    ])
    db_session.commit()

    resp = client.get("/api/v1/customers/duplicates", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
    fuzzy = [
        g for g in resp.json()["groups"] if g["match_reason"] == "name_fuzzy"
    ]
    assert len(fuzzy) == 1
    assert len(fuzzy[0]["customers"]) == 2
    assert {c["first_name"] for c in fuzzy[0]["customers"]} == {"Ahmad", "Ahmed"}


def test_duplicates_group_by_name_and_phone_tail(client, db_session):
    make_user(db_session)
    db_session.add_all([
        Customer(first_name="Ahmed", last_name="Adel", phone="01000000041"),
        Customer(first_name="Ahmed", last_name="Adel", phone="01000000042"),
        Customer(first_name="Nour", last_name="Hassan", phone="01012345678"),
        # Same last 9 digits, different name and a missing leading zero.
        Customer(first_name="Mona", last_name="Saleh", phone="1012345678"),
        Customer(first_name="Other", last_name="Person", phone="01000000043"),
    ])
    db_session.commit()
    headers = auth_headers(client)

    resp = client.get("/api/v1/customers/duplicates", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["truncated"] is False
    assert {g["match_reason"] for g in body["groups"]} == {"name", "phone_tail"}
    keys = [g["key"] for g in body["groups"]]
    assert len(keys) == len(set(keys))
    assert all(len(g["customers"]) >= 2 for g in body["groups"])

    # The alert counts come from /stats; they must match the dialog groups or
    # the alert shows 0 and the dialog can never be opened.
    stats = client.get("/api/v1/customers/stats", headers=headers).json()
    assert stats["duplicate_group_count"] == 2
    assert stats["duplicate_customer_count"] == 4


def test_canonical_tier_name():
    from app.services.loyalty_service import canonical_tier_name

    assert canonical_tier_name("Bronze") == "bronze"
    assert canonical_tier_name("برونزي") == "bronze"
    assert canonical_tier_name("ذهبي") == "gold"
    assert canonical_tier_name("فضي") == "silver"
    assert canonical_tier_name("Platinum") == "Platinum"
    assert canonical_tier_name(None) == "bronze"


def test_restore_clears_archive_metadata(client, db_session):
    from datetime import datetime

    owner = make_user(db_session, username="owner1", role="owner")
    customer = Customer(
        first_name="Back", last_name="Again", phone="01000000031",
        is_deleted=True, deleted_at=datetime(2026, 1, 1, 10, 0),
        deleted_by_user_id=owner.id, archive_reason="اختبار استعادة",
    )
    db_session.add(customer)
    db_session.commit()

    resp = client.post(
        f"/api/v1/customers/{customer.customer_id}/restore",
        headers=auth_headers(client, username="owner1"),
    )
    assert resp.status_code == 200, resp.text
    db_session.refresh(customer)
    assert customer.is_deleted is False
    assert customer.deleted_at is None
    assert customer.deleted_by_user_id is None
    assert customer.archive_reason is None


def test_archive_export_exports_archived_not_active(client, db_session):
    from datetime import datetime

    make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    db_session.add(Customer(first_name="Active", last_name="Only", phone="01000000021"))
    db_session.commit()

    empty = client.get("/api/v1/exports/customers/archive/excel", headers=headers)
    assert empty.status_code == 200, empty.text
    # Only an active customer exists: the archive export must be empty.
    assert empty.headers.get("x-export-empty") == "1"

    db_session.add(
        Customer(
            first_name="Gone", last_name="Two", phone="01000000022",
            is_deleted=True, deleted_at=datetime(2026, 2, 1, 10, 0),
            archive_reason="اختبار",
        )
    )
    db_session.commit()

    filled = client.get("/api/v1/exports/customers/archive/excel", headers=headers)
    assert filled.status_code == 200, filled.text
    assert filled.headers.get("x-export-empty") == "0"
