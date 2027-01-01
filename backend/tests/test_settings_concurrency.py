"""Concurrency control, audit trail and publish-staleness on business settings."""
from datetime import date, timedelta

from app.models.activity_log import ActivityLog
from app.models.business_settings import BusinessSettings
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, "owner1")


def _patch(client, headers, payload):
    # Every payload in this file is single-domain: schedule writes go to the
    # working-hours endpoint, everything else (identity, address, print,
    # currency) to the shop endpoint — the two PATCH domains that replaced
    # the legacy full-row PUT these tests used to exercise.
    domain = "working-hours" if "workingHours" in payload else "shop"
    return client.patch(
        f"/api/v1/business-settings/{domain}", json=payload, headers=headers
    )


def test_currency_reaches_the_public_catalog(client, db_session):
    """`currency` was read by the public catalog but never snapshotted.

    The snapshot therefore never contained the key, and the site received
    `None` for it forever no matter what the salon chose.
    """
    headers = _owner(client, db_session)
    _patch(client, headers, {"currency": "EGP"})
    client.post("/api/v1/business-settings/publish-site", headers=headers)

    catalog = client.get("/api/v1/public/booking-catalog").json()
    assert catalog["business"]["currency"] == "EGP"


def test_read_exposes_a_version(client, db_session):
    headers = _owner(client, db_session)
    body = client.get("/api/v1/business-settings", headers=headers).json()
    assert body["version"] == 1
    # Never-published counts as stale. The publish button is gated on this flag,
    # so a `False` here left a fresh install unable to ever publish.
    assert body["publicSiteStale"] is True
    assert body["publicSitePublishedAt"] is None


