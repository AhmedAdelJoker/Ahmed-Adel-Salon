"""Domain-scoped PATCH endpoints for business settings (P2 split).

The legacy full-row PUT keeps working untouched; each PATCH domain owns a
small schema, shares the same optimistic-locking write path, and enforces
the same role gates (managers: working hours only).
"""
from tests.helpers import auth_headers, make_user

HOURS = {"monday": {"is_open": True, "open_time": "09:00", "close_time": "17:00"}}


def _owner(client, db_session):
    make_user(db_session, username="owner1", password="Owner123", role="owner")
    return auth_headers(client, "owner1", "Owner123")


def _manager(client, db_session):
    make_user(db_session, username="mgr1", password="Manager123", role="manager")
    return auth_headers(client, "mgr1", "Manager123")


def _patch(client, headers, domain, payload):
    return client.patch(f"/api/v1/business-settings/{domain}", json=payload, headers=headers)


def test_patch_shop_updates_identity_and_bumps_version(client, db_session):
    headers = _owner(client, db_session)
    before = client.get("/api/v1/business-settings", headers=headers).json()

    resp = _patch(client, headers, "shop", {"salonName": "صالونpatch", "taxRate": 5})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["salonName"] == "صالونpatch"
    assert float(body["taxRate"]) == 5
    assert body["version"] == before["version"] + 1


def test_patch_shop_rejects_stale_version_with_409(client, db_session):
    headers = _owner(client, db_session)
    version = client.get("/api/v1/business-settings", headers=headers).json()["version"]

    first = _patch(client, headers, "shop", {"salonName": "أول", "expectedVersion": version})
    assert first.status_code == 200, first.text

    stale = _patch(client, headers, "shop", {"salonName": "ثاني", "expectedVersion": version})
    assert stale.status_code == 409, stale.text
    assert stale.json()["conflicts"]


def test_patch_shop_as_manager_is_forbidden(client, db_session):
    headers = _manager(client, db_session)
    resp = _patch(client, headers, "shop", {"salonName": "صالون المدير"})
    assert resp.status_code == 403, resp.text


def test_patch_working_hours_as_manager_is_allowed(client, db_session):
    headers = _manager(client, db_session)
    resp = _patch(client, headers, "working-hours", {"workingHours": HOURS})
    assert resp.status_code == 200, resp.text
    assert resp.json()["workingHours"]["monday"]["close_time"] == "17:00"


def test_patch_landing_ignores_foreign_fields(client, db_session):
    headers = _owner(client, db_session)
    before = client.get("/api/v1/business-settings", headers=headers).json()

    resp = _patch(
        client,
        headers,
        "landing",
        {"landingHeroTitle": "عنوان جديد", "salonName": "لا يجب تطبيقه"},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["landingHeroTitle"] == "عنوان جديد"
    assert body["salonName"] == before["salonName"]


def test_patch_loyalty_validates_payload(client, db_session):
    headers = _owner(client, db_session)

    invalid = _patch(client, headers, "loyalty", {"loyalty_settings": {"enabled": True, "tiers": []}})
    assert invalid.status_code == 422, invalid.text

    valid = _patch(
        client,
        headers,
        "loyalty",
        {
            "loyalty_settings": {
                "enabled": True,
                "points_per_egp": 0.2,
                "redemption_rate": 0.5,
                "points_expiry_months": 6,
                "tiers": [{"name": "عام", "min_visits": 0, "discount_percent": 0}],
            }
        },
    )
    assert valid.status_code == 200, valid.text
    assert valid.json()["loyaltySettings"]["points_per_egp"] == 0.2


def test_patch_financial_updates_monthly_target(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(client, headers, "financial", {"monthlyRevenueTarget": 750000})
    assert resp.status_code == 200, resp.text
    assert resp.json()["monthlyRevenueTarget"] == 750000


def test_legacy_full_row_put_is_gone(client, db_session):
    """The PUT was removed after every client migrated to the PATCH domains."""
    headers = _owner(client, db_session)
    resp = client.put("/api/v1/business-settings", json={"salonName": "قديم"}, headers=headers)
    assert resp.status_code == 405, resp.text


def test_patch_shop_normalizes_print_settings(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(
        client,
        headers,
        "shop",
        {"printSettings": {"paperWidth": 58, "showLogo": False}},
    )
    assert resp.status_code == 200, resp.text
    printed = resp.json()["printSettings"]
    assert printed["paper_width"] == 58
    assert printed["show_logo"] is False
