"""The owner's financial rules must reach the engine, not just the JSON file."""

from decimal import Decimal

from app.models.business_settings import BusinessSettings
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.service import Service
from app.services.financial_policy import (
    is_rule_method_enabled,
    sanitize_financial_rules,
)
from tests.helpers import auth_headers, make_user, manager_approval_token


def _owner(client, db_session):
    make_user(db_session, username="policy_owner", role="owner")
    return auth_headers(client, "policy_owner")


def test_sanitize_clamps_percent_fields():
    rules = sanitize_financial_rules({"taxRate": 140, "cashierDiscountLimit": -5})
    assert rules["taxRate"] == 100
    assert rules["cashierDiscountLimit"] == 0
    assert "enableSuspiciousDiscountAlerts" in rules
    assert "maxInvoiceWithoutApproval" in rules


def test_payment_method_aliases_reach_the_rule_keys():
    policy = sanitize_financial_rules(
        {"enabledPaymentMethods": {"cash": True, "card": False, "wallet": True}}
    )
    assert is_rule_method_enabled(policy, "bank_card") is False
    assert is_rule_method_enabled(policy, "card") is False
    assert is_rule_method_enabled(policy, "vodafone_cash") is True
    assert is_rule_method_enabled(policy, "mada") is False
    mada_on = sanitize_financial_rules(
        {"enabledPaymentMethods": {"mada": True}}
    )
    assert is_rule_method_enabled(mada_on, "mada") is True
    assert is_rule_method_enabled(mada_on, "bank_card") is True


def test_rules_put_fans_out_to_business_settings(client, db_session, tmp_path, monkeypatch):
    """The VAT, discount cap and payment channels the till reads are the DB row."""
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    if db_session.query(BusinessSettings).first() is None:
        db_session.add(BusinessSettings(salon_name="SalonPro"))
        db_session.commit()
    headers = _owner(client, db_session)

    resp = client.put(
        "/api/v1/financial-rules",
        json={
            "taxRate": 14,
            "cashierDiscountLimit": 25,
            "enableSuspiciousDiscountAlerts": False,
            "maxInvoiceWithoutApproval": 9000,
            "enabledPaymentMethods": {
                "cash": True,
                "card": False,
                "wallet": True,
                "instapay": True,
            },
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    row = db_session.query(BusinessSettings).first()
    assert float(row.tax_rate) == 14
    assert row.cashier_discount_limit_type == "percent"
    assert float(row.cashier_discount_limit_value) == 25
    assert row.allow_cash is True
    assert row.allow_bank_card is False
    assert row.allow_vodafone_cash is True

    body = client.get("/api/v1/financial-rules", headers=headers).json()
    assert body["enableSuspiciousDiscountAlerts"] is False
    assert body["maxInvoiceWithoutApproval"] == 9000


def _seed_sale(db_session):
    customer = Customer(first_name="Sara", last_name="Test", phone="01000000009")
    service = Service(name="Cut", price=Decimal("100"), duration_minutes=30)
    barber = Employee(
        full_name="Barber One", phone_primary="01000000008", job_title="barber"
    )
    db_session.add_all([customer, service, barber])
    db_session.commit()
    db_session.refresh(customer)
    db_session.refresh(service)
    db_session.refresh(barber)
    return customer, service, barber


def _invoice_payload(customer, service, barber, **extra):
    return {
        "customer_id": customer.customer_id,
        "payment_method": "cash",
        "items": [
            {
                "item_type": "service",
                "service_id": service.id,
                "quantity": 2,
                "employee_id": barber.id,
                "unit_price": "100",
            }
        ],
        **extra,
    }


def test_discount_reason_is_enforced(client, db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    make_user(db_session)
    customer, service, barber = _seed_sale(db_session)
    headers = auth_headers(client)

    missing = client.post(
        "/api/v1/invoices/manual",
        json=_invoice_payload(customer, service, barber, discount_amount="20"),
        headers=headers,
    )
    assert missing.status_code == 422, missing.text

    present = client.post(
        "/api/v1/invoices/manual",
        json=_invoice_payload(
            customer, service, barber, discount_amount="20", discount_reason="عميل دائم"
        ),
        headers=headers,
    )
    assert present.status_code == 200, present.text


def test_high_value_invoice_requires_manager_credentials(
    client, db_session, tmp_path, monkeypatch
):
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    make_user(db_session, username="cashier_policy")
    make_user(db_session, username="manager_policy", password="Manager123", role="manager")
    customer, service, barber = _seed_sale(db_session)

    make_user(db_session, username="policy_owner", role="owner")
    owner_headers = auth_headers(client, "policy_owner")
    limited = client.put(
        "/api/v1/financial-rules",
        json={"maxInvoiceWithoutApproval": 100},
        headers=owner_headers,
    )
    assert limited.status_code == 200, limited.text

    headers = auth_headers(client, "cashier_policy")
    denied = client.post(
        "/api/v1/invoices/manual",
        json=_invoice_payload(customer, service, barber),
        headers=headers,
    )
    assert denied.status_code == 403, denied.text
    assert denied.json()["detail"]["code"] == "MANAGER_APPROVAL_REQUIRED"

    approval_token = manager_approval_token(client, headers)
    approved = client.post(
        "/api/v1/invoices/manual",
        json=_invoice_payload(
            customer,
            service,
            barber,
            approval_token=approval_token,
        ),
        headers=headers,
    )
    assert approved.status_code == 200, approved.text

    # The token is single-use: replaying it for a second sale is refused
    # even though the credentials behind it were correct.
    reused = client.post(
        "/api/v1/invoices/manual",
        json=_invoice_payload(
            customer,
            service,
            barber,
            approval_token=approval_token,
        ),
        headers=headers,
    )
    assert reused.status_code == 403, reused.text
    assert reused.json()["detail"]["code"] == "MANAGER_APPROVAL_REQUIRED"


def test_product_cost_tracking_rule(client, db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    if db_session.query(BusinessSettings).first() is None:
        db_session.add(BusinessSettings(salon_name="SalonPro"))
        db_session.commit()
    headers = _owner(client, db_session)

    client.put(
        "/api/v1/financial-rules",
        json={"enableProductCostTracking": True},
        headers=headers,
    )
    tracked = client.post(
        "/api/v1/products",
        json={"name": "Serum", "unit": "g", "cost_price": 0},
        headers=headers,
    )
    assert tracked.status_code == 422, tracked.text

    priced = client.post(
        "/api/v1/products",
        json={"name": "Cream", "unit": "g", "cost_price": 12},
        headers=headers,
    )
    assert priced.status_code == 201, priced.text

    client.put(
        "/api/v1/financial-rules",
        json={"enableProductCostTracking": False},
        headers=headers,
    )
    untracked = client.post(
        "/api/v1/products",
        json={"name": "Untracked", "unit": "g", "cost_price": 0},
        headers=headers,
    )
    assert untracked.status_code == 201, untracked.text


def test_rules_version_guard_rejects_stale_writer(client, db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    if db_session.query(BusinessSettings).first() is None:
        db_session.add(BusinessSettings(salon_name="SalonPro"))
        db_session.commit()
    headers = _owner(client, db_session)
    first = client.put(
        "/api/v1/financial-rules",
        json={"cashierDiscountLimit": 20, "expectedVersion": 1},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    assert first.json()["version"] == 2

    stale = client.put(
        "/api/v1/financial-rules",
        json={"cashierDiscountLimit": 30, "expectedVersion": 1},
        headers=headers,
    )
    assert stale.status_code == 409, stale.text
