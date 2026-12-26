"""Payroll tax plugin registry: generic parity, Egypt defaults, Saudi GOSI.

The generic engine must reproduce the pre-plugin numbers exactly (the
existing statutory test pins them through the full calculation path); the
country plugins supply their own defaults only for keys the owner has not
explicitly set — an explicit 0 is honoured, never overridden.
"""

from decimal import Decimal

import pytest

from app.services.financial_policy import sanitize_financial_rules
from app.services.payroll_plugins import (
    EgyptTaxPlugin,
    PLUGINS,
    get_tax_plugin,
    list_tax_plugins,
    register_tax_plugin,
)


def test_generic_plugin_reproduces_the_original_numbers():
    plugin = get_tax_plugin("generic")
    result = plugin.compute(
        Decimal("20000"),
        {
            "socialInsuranceEmployeeRate": 10,
            "socialInsuranceMonthlyCap": 0,
            "socialInsuranceMonthlyMin": 0,
            "incomeTaxAnnualExemption": 0,
            "incomeTaxBrackets": [{"upTo": 120000, "rate": 0}, {"upTo": None, "rate": 10}],
        },
    )
    assert result.social_insurance == Decimal("2000.00")
    assert result.income_tax == Decimal("800.00")


def test_generic_plugin_with_empty_policy_invents_nothing():
    result = get_tax_plugin("generic").compute(Decimal("20000"), {})
    assert result.social_insurance == Decimal("0.00")
    assert result.income_tax == Decimal("0.00")


def test_egypt_plugin_defaults_are_law_7_2024_values():
    result = get_tax_plugin("egypt").compute(Decimal("20000"), {})
    # Social: 11% of the 16,700 cap = 1,837. Annual taxable after social and
    # the 20,000 exemption feeds the 0/10/15/20% brackets → 2,445.10/mo.
    assert result.social_insurance == Decimal("1837.00")
    assert result.income_tax == Decimal("2445.10")


def test_explicit_zero_is_honoured_over_plugin_defaults():
    result = get_tax_plugin("egypt").compute(Decimal("20000"), {"socialInsuranceEmployeeRate": 0})
    assert result.social_insurance == Decimal("0.00")


def test_saudi_gosi_plugin_has_no_resident_income_tax():
    result = get_tax_plugin("saudi_gosi").compute(Decimal("50000"), {})
    # 9% of the 45,000 cap; the tax leg is structurally zero.
    assert result.social_insurance == Decimal("4050.00")
    assert result.income_tax == Decimal("0.00")


def test_unknown_plugin_falls_back_to_generic():
    assert get_tax_plugin("atlantis").name == "generic"
    assert get_tax_plugin(None).name == "generic"


def test_registry_rejects_duplicates_and_lists_builtins():
    with pytest.raises(ValueError):
        register_tax_plugin(EgyptTaxPlugin())
    names = {entry["name"] for entry in list_tax_plugins()}
    assert {"generic", "egypt", "saudi_gosi"} <= names
    assert PLUGINS["egypt"].country == "EG"


def test_sanitize_injects_selected_plugin_defaults_for_unset_keys():
    rules = sanitize_financial_rules({"payrollTaxPlugin": "saudi_gosi"})
    assert rules["payrollTaxPlugin"] == "saudi_gosi"
    # The Egyptian defaults merged first must not shadow the GOSI rate.
    assert rules["socialInsuranceEmployeeRate"] == 9
    assert rules["socialInsuranceMonthlyCap"] == 45000


def test_sanitize_honours_explicit_keys_over_plugin_defaults():
    rules = sanitize_financial_rules(
        {"payrollTaxPlugin": "saudi_gosi", "socialInsuranceEmployeeRate": 7}
    )
    assert rules["socialInsuranceEmployeeRate"] == 7


def test_sanitize_unknown_plugin_reads_back_as_generic():
    assert sanitize_financial_rules({"payrollTaxPlugin": "bogus"})["payrollTaxPlugin"] == "generic"


def test_tax_plugins_endpoint_lists_registry_and_active_selection(client, db_session):
    from tests.helpers import auth_headers, make_user

    make_user(db_session, username="plugin-owner", role="owner")
    headers = auth_headers(client, username="plugin-owner")
    response = client.get("/api/v1/payroll/tax-plugins", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["active"] == "egypt"
    assert {p["name"] for p in body["plugins"]} >= {"generic", "egypt", "saudi_gosi"}