def test_legal_identity_fields_round_trip(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(client, headers, {
        "salonName": "صالون",
        "legalName": "صالون مصر للتجارة",
        "taxId": "123-456-789",
        "businessEmail": "hello@example.com",
    })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["legalName"] == "صالون مصر للتجارة"
    assert body["taxId"] == "123-456-789"
    assert body["businessEmail"] == "hello@example.com"

    fetched = client.get("/api/v1/business-settings", headers=headers).json()
    assert fetched["legalName"] == "صالون مصر للتجارة"
    assert fetched["taxId"] == "123-456-789"
    assert fetched["businessEmail"] == "hello@example.com"


def test_save_bumps_the_version(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(client, headers, {"salonName": "صالون الأناقة"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["version"] == 2
    assert resp.json()["salonName"] == "صالون الأناقة"


def test_etag_header_is_returned(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(client, headers, {"salonName": " محل"})
    assert resp.headers["ETag"] == 'W/"2"'


def test_matching_expected_version_succeeds(client, db_session):
    headers = _owner(client, db_session)
    current = client.get("/api/v1/business-settings", headers=headers).json()["version"]
    resp = _patch(client, headers, {"salonName": "س", "expectedVersion": current})
    assert resp.status_code == 200, resp.text


def test_stale_expected_version_is_rejected_with_409(client, db_session):
    """Two owners editing at once: the second save must not clobber the first."""
    headers = _owner(client, db_session)
    first = _patch(client, headers, {"salonName": "من المالك الأول"})
    assert first.status_code == 200

    stale = _patch(client, headers, {"salonName": "من المالك الثاني", "expectedVersion": 1})
    assert stale.status_code == 409, stale.text
    assert "مستخدم آخر" in stale.json()["detail"]


def test_rejected_save_does_not_mutate_the_row(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "الأول"})
    _patch(client, headers, {"salonName": "الثاني", "expectedVersion": 1})

    final = client.get("/api/v1/business-settings", headers=headers).json()
    assert final["salonName"] == "الأول"
    assert final["version"] == 2


def test_safe_merge_applies_non_conflicting_fields_and_reports_conflicts(client, db_session):
    headers = _owner(client, db_session)
    base = client.get("/api/v1/business-settings", headers=headers).json()
    original_name = base["salonName"]

    first = _patch(client, headers, {"salonName": "اسم من المستخدم الأول"})
    assert first.status_code == 200

    merged = _patch(client, headers, {
        "salonName": original_name,
        "legalName": "اسم قانوني من المستخدم الثاني",
        "expectedVersion": base["version"],
        "merge": True,
        "baseValues": {"salon_name": original_name, "legal_name": None},
    })
    assert merged.status_code == 200, merged.text
    assert merged.json()["salonName"] == "اسم من المستخدم الأول"
    assert merged.json()["legalName"] == "اسم قانوني من المستخدم الثاني"

    conflict = _patch(client, headers, {
        "salonName": "اسم من المستخدم الثاني",
        "expectedVersion": base["version"],
        "merge": True,
        "baseValues": {"salon_name": original_name},
    })
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["conflicts"][0]["field"] == "salon_name"
    assert conflict.json()["conflicts"][0]["server"] == "اسم من المستخدم الأول"


def test_omitting_expected_version_still_saves(client, db_session):
    """Backwards compatibility: clients that do not send the field are not blocked."""
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "أ"})
    resp = _patch(client, headers, {"salonName": "ب"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["salonName"] == "ب"


def test_working_hours_save_honours_the_version_guard(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {
        "workingHours": {"monday": {"is_open": True, "open_time": "10:00", "close_time": "22:00"}}
    })
    stale = _patch(client, headers, {
        "workingHours": {"monday": {"is_open": True, "open_time": "12:00", "close_time": "23:00"}},
        "expectedVersion": 1,
    })
    assert stale.status_code == 409, stale.text


def test_empty_payload_does_not_bump_the_version(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(client, headers, {})
    assert resp.status_code == 200
    assert resp.json()["version"] == 1


# --------------------------------------------------------------------------- audit trail


def test_settings_update_writes_an_audit_entry(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "salon name"})

    entries = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "UPDATE_BUSINESS_SETTINGS")
        .all()
    )
    assert len(entries) == 1
    description = entries[0].description
    assert "اسم المنشأة" in description
    assert "الإصدار 2" in description


def test_working_hours_save_logs_its_own_action(client, db_session):
    """Hours changes get a distinct action so they can be audited separately."""
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "salon name"})

    generic = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "UPDATE_BUSINESS_SETTINGS")
        .all()
    )
    assert len(generic) == 1
    assert "ساعات العمل" not in generic[0].description

    _patch(client, headers, {
        "workingHours": {"monday": {"is_open": True, "open_time": "10:00", "close_time": "22:00"}}
    })

    hours_entries = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "UPDATE_WORKING_HOURS")
        .all()
    )
    assert len(hours_entries) == 1
    assert "ساعات العمل" in hours_entries[0].description


def test_presence_endpoint_logs_a_per_day_hours_diff(client, db_session):
    make_user(db_session, username="mgr1", role="manager")
    # first write: everything open
    first = client.post(
        "/api/v1/barber-presence/working-hours",
        json={"working_hours": {
            "monday": {"is_open": True, "open_time": "10:00", "close_time": "22:00"},
            "friday": {"is_open": True, "open_time": "10:00", "close_time": "22:00"},
        }},
        headers=auth_headers(client, "mgr1"),
    )
    assert first.status_code == 200, first.text

    # second write: friday closes and monday shifts
    resp = client.post(
        "/api/v1/barber-presence/working-hours",
        json={"working_hours": {
            "friday": {"is_open": False, "open_time": None, "close_time": None},
            "monday": {"is_open": True, "open_time": "12:00", "close_time": "20:00"},
        }},
        headers=auth_headers(client, "mgr1"),
    )
    assert resp.status_code == 200, resp.text

    entry = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "UPDATE_WORKING_HOURS")
        .order_by(ActivityLog.id.desc())
        .first()
    )
    assert entry is not None
    assert "الجمعة: مغلق" in entry.description
    assert "الاثنين" in entry.description
    assert "12:00" in entry.description


