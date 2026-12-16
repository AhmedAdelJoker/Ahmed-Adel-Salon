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
    version = client.get("/api/v1/financial-rules", headers=headers).json()["version"]

    resp = client.put(
        "/api/v1/financial-rules",
        json={
            "expectedVersion": version,
            "taxRate": 14,
            "defaultPaymentMethod": "wallet",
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
    assert row.default_payment_method == "wallet"

    shop = client.get("/api/v1/business-settings", headers=headers)
    assert shop.status_code == 200, shop.text
    assert shop.json()["defaultPaymentMethod"] == "wallet"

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
    _v = client.get("/api/v1/financial-rules", headers=owner_headers).json()["version"]
    limited = client.put(
        "/api/v1/financial-rules",
        json={"maxInvoiceWithoutApproval": 100, "expectedVersion": _v},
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
    version = client.get("/api/v1/financial-rules", headers=headers).json()["version"]

    first = client.put(
        "/api/v1/financial-rules",
        json={"enableProductCostTracking": True, "expectedVersion": version},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    version = first.json()["version"]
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

    second = client.put(
        "/api/v1/financial-rules",
        json={"enableProductCostTracking": False, "expectedVersion": version},
        headers=headers,
    )
    assert second.status_code == 200, second.text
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
    assert stale.json()["detail"]["code"] == "VERSION_CONFLICT"


def _rules_version(client, headers):
    return client.get("/api/v1/financial-rules", headers=headers).json()["version"]


def test_put_without_expected_version_is_rejected(client, db_session, tmp_path, monkeypatch):
    """A blind write (no optimistic lock) must fail loudly, not lost-update."""
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    headers = _owner(client, db_session)

    resp = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "EXPECTED_VERSION_REQUIRED"


def test_second_approver_cannot_be_self_disabled_with_tax_change(
    client, db_session, tmp_path, monkeypatch
):
    """Gate reads both flags: off-switch bundled with a tax change still
    needs a co-signer; switching it off alone (bootstrap) does not."""
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    headers = _owner(client, db_session)
    version = _rules_version(client, headers)

    enabled = client.put(
        "/api/v1/financial-rules",
        json={"requireSecondApproverForSensitiveRules": True, "expectedVersion": version},
        headers=headers,
    )
    assert enabled.status_code == 200, enabled.text
    version = enabled.json()["version"]

    bundled = client.put(
        "/api/v1/financial-rules",
        json={
            "requireSecondApproverForSensitiveRules": False,
            "taxRate": 14,
            "expectedVersion": version,
            "reason": "trying to skip the checker",
        },
        headers=headers,
    )
    assert bundled.status_code == 403, bundled.text
    assert bundled.json()["detail"]["code"] == "SECOND_APPROVER_REQUIRED"

    # Expanding the sensitive set: the cashier cap now also needs a
    # co-signer when the gate is on.
    capped = client.put(
        "/api/v1/financial-rules",
        json={
            "cashierDiscountLimit": 10,
            "expectedVersion": version,
            "reason": "tighten the till",
        },
        headers=headers,
    )
    assert capped.status_code == 403, capped.text
    assert capped.json()["detail"]["code"] == "SECOND_APPROVER_REQUIRED"

    # Switching the gate off ALONE touches no sensitive key: allowed solo.
    disabled = client.put(
        "/api/v1/financial-rules",
        json={"requireSecondApproverForSensitiveRules": False, "expectedVersion": version},
        headers=headers,
    )
    assert disabled.status_code == 200, disabled.text


def test_split_payment_leg_cannot_use_disabled_channel(
    client, db_session, tmp_path, monkeypatch
):
    """Disabling card must also refuse it inside a split tender."""
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    if db_session.query(BusinessSettings).first() is None:
        db_session.add(BusinessSettings(salon_name="SalonPro"))
        db_session.commit()
    owner_headers = _owner(client, db_session)
    version = _rules_version(client, owner_headers)
    saved = client.put(
        "/api/v1/financial-rules",
        json={
            "expectedVersion": version,
            "enabledPaymentMethods": {"cash": True, "card": False},
        },
        headers=owner_headers,
    )
    assert saved.status_code == 200, saved.text

    make_user(db_session)
    customer, service, barber = _seed_sale(db_session)
    headers = auth_headers(client)
    payload = _invoice_payload(customer, service, barber)
    payload["payment_method"] = "split"
    payload["split_payments"] = [
        {"payment_method": "cash", "amount": "60"},
        {"payment_method": "card", "amount": "40"},
    ]
    resp = client.post("/api/v1/invoices/manual", json=payload, headers=headers)
    assert resp.status_code == 400, resp.text


def test_shop_tax_rate_write_syncs_into_financial_policy(
    client, db_session, tmp_path, monkeypatch
):
    """The settings door and the rules page must never disagree on VAT."""
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    if db_session.query(BusinessSettings).first() is None:
        db_session.add(BusinessSettings(salon_name="SalonPro"))
        db_session.commit()
    headers = _owner(client, db_session)

    patched = client.patch(
        "/api/v1/business-settings/shop",
        json={"tax_rate": 14},
        headers=headers,
    )
    assert patched.status_code == 200, patched.text

    from app.models.financial_rule_version import FinancialRuleVersion

    policy = client.get("/api/v1/financial-rules", headers=headers).json()
    assert float(policy["taxRate"]) == 14.0
    versions = db_session.query(FinancialRuleVersion).all()
    assert any(float((v.new_values or {}).get("taxRate") or 0) == 14.0 for v in versions)

    # With the maker–checker gate on, the shop door refuses tax changes.
    version = policy["version"]
    enabled = client.put(
        "/api/v1/financial-rules",
        json={"requireSecondApproverForSensitiveRules": True, "expectedVersion": version},
        headers=headers,
    )
    assert enabled.status_code == 200, enabled.text

    refused = client.patch(
        "/api/v1/business-settings/shop",
        json={"tax_rate": 5},
        headers=headers,
    )
    assert refused.status_code == 403, refused.text
    assert refused.json()["detail"]["code"] == "SECOND_APPROVER_REQUIRED"


def test_history_restore_reapplies_recorded_policy(
    client, db_session, tmp_path, monkeypatch
):
    """Restoring a version replays its document through the PUT commit path."""
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    headers = _owner(client, db_session)
    version = _rules_version(client, headers)

    first = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14, "expectedVersion": version},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    version = first.json()["version"]

    second = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 5, "expectedVersion": version},
        headers=headers,
    )
    assert second.status_code == 200, second.text
    version = second.json()["version"]

    rows = client.get("/api/v1/financial-rules/history", headers=headers).json()
    target = next(r for r in rows if float(r["new_values"]["taxRate"]) == 14.0)

    stale = client.post(
        f"/api/v1/financial-rules/history/{target['id']}/restore",
        json={"expectedVersion": version - 1},
        headers=headers,
    )
    assert stale.status_code == 409, stale.text
    assert stale.json()["detail"]["code"] == "VERSION_CONFLICT"

    restored = client.post(
        f"/api/v1/financial-rules/history/{target['id']}/restore",
        json={"expectedVersion": version},
        headers=headers,
    )
    assert restored.status_code == 200, restored.text
    assert float(restored.json()["taxRate"]) == 14.0
    assert restored.json()["version"] == version + 1

    after = client.get("/api/v1/financial-rules", headers=headers).json()
    assert float(after["taxRate"]) == 14.0

    missing = client.post(
        "/api/v1/financial-rules/history/999999/restore",
        json={"expectedVersion": version + 1},
        headers=headers,
    )
    assert missing.status_code == 404, missing.text
    assert missing.json()["detail"]["code"] == "FINANCIAL_RULE_VERSION_NOT_FOUND"


def test_settings_write_does_not_invalidate_financial_rules_version(
    client, db_session, tmp_path, monkeypatch
):
    """The dedicated counter isolates rules saves from other sections."""
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    headers = _owner(client, db_session)
    version = _rules_version(client, headers)

    first = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14, "expectedVersion": version},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    version = first.json()["version"]

    # An unrelated settings section bumps the shared version...
    patched = client.patch(
        "/api/v1/business-settings/shop",
        json={"salon_name": "Renamed Salon"},
        headers=headers,
    )
    assert patched.status_code == 200, patched.text

    # ...which must not 409 the next rules save.
    second = client.put(
        "/api/v1/financial-rules",
        json={"cashierDiscountLimit": 20, "expectedVersion": version},
        headers=headers,
    )
    assert second.status_code == 200, second.text
    assert second.json()["version"] == version + 1


