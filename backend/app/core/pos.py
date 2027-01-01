from datetime import datetime
from enum import StrEnum
from fastapi.middleware.cors import CORSMiddleware
from decimal import Decimal


class PaymentMethod(StrEnum):
    """Canonical till/cashbox payment instruments.

    This is the vocabulary the POS, invoice rows and cashbox vaults share.
    Settlement/rail spellings (bank_card, vodafone_cash, instapay, mada) are
    accepted at the edges and normalised to these values exactly once, in
    ``normalize_invoice_payment_method``.
    """

    CASH = "cash"
    CARD = "card"
    WALLET = "wallet"
    BANK_TRANSFER = "bank_transfer"


class InvoicePaymentMethod(StrEnum):
    """A single-method invoice payment, or a split across instruments."""

    CASH = "cash"
    CARD = "card"
    WALLET = "wallet"
    BANK_TRANSFER = "bank_transfer"
    SPLIT = "split"


# Every spelling a client, a legacy row or an owner rule may use, mapped to
# the canonical instrument. Case is normalised by the helpers below, so the
# keys are lowercase only.
PAYMENT_METHOD_ALIASES: dict[str, PaymentMethod] = {
    "cash": PaymentMethod.CASH,
    "card": PaymentMethod.CARD,
    "bank_card": PaymentMethod.CARD,
    "mada": PaymentMethod.CARD,
    "wallet": PaymentMethod.WALLET,
    "vodafone_cash": PaymentMethod.WALLET,
    "bank_transfer": PaymentMethod.BANK_TRANSFER,
    "transfer": PaymentMethod.BANK_TRANSFER,
    "instapay": PaymentMethod.BANK_TRANSFER,
}

PAYMENT_METHOD_LABELS: dict[str, str] = {
    PaymentMethod.CASH.value: "نقدي",
    PaymentMethod.CARD.value: "شبكة",
    PaymentMethod.WALLET.value: "محفظة",
    PaymentMethod.BANK_TRANSFER.value: "تحويل بنكي",
}


def normalize_invoice_payment_method(
    value: str | None,
    *,
    default: str = PaymentMethod.CASH.value,
) -> str:
    """Canonical till method for an invoice, accepting rail aliases.

    ``split`` is preserved because it describes the invoice, not an
    instrument; use ``allow_split=False`` (or
    ``normalize_payment_instrument``) where a real instrument is required.
    """
    raw = str(value if value is not None and str(value).strip() else default).strip().lower()
    if raw == InvoicePaymentMethod.SPLIT.value:
        return InvoicePaymentMethod.SPLIT.value
    return normalize_payment_instrument(raw).value


def normalize_payment_instrument(value: str | None) -> PaymentMethod:
    """Canonical instrument for one payment leg / cashbox movement."""
    raw = str(value or PaymentMethod.CASH.value).strip().lower()
    try:
        return PAYMENT_METHOD_ALIASES[raw]
    except KeyError as exc:
        raise ValueError("invalid_payment_method") from exc


EGYPT_PAYMENT_METHODS = {
    "cash": "Cash",
    "vodafone_cash": "Vodafone Cash",
    "instapay": "InstaPay",
    "bank_card": "Bank Card",
}

# Canonical till instrument -> settlement/rail name used by older reports.
_SETTLEMENT_BY_CANONICAL: dict[str, str] = {
    PaymentMethod.CASH.value: "cash",
    PaymentMethod.CARD.value: "bank_card",
    PaymentMethod.WALLET.value: "vodafone_cash",
    PaymentMethod.BANK_TRANSFER.value: "instapay",
}


def normalize_payment_method(value: str | None) -> str:
    """Settlement vocabulary, kept for reports that bucket by rail name."""
    canonical = normalize_payment_instrument(value).value
    return _SETTLEMENT_BY_CANONICAL[canonical]


def is_payment_method_enabled(settings_row, payment_method: str) -> bool:
    payment_method = normalize_payment_method(payment_method)
    if payment_method == "cash":
        return bool(getattr(settings_row, "allow_cash", True))
    if payment_method == "vodafone_cash":
        return bool(getattr(settings_row, "allow_vodafone_cash", True))
    if payment_method == "instapay":
        return bool(getattr(settings_row, "allow_instapay", True))
    if payment_method == "bank_card":
        return bool(getattr(settings_row, "allow_bank_card", True))
    return False


PERCENT_LIMIT_TYPES = {"percent", "percentage", "pct", "%"}


def cashier_discount_limit(settings_row, subtotal: Decimal | None = None) -> Decimal:
    """The discount a cashier may apply without a manager's approval.

    The rule lives here so the endpoint and the POS read the same one. The
    type spelling is owner-editable and the column default is "percent",
    while the endpoint used to compare against "percentage" only — so a
    database created from the model default (rather than by the seed, which
    writes "percentage") treated a 10% limit as 10 EGP.
    """
    value = Decimal(str(getattr(settings_row, "cashier_discount_limit_value", 0) or 0))
    limit_type = str(
        getattr(settings_row, "cashier_discount_limit_type", "percent") or "percent"
    ).strip().lower()
    if limit_type in PERCENT_LIMIT_TYPES:
        base = max(Decimal("0.00"), Decimal(str(subtotal or 0)))
        return (base * value / Decimal("100")).quantize(Decimal("0.01"))
    return value.quantize(Decimal("0.01"))


def clamp_discount(subtotal: Decimal, discount_amount: Decimal) -> Decimal:
    safe_subtotal = max(Decimal("0.00"), Decimal(str(subtotal or 0)))
    safe_discount = max(Decimal("0.00"), Decimal(str(discount_amount or 0)))
    if safe_discount > safe_subtotal:
        return safe_subtotal
    return safe_discount



