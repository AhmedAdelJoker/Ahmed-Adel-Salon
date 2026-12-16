"""Single source of truth for the salon's financial rules.

The owner edits these rules on /owner/financial-rules. The canonical copy is a
JSON column on the singleton business_settings row so a save is transactional
with the fields the engine reads. The old runtime JSON file is still read as a
fallback for installations that have not saved since the migration.
"""

from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.models.business_settings import BusinessSettings
from app.services.runtime_settings_service import get_runtime_settings

NAMESPACE = "financial_rules"

DEFAULT_FINANCIAL_RULES: dict[str, Any] = {
    "taxRate": 0,
    "cashierDiscountLimit": 50,
    "requireDiscountReason": True,
    "requireManagerApprovalAboveLimit": True,
    "requireOpenShiftForInvoices": True,
    "lockInvoicesAfterShiftClose": True,
    "allowNegativeInventory": False,
    "enableProductCostTracking": True,
    "enableExpenseApproval": True,
    "enableSuspiciousDiscountAlerts": True,
    "maxInvoiceWithoutApproval": 5000,
    "maxCashDiscrepancyWithoutNote": 0,
    "enableAutoShiftClose": True,
    "autoLockShiftHours": 24,
    "shiftAutoCloseGracePeriod": 30,
    "shiftCloseWarningMinutes": 15,
    "defaultPaymentMethod": "cash",
    "enabledPaymentMethods": {
        "cash": True,
        "card": True,
        "wallet": True,
        "instapay": True,
        "mada": False,
    },
    # Payroll statutory deductions — Egyptian defaults per Law 91/2005 as
    # amended by Law 7/2024 (PwC Worldwide Tax Summaries, Egypt individual,
    # reviewed Aug 2026) and NOSI caps for 2026 (employee 11%, insurable
    # wage min 2,700 / max 16,700 EGP monthly). The SWITCH stays off until
    # the owner enables it after accountant review: with it off, payslips
    # deduct exactly what they deducted before. The accountant can retune
    # every number here from the financial-rules page.
    "payrollTaxEnabled": False,
    # First payroll month the statutory inputs apply to (YYYY-MM-DD,
    # normalized to the 1st). None = apply immediately. Periods before
    # this month never deduct, so enabling/retuning the engine cannot
    # retro-change already-closed payslips.
    "payrollEffectiveFrom": None,
    # Statutory engine selection (see payroll_plugins). Egypt-only market:
    # the Egyptian engine is the default; generic/saudi_gosi stay available
    # for explicit owner selection.
    "payrollTaxPlugin": "egypt",
    # Functional (base) currency: every stored amount is EGP. Display
    # conversion on the payroll screens uses these EGP-per-unit rates,
    # owner-editable; presentation only, never accounting.
    "baseCurrency": "EGP",
    "exchangeRates": {"USD": 50.5, "EUR": 54.8, "SAR": 13.45, "KWD": 164.2, "AED": 13.75},
    "socialInsuranceEmployeeRate": 11,
    "socialInsuranceMonthlyCap": 16700,
    "socialInsuranceMonthlyMin": 2700,
    "incomeTaxAnnualExemption": 20000,
    "incomeTaxBrackets": [
        {"upTo": 40000, "rate": 0},
        {"upTo": 55000, "rate": 10},
        {"upTo": 70000, "rate": 15},
        {"upTo": 200000, "rate": 20},
        {"upTo": 400000, "rate": 22.5},
        {"upTo": 1200000, "rate": 25},
        {"upTo": None, "rate": 27.5},
    ],
    # Maker–checker for sensitive rule changes (VAT rate, payment rails).
    "requireSecondApproverForSensitiveRules": False,
    # Optional service charge added to invoices (0 = disabled). Applied to
    # the post-discount taxable amount; itself VAT-taxed only when the
    # taxable flag is on. Mirrored to business_settings for the POS.
    "serviceChargeRate": 0,
    "serviceChargeTaxable": False,
}

# Mada is its own owner-controlled channel. It settles through the bank-card
# rail but has an independent rule key and switch in the UI.
ALLOWED_PAYMENT_METHODS = {"cash", "card", "wallet", "instapay", "mada"}

# Rules use till-facing names; the engine uses Egyptian settlement names.
RULE_METHOD_ALIASES = {
    "cash": "cash",
    "card": "card",
    "bank_card": "card",
    "wallet": "wallet",
    "vodafone_cash": "wallet",
    "instapay": "instapay",
    "transfer": "instapay",
    "mada": "mada",
}


def _to_bool(value: Any, default: bool) -> bool:
    """Coerce a stored rule value to a real boolean.

    Legacy/imported payloads sometimes carry booleans as strings; plain
    `bool("false")` is True, which silently switched protections ON. Only an
    explicit truthy/falsy spelling counts, everything else falls back.
    """
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in ("true", "1", "yes", "on"):
            return True
        if normalized in ("false", "0", "no", "off", ""):
            return False
    return default