def test_cashier_discount_column_default_matches_policy(db_session):
    """Fresh rows default to the policy's 50%, not the old column 10%."""
    row = BusinessSettings(salon_name="Defaults Salon")
    db_session.add(row)
    db_session.flush()
    assert float(row.cashier_discount_limit_value) == 50


def test_payload_defaults_match_service_defaults():
    """Pydantic payload defaults and the service defaults must agree.

    The one intentional divergence is incomeTaxBrackets: the payload
    defaults to an empty list (partial PUTs never send it) while the
    service falls back to the statutory ladder.
    """
    from app.api.v1.endpoints.financial_rules import FinancialRulesPayload
    from app.services.financial_policy import sanitize_financial_rules

    payload_defaults = FinancialRulesPayload().model_dump(
        by_alias=True,
        exclude={"version", "expected_version", "reason", "approval_token"},
    )
    service_defaults = sanitize_financial_rules({})
    for key, value in payload_defaults.items():
        if key == "incomeTaxBrackets":
            continue
        assert service_defaults[key] == value, key


def test_payroll_effective_from_gates_earlier_periods(db_session):
    """Periods before payrollEffectiveFrom never deduct; later ones do."""
    from decimal import Decimal

    from app.services.financial_policy import save_financial_policy
    from app.services.payroll_service import _payroll_statutory_deductions

    save_financial_policy(
        db_session,
        {
            "payrollTaxEnabled": True,
            "payrollEffectiveFrom": "2026-06-15",
            "socialInsuranceEmployeeRate": 11,
        },
    )
    db_session.commit()

    before = _payroll_statutory_deductions(
        db_session, Decimal("20000"), period_year=2026, period_month=1
    )
    assert before == (Decimal("0.00"), Decimal("0.00"))

    after = _payroll_statutory_deductions(
        db_session, Decimal("20000"), period_year=2026, period_month=7
    )
    assert after[0] > 0

    # The stored effective date normalizes to the first of its month.
    from app.services.financial_policy import get_financial_policy

    assert get_financial_policy(db_session)["payrollEffectiveFrom"] == "2026-06-01"


