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


def test_barber_cannot_reach_the_customer_directory(client, db_session):
    """The UI never shows /customers to a barber; the API must agree."""
    make_user(db_session, username="cust_barber", role="barber")
    headers = auth_headers(client, username="cust_barber")

    assert client.get("/api/v1/customers", headers=headers).status_code == 403
    assert client.get("/api/v1/customers/search?q=010", headers=headers).status_code == 403
    created = client.post(
        "/api/v1/customers",
        json={"first_name": "لا", "last_name": "مسموح", "phone": "01000000123"},
        headers=headers,
    )
    assert created.status_code == 403


def test_revoked_customers_page_blocks_the_api(client, db_session):
    """A per-user page revocation must apply to the API, not just the menu."""
    cashier = make_user(db_session, username="cust_revoked", role="cashier")
    cashier.permissions = {"/customers": False}
    db_session.commit()
    headers = auth_headers(client, username="cust_revoked")

    assert client.get("/api/v1/customers", headers=headers).status_code == 403
    assert (
        client.post(
            "/api/v1/customers",
            json={"first_name": "ممنوع", "last_name": "الصفحة", "phone": "01000000124"},
            headers=headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/customers/bulk/archive",
            json={"ids": [1], "reason": "اختبار صلاحية"},
            headers=headers,
        ).status_code
        == 403
    )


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


def test_visit_segments_are_independent_of_loyalty_tier(client, db_session):
    """`segment=vip` means frequent visitor, never the loyalty tier (CUST-12)."""
    make_user(db_session)
    db_session.add_all([
        # A gold-tier customer with few visits is not in the frequent segment…
        Customer(first_name="Gold", last_name="Few", phone="01000000201", visits_count=3, current_tier="gold"),
        # …and a bronze-tier customer with many visits is.
        Customer(first_name="Bronze", last_name="Many", phone="01000000202", visits_count=20, current_tier="bronze"),
        # Boundary: 10 visits is regular, 11 is frequent.
        Customer(first_name="Ten", last_name="Visits", phone="01000000203", visits_count=10),
        Customer(first_name="Eleven", last_name="Visits", phone="01000000204", visits_count=11),
        Customer(first_name="New", last_name="One", phone="01000000205", visits_count=1),
    ])
    db_session.commit()
    headers = auth_headers(client)

    def rows(segment):
        resp = client.get(
            "/api/v1/customers", params={"segment": segment}, headers=headers
        )
        assert resp.status_code == 200, resp.text
        return resp.json()

    assert {c["first_name"] for c in rows("vip")} == {"Bronze", "Eleven"}
    assert {c["first_name"] for c in rows("regular")} == {"Gold", "Ten"}
    assert {c["first_name"] for c in rows("new")} == {"New"}

    # The frequent filter does not rewrite the tier: the bronze-tier regular
    # visitor stays bronze while appearing under the legacy `vip` segment.
    by_name = {c["first_name"]: c for c in rows("vip")}
    assert by_name["Bronze"]["current_tier"] == "bronze"

    stats = client.get("/api/v1/customers/stats", headers=headers).json()
    assert stats["vip_count"] == 2
    assert stats["regular_count"] == 2
    assert stats["new_count"] == 1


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


def test_list_customers_search_treats_wildcards_literally(client, db_session):
    make_user(db_session)
    db_session.add_all([
        Customer(first_name="Discount", last_name="100%", phone="01000000101"),
        Customer(first_name="Discount", last_name="100X", phone="01000000102"),
        Customer(first_name="Under", last_name="score_here", phone="01000000103"),
        Customer(first_name="Under", last_name="scoreXhere", phone="01000000104"),
    ])
    db_session.commit()
    headers = auth_headers(client)

    # `%` and `_` are LIKE metacharacters; a search term must match them
    # literally instead of turning into "everything".
    percent = client.get("/api/v1/customers", params={"q": "100%"}, headers=headers)
    assert percent.status_code == 200, percent.text
    assert [c["last_name"] for c in percent.json()] == ["100%"]

    underscore = client.get(
        "/api/v1/customers", params={"q": "score_here"}, headers=headers
    )
    assert underscore.status_code == 200, underscore.text
    assert [c["last_name"] for c in underscore.json()] == ["score_here"]