_BOOLEAN_RULE_KEYS = (
    "requireDiscountReason",
    "requireManagerApprovalAboveLimit",
    "requireOpenShiftForInvoices",
    "lockInvoicesAfterShiftClose",
    "allowNegativeInventory",
    "enableProductCostTracking",
    "enableExpenseApproval",
    "enableSuspiciousDiscountAlerts",
    "enableAutoShiftClose",
    "payrollTaxEnabled",
    "requireSecondApproverForSensitiveRules",
    "serviceChargeTaxable",
)


def _sanitize_brackets(raw: Any) -> list[dict[str, Any]]:
    """Normalise owner-entered annual income-tax brackets.

    Keeps only well-formed rows (rate 0..100, positive threshold when
    present), sorts ascending with the open-ended bracket last, and caps
    the list so a pasted blob cannot bloat the settings document.
    """
    if not isinstance(raw, list):
        return []
    cleaned: list[dict[str, Any]] = []
    for entry in raw[:20]:
        if not isinstance(entry, dict):
            continue
        try:
            rate = float(entry.get("rate", 0) or 0)
        except (TypeError, ValueError):
            continue
        if not (0 <= rate <= 100):
            continue
        up_to_raw = entry.get("upTo")
        if up_to_raw is None or up_to_raw == "":
            up_to = None
        else:
            try:
                up_to = float(up_to_raw)
            except (TypeError, ValueError):
                continue
            if up_to <= 0:
                continue
        cleaned.append({"upTo": up_to, "rate": rate})
    cleaned.sort(
        key=lambda b: (b["upTo"] is None, b["upTo"] if b["upTo"] is not None else 0)
    )
    return cleaned


