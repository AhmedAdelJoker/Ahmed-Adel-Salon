"""Live display exchange rates (EGP per unit), cached with safe fallbacks.

Reference rates come from the keyless open endpoint of ExchangeRate-API
(``https://open.er-api.com/v6/latest/EGP``), which publishes rates *per
1 EGP*. The payroll display layer wants the inverse (EGP per 1 unit of the
foreign currency), so conversion happens here, once, at the boundary.

Freshness contract:
- A successful fetch is cached in-process for ``RATE_TTL_SECONDS``.
- Any failure (network, malformed payload) falls back to the last good
  cache, then to the static policy defaults from
  ``DEFAULT_FINANCIAL_RULES["exchangeRates"]`` — the payroll screens always
  answer, and the ``source`` field says how fresh the numbers are.

These rates are presentation-only (stored amounts stay EGP); the owner's
own rates in the financial rules still win on the frontend when present.
"""

import logging
import time
from datetime import datetime, timezone

logger = logging.getLogger(__name__)

OPEN_ER_API_LATEST = "https://open.er-api.com/v6/latest/EGP"
RATE_TTL_SECONDS = 6 * 60 * 60

_cache: dict = {"rates": None, "fetched_at": None, "fetched_at_iso": None, "source": None}


def _default_rates() -> dict[str, float]:
    from app.services.financial_policy import DEFAULT_FINANCIAL_RULES

    return {code: float(rate) for code, rate in DEFAULT_FINANCIAL_RULES["exchangeRates"].items()}


def parse_live_rates(payload) -> dict[str, float] | None:
    """`{"rates": {"USD": 0.0198, ...}}` (per 1 EGP) → EGP-per-unit map."""
    if not isinstance(payload, dict):
        return None
    raw = payload.get("rates")
    if not isinstance(raw, dict):
        return None
    rates: dict[str, float] = {}
    for code, per_egp in raw.items():
        code = str(code).upper()
        try:
            value = float(per_egp)
        except (TypeError, ValueError):
            continue
        if len(code) == 3 and code.isalpha() and value > 0:
            rates[code] = round(1.0 / value, 6)
    return rates or None


def _fetch_live_rates() -> dict[str, float] | None:
    import httpx

    response = httpx.get(OPEN_ER_API_LATEST, timeout=8.0)
    response.raise_for_status()
    return parse_live_rates(response.json())


def get_display_exchange_rates(*, force_refresh: bool = False) -> dict:
    """Current display rates with provenance: live / cache / default."""
    now = time.monotonic()
    fetched_at = _cache["fetched_at"]
    fresh = (
        not force_refresh
        and _cache["rates"]
        and fetched_at is not None
        and now - fetched_at < RATE_TTL_SECONDS
    )
    if fresh:
        return {
            "base": "EGP",
            "rates": _cache["rates"],
            "source": "cache",
            "fetched_at": _cache["fetched_at_iso"],
        }

    try:
        rates = _fetch_live_rates()
    except Exception:
        logger.warning("Live exchange-rate fetch failed; using fallback rates", exc_info=True)
        rates = None

    if rates:
        _cache["rates"] = rates
        _cache["fetched_at"] = now
        _cache["fetched_at_iso"] = datetime.now(timezone.utc).isoformat()
        _cache["source"] = "live"
        return {"base": "EGP", "rates": rates, "source": "live", "fetched_at": _cache["fetched_at_iso"]}

    if _cache["rates"]:
        return {
            "base": "EGP",
            "rates": _cache["rates"],
            "source": "cache",
            "fetched_at": _cache["fetched_at_iso"],
        }
    return {"base": "EGP", "rates": _default_rates(), "source": "default", "fetched_at": None}


def reset_exchange_rate_cache() -> None:
    """Test hook: drops the in-process cache."""
    _cache.update({"rates": None, "fetched_at": None, "fetched_at_iso": None, "source": None})