def test_amount_mode_discount_cap_is_preserved_on_rules_save(
    client, db_session, tmp_path, monkeypatch
):
    """Amount-mode rows keep their EGP cap on a rules save.

    The rules document is a PERCENT cap; rewriting an amount-mode row to
    percent would turn a 100 EGP cap into 100% (unlimited). Only
    percent-mode rows follow the rules document (see _sync_policy_to_engine).
    """
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    headers = _owner(client, db_session)
    version = _rules_version(client, headers)

    row = db_session.query(BusinessSettings).first()
    if row is None:
        row = BusinessSettings(salon_name="SalonPro")
        db_session.add(row)
    row.cashier_discount_limit_type = "amount"
    row.cashier_discount_limit_value = Decimal("100")
    db_session.commit()

    saved = client.put(
        "/api/v1/financial-rules",
        json={"cashierDiscountLimit": 25, "expectedVersion": version},
        headers=headers,
    )
    assert saved.status_code == 200, saved.text

    db_session.refresh(row)
    # Legacy EGP amount cap is preserved untouched by the percent rules save.
    assert row.cashier_discount_limit_type == "amount"
    assert float(row.cashier_discount_limit_value) == 100

    # A percent-mode row does follow the rules document.
    row.cashier_discount_limit_type = "percent"
    db_session.commit()
    version = _rules_version(client, headers)
    saved_again = client.put(
        "/api/v1/financial-rules",
        json={"cashierDiscountLimit": 25, "expectedVersion": version},
        headers=headers,
    )
    assert saved_again.status_code == 200, saved_again.text
    db_session.refresh(row)
    assert row.cashier_discount_limit_type == "percent"
    assert float(row.cashier_discount_limit_value) == 25


def test_history_search_filters_by_reason_and_actor(
    client, db_session, tmp_path, monkeypatch
):
    """Server-side q filters across reason/version/actor beyond one page."""
    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    headers = _owner(client, db_session)
    version = _rules_version(client, headers)

    first = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14, "reason": "VAT increase", "expectedVersion": version},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    version = first.json()["version"]

    second = client.put(
        "/api/v1/financial-rules",
        json={
            "cashierDiscountLimit": 10,
            "reason": "tighten the till",
            "expectedVersion": version,
        },
        headers=headers,
    )
    assert second.status_code == 200, second.text

    by_reason = client.get(
        "/api/v1/financial-rules/history?q=VAT", headers=headers
    ).json()
    assert len(by_reason) == 1
    assert by_reason[0]["reason"] == "VAT increase"

    by_actor = client.get(
        "/api/v1/financial-rules/history?q=policy_owner", headers=headers
    ).json()
    assert len(by_actor) >= 2

    paged = client.get(
        "/api/v1/financial-rules/history?limit=1&offset=1", headers=headers
    ).json()
    assert len(paged) == 1
    assert paged[0]["reason"] == "VAT increase"