def _normalize_payroll_effective_from(value: Any) -> str | None:
    """First-of-month ISO date for payroll inputs, or None when unset/invalid."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    for fmt in ("%Y-%m-%d", "%Y-%m"):
        try:
            parsed = datetime.strptime(text, fmt)
        except ValueError:
            continue
        return parsed.replace(day=1).strftime("%Y-%m-%d")
    return None


def sanitize_financial_rules(data: dict | None) -> dict[str, Any]:
    """Validate and clamp a rules dict before it is stored or returned."""
    merged = {**DEFAULT_FINANCIAL_RULES, **(data or {})}

    # Statutory plugin defaults: when a non-generic tax plugin is selected,
    # statutory keys the owner did not explicitly send take THAT plugin's
    # defaults — otherwise the Egyptian numbers merged above would shadow
    # e.g. the Saudi GOSI rate forever. Explicit keys (including 0) always win.
    try:
        from app.services.payroll_plugins import PLUGINS, get_tax_plugin

        plugin_name = str(merged.get("payrollTaxPlugin") or "generic").strip().lower()
        merged["payrollTaxPlugin"] = plugin_name if plugin_name in PLUGINS else "generic"
        if merged["payrollTaxPlugin"] != "generic":
            plugin = get_tax_plugin(merged["payrollTaxPlugin"])
            explicit = data or {}
            for policy_key, attr in (
                ("socialInsuranceEmployeeRate", "social_rate_default"),
                ("socialInsuranceMonthlyCap", "social_cap_default"),
                ("socialInsuranceMonthlyMin", "social_min_default"),
                ("incomeTaxAnnualExemption", "exemption_default"),
            ):
                if policy_key not in explicit:
                    merged[policy_key] = getattr(plugin, attr)
            if "incomeTaxBrackets" not in explicit:
                merged["incomeTaxBrackets"] = [dict(bracket) for bracket in plugin.brackets_default]
    except Exception:
        merged["payrollTaxPlugin"] = "generic"

    for key in _BOOLEAN_RULE_KEYS:
        merged[key] = _to_bool(merged.get(key), bool(DEFAULT_FINANCIAL_RULES[key]))

    enabled = merged.get("enabledPaymentMethods", {})
    if not isinstance(enabled, dict):
        enabled = {}
    merged["enabledPaymentMethods"] = {
        **DEFAULT_FINANCIAL_RULES["enabledPaymentMethods"],
        **{
            key: _to_bool(value, bool(DEFAULT_FINANCIAL_RULES["enabledPaymentMethods"][key]))
            for key, value in enabled.items()
            if key in ALLOWED_PAYMENT_METHODS
        },
    }

    def bound(key: str, default: float, upper: float | None = None) -> None:
        try:
            value = float(merged.get(key, default) or 0)
        except (TypeError, ValueError):
            value = float(default)
        value = max(0.0, value)
        merged[key] = min(upper, value) if upper is not None else value

    bound("taxRate", 0, 100)
    bound("cashierDiscountLimit", 50, 100)
    bound("maxInvoiceWithoutApproval", 5000)
    bound("maxCashDiscrepancyWithoutNote", 0)
    bound("autoLockShiftHours", 24)
    bound("shiftAutoCloseGracePeriod", 30)
    bound("shiftCloseWarningMinutes", 15)
    bound("serviceChargeRate", 0, 100)
    bound("socialInsuranceEmployeeRate", 0, 100)
    bound("socialInsuranceMonthlyCap", 0)
    bound("socialInsuranceMonthlyMin", 0)
    bound("incomeTaxAnnualExemption", 0)
    cleaned_brackets = _sanitize_brackets(merged.get("incomeTaxBrackets"))
    # An empty/missing bracket list means "not configured yet", not "tax
    # free forever": fall back to the statutory defaults. Owners disable
    # the engine with payrollTaxEnabled instead of clearing brackets.
    merged["incomeTaxBrackets"] = cleaned_brackets or [
        dict(bracket) for bracket in DEFAULT_FINANCIAL_RULES["incomeTaxBrackets"]
    ]

    merged["payrollEffectiveFrom"] = _normalize_payroll_effective_from(
        merged.get("payrollEffectiveFrom")
    )


    # Base currency + display exchange rates (EGP per unit). Rates must be
    # positive numbers; anything else is dropped, never guessed at 1:1.
    base_currency = str(merged.get("baseCurrency") or "EGP").strip().upper()
    merged["baseCurrency"] = base_currency if len(base_currency) == 3 and base_currency.isalpha() else "EGP"
    cleaned_rates: dict[str, float] = {}
    raw_rates = merged.get("exchangeRates")
    if isinstance(raw_rates, dict):
        for code, value in raw_rates.items():
            code = str(code).strip().upper()
            try:
                rate = float(value)
            except (TypeError, ValueError):
                continue
            if len(code) == 3 and code.isalpha() and code != merged["baseCurrency"] and 0 < rate <= 100000:
                cleaned_rates[code] = rate
    merged["exchangeRates"] = {
        code: cleaned_rates.get(code, float(default_rate))
        for code, default_rate in DEFAULT_FINANCIAL_RULES["exchangeRates"].items()
    } | {code: rate for code, rate in cleaned_rates.items() if code not in DEFAULT_FINANCIAL_RULES["exchangeRates"]}

    default_method = str(
        merged.get("defaultPaymentMethod", "cash") or "cash"
    ).strip().lower()
    merged["defaultPaymentMethod"] = (
        default_method if default_method in ALLOWED_PAYMENT_METHODS else "cash"
    )
    # Coherence is part of the policy, not of the screen that edited it:
    # an all-off tender set or a default on a disabled channel must not be
    # persisted by any path (save, restore, API).
    enabled_methods = merged["enabledPaymentMethods"]
    if not any(enabled_methods.values()):
        enabled_methods["cash"] = True
    if not enabled_methods.get(merged["defaultPaymentMethod"]):
        merged["defaultPaymentMethod"] = next(
            (
                method
                for method in DEFAULT_FINANCIAL_RULES["enabledPaymentMethods"]
                if enabled_methods.get(method)
            ),
            "cash",
        )
    return merged


def get_financial_policy(db: Session | None = None) -> dict[str, Any]:
    """Current rules from the DB only when a session is available.

    The runtime JSON file is no longer a live source: anything the engine
    reads comes from business_settings.financial_rules. The file is read only
    by the migration's one-time backfill and by the no-session helper.
    """
    if db is not None:
        settings = db.query(BusinessSettings).first()
        stored = settings.financial_rules if settings is not None else None
        return sanitize_financial_rules(
            stored if isinstance(stored, dict) else None
        )
    return sanitize_financial_rules(
        get_runtime_settings(NAMESPACE, DEFAULT_FINANCIAL_RULES)
    )


def save_financial_policy(db: Session, rules: dict[str, Any]) -> dict[str, Any]:
    """Persist the canonical rules on the salon settings row."""
    clean = sanitize_financial_rules(rules)
    settings = db.query(BusinessSettings).first()
    if settings is None:
        settings = BusinessSettings(id=1, salon_name="SalonPro")
        db.add(settings)
    settings.financial_rules = clean
    db.add(settings)
    # Sessions run with autoflush=False: without this flush the new row is
    # invisible to the sync/version queries that follow in the same request,
    # so a fresh-install save silently kept tax_rate at 0 and version at 1.
    db.flush()
    return clean


def is_rule_method_enabled(policy: dict[str, Any], payment_method: str) -> bool:
    """Check a POS/settlement method name against the owner's enabled channels."""
    key = RULE_METHOD_ALIASES.get(str(payment_method or "").strip().lower(), "")
    if not key:
        return False
    return bool(policy.get("enabledPaymentMethods", {}).get(key, False))


def effective_tax_rate(policy: dict[str, Any], business_settings: Any) -> Decimal:
    """Read the rate the invoice ledger already trusts.

    business_settings is the invoicing source of truth; the rules endpoint
    writes the owner's rate into it on save. A global rules file must never tax
    a shop that has not changed its rate.
    """
    try:
        stored = float(getattr(business_settings, "tax_rate", 0) or 0)
    except (TypeError, ValueError):
        stored = 0.0
    return Decimal(str(max(0.0, stored))).quantize(Decimal("0.01"))