def test_audit_entry_records_the_actor(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "x"})

    entry = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "UPDATE_BUSINESS_SETTINGS")
        .first()
    )
    assert entry.user_id is not None
    assert entry.entity_type == "BusinessSettings"


def test_no_audit_entry_when_nothing_changed(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "unchanged"})

    again = _patch(client, headers, {"salonName": "unchanged"})
    assert again.status_code == 200
    # still only the first write produced a diff worth logging
    count = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "UPDATE_BUSINESS_SETTINGS")
        .count()
    )
    assert count == 1


def test_publish_writes_an_audit_entry(client, db_session):
    headers = _owner(client, db_session)
    resp = client.post("/api/v1/business-settings/publish-site", headers=headers)
    assert resp.status_code == 200, resp.text

    entry = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "PUBLISH_PUBLIC_SITE")
        .first()
    )
    assert entry is not None


# --------------------------------------------------------------------------- structured address


def test_structured_address_composes_the_legacy_one_line_field(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(client, headers, {
        "addressCountry": "مصر",
        "addressCity": "القاهرة",
        "addressArea": "مدينة نصر",
        "addressStreet": "شارع النصر",
        "addressBuilding": "12",
        "addressDetails": "بجوار المسجد",
    })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["address"] == "شارع النصر 12، مدينة نصر، القاهرة، مصر، بجوار المسجد"
    assert body["addressCity"] == "القاهرة"
    assert body["addressStreet"] == "شارع النصر"

    reread = client.get("/api/v1/business-settings", headers=headers).json()
    assert reread["address"] == body["address"]
    assert reread["addressDetails"] == "بجوار المسجد"


def test_plain_address_update_still_works_for_older_clients(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(client, headers, {"address": "عنوان قديم فقط"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["address"] == "عنوان قديم فقط"
    assert body["addressCity"] is None
    assert body["addressDetails"] is None


def test_structured_address_rejects_overlong_parts(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(client, headers, {"addressStreet": "ش" * 250})
    assert resp.status_code == 422, resp.text


# --------------------------------------------------------------------------- print settings


def test_print_settings_default_to_the_80mm_baseline(client, db_session):
    headers = _owner(client, db_session)
    body = client.get("/api/v1/business-settings", headers=headers).json()

    assert body["printSettings"] == {
        "paper_width": 80,
        "show_logo": True,
        "show_tax": True,
        "auto_print": False,
    }


def test_print_settings_round_trip_camel_case(client, db_session):
    headers = _owner(client, db_session)
    desired = {"paperWidth": 58, "showLogo": False, "showTax": False, "autoPrint": True}

    resp = _patch(client, headers, {"printSettings": desired})
    assert resp.status_code == 200, resp.text
    saved = resp.json()["printSettings"]
    assert saved["paper_width"] == 58
    assert saved["show_logo"] is False
    assert saved["show_tax"] is False
    assert saved["auto_print"] is True

    reread = client.get("/api/v1/business-settings", headers=headers).json()
    assert reread["printSettings"] == saved

    audit = client.get("/api/v1/business-settings/audit?limit=1", headers=headers).json()
    assert any("إعدادات الطباعة" in field for field in audit["items"][0]["fields"])


def test_print_settings_reject_unsupported_paper_width(client, db_session):
    headers = _owner(client, db_session)
    resp = _patch(client, headers, {"printSettings": {"paperWidth": 120}})
    assert resp.status_code == 422, resp.text


# --------------------------------------------------------------------------- settings audit trail


def test_settings_audit_trail_reports_actor_fields_and_version(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "audit name", "currency": "USD"})

    resp = client.get("/api/v1/business-settings/audit", headers=headers)
    assert resp.status_code == 200, resp.text
    items = resp.json()["items"]
    assert items, "the settings write should appear in the audit trail"

    latest = items[0]
    assert latest["action"] == "UPDATE_BUSINESS_SETTINGS"
    assert latest["userName"], "the audit UI needs a human-readable actor"
    assert latest["version"] and latest["version"] >= 2
    assert any("اسم المنشأة" in field for field in latest["fields"]), ascii(latest["fields"])
    assert any("العملة" in field for field in latest["fields"]), ascii(latest["fields"])


def test_settings_audit_trail_includes_publish_and_honours_the_limit(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "before publish"})
    client.post("/api/v1/business-settings/publish-site", headers=headers)

    resp = client.get("/api/v1/business-settings/audit?limit=1", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["limit"] == 1
    assert len(body["items"]) == 1
    assert body["items"][0]["action"] == "PUBLISH_PUBLIC_SITE"
    assert body["items"][0]["fields"] == []
    assert body["items"][0]["version"] == 2


# --------------------------------------------------------------------------- publish staleness


def test_never_published_site_reports_stale_and_the_catalogue_is_404(client, db_session):
    """The deadlock: the catalogue 404s while the publish button is disabled."""
    headers = _owner(client, db_session)
    body = client.get("/api/v1/business-settings", headers=headers).json()

    assert body["publicSiteStale"] is True
    assert body["publicSitePublishedVersion"] is None

    catalogue = client.get("/api/v1/public/booking-catalog")
    assert catalogue.status_code == 404, catalogue.text

    published = client.post("/api/v1/business-settings/publish-site", headers=headers).json()
    assert published["publicSiteStale"] is False
    assert client.get("/api/v1/public/booking-catalog").status_code == 200


def test_publish_stamps_the_published_version(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "before publish"})
    published = client.post("/api/v1/business-settings/publish-site", headers=headers).json()

    assert published["publicSitePublishedVersion"] == published["version"]
    assert published["publicSiteStale"] is False


def test_editing_after_publish_marks_the_site_stale(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "v1"})
    client.post("/api/v1/business-settings/publish-site", headers=headers)

    _patch(client, headers, {
        "workingHours": {"monday": {"is_open": True, "open_time": "10:00", "close_time": "22:00"}}
    })
    after = client.get("/api/v1/business-settings", headers=headers).json()

    assert after["publicSiteStale"] is True
    assert after["publicSitePublishedVersion"] < after["version"]


def test_republishing_clears_the_stale_flag(client, db_session):
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "v1"})
    client.post("/api/v1/business-settings/publish-site", headers=headers)
    _patch(client, headers, {"salonName": "v2"})

    republished = client.post("/api/v1/business-settings/publish-site", headers=headers).json()
    assert republished["publicSiteStale"] is False


def test_stale_fields_list_the_changed_snapshot_fields(client, db_session):
    """The stale flag is not enough: the owner should see *which* fields drifted."""
    headers = _owner(client, db_session)
    _patch(client, headers, {"salonName": "v1"})
    client.post("/api/v1/business-settings/publish-site", headers=headers)

    _patch(client, headers, {"salonName": "v2", "currency": "USD"})
    after = client.get("/api/v1/business-settings", headers=headers).json()

    assert after["publicSiteStale"] is True
    assert "salonName" in after["staleFields"]
    assert "currency" in after["staleFields"]

    republished = client.post("/api/v1/business-settings/publish-site", headers=headers).json()
    assert republished["publicSiteStale"] is False
    assert republished["staleFields"] == []


def test_snapshot_captures_working_hours(client, db_session):
    headers = _owner(client, db_session)
    hours = {"monday": {"is_open": True, "open_time": "22:00", "close_time": "02:00"}}
    _patch(client, headers, {"workingHours": hours})
    client.post("/api/v1/business-settings/publish-site", headers=headers)

    row = db_session.query(BusinessSettings).first()
    assert row.public_site_snapshot["working_hours"] == hours