def test_history_filters_by_actor_and_date_range(
    client, db_session, tmp_path, monkeypatch
):
    """actor + from_date/to_date narrow the history server-side."""
    from datetime import date, timedelta

    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    headers = _owner(client, db_session)
    version = _rules_version(client, headers)
    first = client.put(
        "/api/v1/financial-rules",
        json={"taxRate": 14, "expectedVersion": version},
        headers=headers,
    )
    assert first.status_code == 200, first.text
    second = client.put(
        "/api/v1/financial-rules",
        json={"cashierDiscountLimit": 20, "expectedVersion": first.json()["version"]},
        headers=headers,
    )
    assert second.status_code == 200, second.text

    today = date.today()
    by_actor = client.get(
        "/api/v1/financial-rules/history?actor=policy_owner", headers=headers
    ).json()
    assert len(by_actor) >= 2
    no_actor = client.get(
        "/api/v1/financial-rules/history?actor=nobody_matches", headers=headers
    ).json()
    assert no_actor == []
    range_in = client.get(
        f"/api/v1/financial-rules/history?from_date={(today - timedelta(days=1)).isoformat()}"
        f"&to_date={(today + timedelta(days=1)).isoformat()}",
        headers=headers,
    ).json()
    assert len(range_in) >= 2
    range_out = client.get(
        f"/api/v1/financial-rules/history?to_date={(today - timedelta(days=2)).isoformat()}",
        headers=headers,
    ).json()
    assert range_out == []


def test_payroll_deductions_use_policy_as_of_period(
    client, db_session, tmp_path, monkeypatch
):
    """Dating mode resolves each period against the version in force then."""
    from datetime import datetime
    from decimal import Decimal

    from app.models.financial_rule_version import FinancialRuleVersion
    from app.services.payroll_service import _payroll_statutory_deductions

    monkeypatch.setattr(
        "app.services.runtime_settings_service._RUNTIME_SETTINGS_PATH",
        tmp_path / "runtime_settings.json",
    )
    headers = _owner(client, db_session)
    version = _rules_version(client, headers)

    first = client.put(
        "/api/v1/financial-rules",
        json={
            "payrollTaxEnabled": True,
            "payrollEffectiveFrom": "2026-01-01",
            "socialInsuranceEmployeeRate": 10,
            "expectedVersion": version,
        },
        headers=headers,
    )
    assert first.status_code == 200, first.text
    version = first.json()["version"]

    second = client.put(
        "/api/v1/financial-rules",
        json={
            "socialInsuranceEmployeeRate": 20,
            "expectedVersion": version,
        },
        headers=headers,
    )
    assert second.status_code == 200, second.text

    rows = (
        db_session.query(FinancialRuleVersion)
        .order_by(FinancialRuleVersion.id.asc())
        .all()
    )
    assert len(rows) >= 2
    rows[-2].created_at = datetime(2026, 2, 1)
    rows[-1].created_at = datetime(2026, 6, 1)
    db_session.commit()

    # March 2026 sits under the 10% document (cap base 16,700 -> 1,670).
    march = _payroll_statutory_deductions(
        db_session, Decimal("20000"), period_year=2026, period_month=3
    )
    assert march[0] == Decimal("1670.00")

    # July 2026 sits under the 20% document.
    july = _payroll_statutory_deductions(
        db_session, Decimal("20000"), period_year=2026, period_month=7
    )
    assert july[0] == Decimal("3340.00")

def test_payment_policy_is_coherent_however_it_arrives(client, db_session):
    """A default on a disabled channel or an all-off tender set is repaired."""
    if db_session.query(BusinessSettings).first() is None:
        db_session.add(BusinessSettings(salon_name="SalonPro"))
        db_session.commit()
    headers = _owner(client, db_session)
    version = client.get("/api/v1/financial-rules", headers=headers).json()["version"]

    resp = client.put(
        "/api/v1/financial-rules",
        json={
            "expectedVersion": version,
            "defaultPaymentMethod": "card",
            "enabledPaymentMethods": {"cash": True, "card": False},
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = client.get("/api/v1/financial-rules", headers=headers).json()
    assert body["defaultPaymentMethod"] == "cash"

    resp = client.put(
        "/api/v1/financial-rules",
        json={
            "expectedVersion": body["version"],
            "enabledPaymentMethods": {
                "cash": False,
                "card": False,
                "wallet": False,
                "instapay": False,
                "mada": False,
            },
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = client.get("/api/v1/financial-rules", headers=headers).json()
    assert body["enabledPaymentMethods"]["cash"] is True
