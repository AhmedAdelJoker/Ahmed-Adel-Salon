"""Payroll statutory-deduction plugins (multi-country tax engines).

The statutory engine used to be one hard-coded formula in
`payroll_service`: social insurance on the gross, then progressive annual
income tax. That formula is now a plugin behind a small registry so a
second jurisdiction is a new class + one registration line, not a rewrite
of the calculation path:

    plugin.compute(monthly_gross, policy) -> (social_insurance, income_tax)

`policy` is the owner's financial-rules dict. A plugin reads its own keys
from it and falls back to its class defaults only when a key is *missing*
(an explicit 0 in the policy is the owner's decision and is honoured —
unlike the old `or 0` reads, defaults never override an explicit zero).

Built-ins
---------
generic      The original engine, unchanged: every parameter comes from the
             policy, missing keys mean zero. This is the fallback for any
             unknown plugin name, so selecting a plugin that does not exist
             can never invent a deduction.
egypt        Law 7/2024 defaults: 11% employee social insurance (monthly
             wage cap 16,700, floor base 2,700), EGP 20,000 annual personal
             exemption, progressive brackets 0/10/15/20/22.5/25/27.5%. The
             owner can retune every number from the financial-rules page.
saudi_gosi   GOSI-style: 9% employee social insurance (monthly cap 45,000),
             no employment income tax for residents — the tax leg is
             structurally zero, not merely defaulted to zero.

The on/off switch (`payrollTaxEnabled`) and the effective-date gate stay in
`payroll_service`, outside the plugins: no plugin runs unless the owner
enabled the engine for the period being calculated.
"""

from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol


@dataclass(frozen=True)
class StatutoryDeductions:
    social_insurance: Decimal
    income_tax: Decimal


class PayrollTaxPlugin(Protocol):
    name: str
    country: str
    description: str

    def compute(self, monthly_gross: Decimal, policy: dict) -> StatutoryDeductions:
        ...


def _policy_decimal(policy: dict, key: str, default) -> Decimal:
    """Policy value as Decimal; class default only when the key is absent."""
    value = policy.get(key)
    if value is None:
        value = default
    try:
        return Decimal(str(value or 0))
    except Exception:
        return Decimal(str(default or 0))


class ProgressiveTaxPlugin:
    """Social insurance + progressive annual income tax, policy-driven."""

    name = "generic"
    country = "XX"
    description = "Policy-driven progressive engine (no built-in rates)."
    apply_income_tax = True

    social_rate_default = 0
    social_cap_default = 0
    social_min_default = 0
    exemption_default = 0
    brackets_default: list = []

    def compute(self, monthly_gross: Decimal, policy: dict) -> StatutoryDeductions:
        gross = Decimal(str(monthly_gross or 0))
        if gross <= 0:
            return StatutoryDeductions(Decimal("0.00"), Decimal("0.00"))

        rate = _policy_decimal(policy, "socialInsuranceEmployeeRate", self.social_rate_default)
        cap = _policy_decimal(policy, "socialInsuranceMonthlyCap", self.social_cap_default)
        floor_base = _policy_decimal(policy, "socialInsuranceMonthlyMin", self.social_min_default)
        social_base = min(gross, cap) if cap > 0 else gross
        if floor_base > 0:
            social_base = max(social_base, floor_base)
        social = (social_base * rate / Decimal("100")).quantize(Decimal("0.01"))

        if not self.apply_income_tax:
            return StatutoryDeductions(social, Decimal("0.00"))

        exemption = _policy_decimal(policy, "incomeTaxAnnualExemption", self.exemption_default)
        annual_taxable = max(Decimal("0"), (gross - social) * 12 - exemption)
        brackets = policy.get("incomeTaxBrackets")
        if brackets is None:
            brackets = self.brackets_default

        annual_tax = Decimal("0")
        previous_ceiling = Decimal("0")
        for bracket in brackets or []:
            if annual_taxable <= previous_ceiling:
                break
            bracket_rate = Decimal(str(bracket.get("rate") or 0)) / Decimal("100")
            up_to = bracket.get("upTo")
            ceiling = Decimal(str(up_to)) if up_to is not None else None
            top = annual_taxable if ceiling is None else min(annual_taxable, ceiling)
            if top > previous_ceiling:
                annual_tax += (top - previous_ceiling) * bracket_rate
            if ceiling is None:
                break
            previous_ceiling = ceiling
        income_tax = (annual_tax / Decimal("12")).quantize(Decimal("0.01"))
        return StatutoryDeductions(social, income_tax)


class EgyptTaxPlugin(ProgressiveTaxPlugin):
    name = "egypt"
    country = "EG"
    description = "Egypt: 11% social insurance (cap 16,700), Law 7/2024 progressive brackets."

    social_rate_default = 11
    social_cap_default = 16700
    social_min_default = 2700
    exemption_default = 20000
    brackets_default = [
        {"upTo": 40000, "rate": 0},
        {"upTo": 55000, "rate": 10},
        {"upTo": 70000, "rate": 15},
        {"upTo": 200000, "rate": 20},
        {"upTo": 400000, "rate": 22.5},
        {"upTo": 1200000, "rate": 25},
        {"upTo": None, "rate": 27.5},
    ]


class SaudiGosiPlugin(ProgressiveTaxPlugin):
    name = "saudi_gosi"
    country = "SA"
    description = "Saudi GOSI: 9% employee contribution (cap 45,000); no resident employment income tax."
    apply_income_tax = False

    social_rate_default = 9
    social_cap_default = 45000
    social_min_default = 0


# ---------------------------------------------------------------------------
# Registry.
# ---------------------------------------------------------------------------

PLUGINS: dict[str, PayrollTaxPlugin] = {}


def register_tax_plugin(plugin: PayrollTaxPlugin) -> PayrollTaxPlugin:
    """Registers a plugin by name. Duplicate names are a programming error."""
    if plugin.name in PLUGINS:
        raise ValueError(f"Payroll tax plugin already registered: {plugin.name}")
    PLUGINS[plugin.name] = plugin
    return plugin


def get_tax_plugin(name: str | None) -> PayrollTaxPlugin:
    """The named plugin, falling back to `generic` for anything unknown."""
    key = str(name or "").strip().lower()
    return PLUGINS.get(key) or PLUGINS["generic"]


def list_tax_plugins() -> list[dict]:
    return [
        {"name": plugin.name, "country": plugin.country, "description": plugin.description}
        for plugin in sorted(PLUGINS.values(), key=lambda item: item.name)
    ]


register_tax_plugin(ProgressiveTaxPlugin())
register_tax_plugin(EgyptTaxPlugin())
register_tax_plugin(SaudiGosiPlugin())