def test_duplicate_scan_cache_is_shared_and_invalidated_by_writes(
    client, db_session, monkeypatch
):
    from app.api.v1.endpoints import customers_duplicates as duplicates

    make_user(db_session)
    headers = auth_headers(client)
    duplicates.invalidate_duplicate_scan_cache()

    calls = {"count": 0}
    real_scan = duplicates._customer_identity_rows

    def counting_scan(db):
        calls["count"] += 1
        return real_scan(db)

    monkeypatch.setattr(duplicates, "_customer_identity_rows", counting_scan)

    first = client.get("/api/v1/customers/duplicates", headers=headers)
    second = client.get("/api/v1/customers/duplicates", headers=headers)
    assert first.status_code == 200 and second.status_code == 200
    # The dialog reopening within the TTL must not rescan every customer.
    assert calls["count"] == 1

    # Any write to the customers table invalidates immediately: the new pair
    # is visible without waiting for the TTL.
    db_session.add_all([
        Customer(first_name="Fresh", last_name="Pair", phone="01000000081"),
        Customer(first_name="Fresh", last_name="Pair", phone="01000000082"),
    ])
    db_session.commit()
    third = client.get("/api/v1/customers/duplicates", headers=headers)
    assert third.status_code == 200, third.text
    assert calls["count"] == 2
    assert len(third.json()["groups"]) == 1
    assert third.json()["total_groups"] == 1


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


def test_customer_export_is_bounded_and_audited(client, db_session, monkeypatch):
    from app.models.activity_log import ActivityLog

    make_user(db_session, username="owner_exp", role="owner")
    headers = auth_headers(client, username="owner_exp")
    db_session.add_all(
        [
            Customer(first_name="A", last_name="One", phone="01000000031"),
            Customer(first_name="B", last_name="Two", phone="01000000032"),
        ]
    )
    db_session.commit()

    ok = client.get(
        "/api/v1/exports/customers/csv", params={"segment": "all"}, headers=headers
    )
    assert ok.status_code == 200, ok.text

    log = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.entity_type == "customer", ActivityLog.action == "export")
        .order_by(ActivityLog.id.desc())
        .first()
    )
    assert log is not None
    assert "2 صف" in (log.description or "")
    assert "segment=all" in (log.description or "")

    # The same rows now exceed a (patched) cap: an explicit 422, not a
    # silently truncated file.
    monkeypatch.setattr(
        "app.api.v1.endpoints.exports.FINANCIAL_EXPORT_MAX_ROWS", 1
    )
    refused = client.get("/api/v1/exports/customers/csv", headers=headers)
    assert refused.status_code == 422, refused.text


def test_customer_export_respects_revoked_page(client, db_session):
    # Accountant passes the export policy (restrictExportsToManagers), so a
    # 403 here can only come from the per-user page revocation.
    user = make_user(db_session, username="exp_revoked", role="accountant")
    user.permissions = {"/customers": False}
    db_session.commit()
    headers = auth_headers(client, username="exp_revoked")

    resp = client.get("/api/v1/exports/customers/csv", headers=headers)
    assert resp.status_code == 403, resp.text


def test_bulk_archive_is_management_only_and_needs_a_reason(client, db_session):
    make_user(db_session, username="bulk_manager", role="manager")
    make_user(db_session, username="bulk_cashier", role="cashier")
    customer = Customer(first_name="Bulk", last_name="Target", phone="01000000041")
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)

    denied = client.post(
        "/api/v1/customers/bulk/archive",
        json={"ids": [customer.customer_id], "reason": "تنظيف سجلات"},
        headers=auth_headers(client, username="bulk_cashier"),
    )
    assert denied.status_code == 403, denied.text

    manager_headers = auth_headers(client, username="bulk_manager")
    no_reason = client.post(
        "/api/v1/customers/bulk/archive",
        json={"ids": [customer.customer_id]},
        headers=manager_headers,
    )
    assert no_reason.status_code == 422, no_reason.text

    archived = client.post(
        "/api/v1/customers/bulk/archive",
        json={"ids": [customer.customer_id], "reason": "تنظيف سجلات"},
        headers=manager_headers,
    )
    assert archived.status_code == 200, archived.text
    db_session.refresh(customer)
    assert customer.is_deleted is True
    assert customer.archive_reason == "تنظيف سجلات"

    # Same policy on the way back: the manager who archived can restore.
    restored = client.post(
        "/api/v1/customers/bulk/restore",
        json={"customer_ids": [customer.customer_id]},
        headers=manager_headers,
    )
    assert restored.status_code == 200, restored.text


def test_single_archive_follows_the_same_management_policy(client, db_session):
    make_user(db_session, username="single_manager", role="manager")
    customer = Customer(first_name="Single", last_name="Target", phone="01000000042")
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)

    archived = client.request(
        "DELETE",
        f"/api/v1/customers/{customer.customer_id}",
        json={"archive_reason": "طلب العميل"},
        headers=auth_headers(client, username="single_manager"),
    )
    assert archived.status_code == 204, archived.text
