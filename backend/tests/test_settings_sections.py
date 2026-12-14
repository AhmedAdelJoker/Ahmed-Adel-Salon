"""setsec20261: normalized loyalty/print tables stay in sync with the JSON
mirror on every accepted settings write, and readers prefer the tables."""

from app.models.business_settings import BusinessSettings
from app.models.settings_section import LoyaltyConfig, PrintConfig
from app.services.loyalty_service import get_loyalty_settings
from tests.helpers import auth_headers, make_user


def _owner(client, db_session, username="owner_sec", password="Owner123"):
    make_user(db_session, username=username, password=password, role="owner")
    return auth_headers(client, username, password)


LOYALTY_PAYLOAD = {
    "enabled": True,
    "pointsPerEgp": 0.5,
    "redemptionRate": 0.75,
    "pointsExpiryMonths": 12,
    "tiers": [
        {"name": "برونزي", "minVisits": 0, "discountPercent": 0, "color": "bg-accent"},
        {"name": "ذهبي", "minVisits": 10, "discountPercent": 10, "color": "bg-amber-400"},
    ],
}


def test_loyalty_patch_syncs_normalized_table(client, db_session):
    headers = _owner(client, db_session)

    resp = client.patch(
        "/api/v1/business-settings/loyalty",
        json={"loyaltySettings": LOYALTY_PAYLOAD},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    row = db_session.query(LoyaltyConfig).filter(LoyaltyConfig.id == 1).first()
    assert row is not None
    assert row.enabled is True
    assert float(row.points_per_egp) == 0.5
    assert float(row.redemption_rate) == 0.75
    assert row.points_expiry_months == 12
    assert len(row.tiers) == 2
    assert row.tiers[1]["name"] == "ذهبي"

    # JSON mirror still written for older readers.
    settings_row = db_session.query(BusinessSettings).filter(BusinessSettings.id == 1).first()
    assert settings_row.loyalty_settings["enabled"] is True

    # Service reader resolves through the table.
    resolved = get_loyalty_settings(db_session)
    assert resolved["enabled"] is True
    assert resolved["points_per_egp"] == 0.5
    assert resolved["tiers"][1]["min_visits"] == 10


def test_print_patch_syncs_table_and_reads_back(client, db_session):
    headers = _owner(client, db_session)

    resp = client.patch(
        "/api/v1/business-settings/shop",
        json={
            "salonName": "صالون الطباعة",
            "printSettings": {
                "paperWidth": 58,
                "showLogo": False,
                "showTax": True,
                "autoPrint": True,
            },
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    row = db_session.query(PrintConfig).filter(PrintConfig.id == 1).first()
    assert row is not None
    assert row.paper_width == 58
    assert row.show_logo is False
    assert row.show_tax is True
    assert row.auto_print is True

    read_resp = client.get("/api/v1/business-settings", headers=headers)
    assert read_resp.status_code == 200, read_resp.text
    print_settings = read_resp.json()["printSettings"]
    width = print_settings.get("paperWidth", print_settings.get("paper_width"))
    assert width == 58


def test_loyalty_reader_falls_back_to_json_without_table_row(client, db_session):
    # Pre-migration install: only the JSON column exists.
    db_session.query(LoyaltyConfig).delete()
    db_session.commit()

    settings_row = db_session.query(BusinessSettings).filter(BusinessSettings.id == 1).first()
    if settings_row is None:
        settings_row = BusinessSettings(id=1, salon_name="صالون احتياطي")
        db_session.add(settings_row)
    settings_row.loyalty_settings = {
        "enabled": True,
        "points_per_egp": 1.5,
        "redemption_rate": 0.5,
        "points_expiry_months": 6,
        "tiers": [{"name": "أساسي", "min_visits": 0, "discount_percent": 5, "color": "bg-accent"}],
    }
    db_session.commit()

    resolved = get_loyalty_settings(db_session)
    assert resolved is not None
    assert resolved["enabled"] is True
    assert resolved["points_per_egp"] == 1.5
    assert resolved["points_expiry_months"] == 6
