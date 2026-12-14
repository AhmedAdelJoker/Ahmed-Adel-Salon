"""Read/write helpers for the normalized settings section tables.

The JSON columns on `business_settings` remain the write-through mirror for
older readers; every accepted settings write upserts the typed tables in the
same transaction (see `_apply_business_settings_update`). Readers here prefer
the tables and fall back to the JSON column so an install that has not run
the `setsec20261` migration yet keeps working.
"""

from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.models.settings_section import LoyaltyConfig, PrintConfig
from app.schemas.business_settings import (
    DEFAULT_PRINT_SETTINGS,
    normalize_print_settings,
    validate_loyalty_settings,
)


def _decimal(value: Any, default: str) -> Decimal:
    try:
        return Decimal(str(value))
    except Exception:
        return Decimal(default)


def loyalty_raw_from_row(row: LoyaltyConfig) -> dict[str, Any]:
    """Rebuild the raw loyalty dict a table row represents (pre-normalize)."""
    return {
        "enabled": bool(row.enabled),
        "points_per_egp": float(row.points_per_egp or Decimal("0.1")),
        "redemption_rate": float(row.redemption_rate or Decimal("0.5")),
        "points_expiry_months": int(row.points_expiry_months or 0),
        "tiers": row.tiers or [],
    }


def get_loyalty_config_row(db: Session) -> LoyaltyConfig | None:
    return db.query(LoyaltyConfig).filter(LoyaltyConfig.id == 1).first()


def get_print_config_row(db: Session) -> PrintConfig | None:
    return db.query(PrintConfig).filter(PrintConfig.id == 1).first()


def print_dict_from_row(row: PrintConfig) -> dict[str, Any]:
    return {
        "paper_width": int(row.paper_width or 80),
        "show_logo": bool(row.show_logo),
        "show_tax": bool(row.show_tax),
        "auto_print": bool(row.auto_print),
    }


def get_print_settings(db: Session, fallback_json: Any) -> dict[str, Any]:
    """Print preferences from the typed table, JSON column as fallback."""
    row = get_print_config_row(db)
    if row is not None:
        return normalize_print_settings(print_dict_from_row(row))
    return normalize_print_settings(fallback_json)


def sync_loyalty_config(db: Session, raw_value: Any) -> LoyaltyConfig | None:
    """Upsert the loyalty document. Returns None for non-dict input.

    Validation already ran at the schema layer; re-validating here keeps the
    table honest for writes arriving via revision restore.
    """
    if not isinstance(raw_value, dict) or not raw_value:
        return None
    try:
        validated = validate_loyalty_settings(raw_value)
    except Exception:
        return None
    row = get_loyalty_config_row(db)
    if row is None:
        row = LoyaltyConfig(id=1)
        db.add(row)
    row.enabled = bool(validated["enabled"])
    row.points_per_egp = _decimal(validated["points_per_egp"], "0.1")
    row.redemption_rate = _decimal(validated["redemption_rate"], "0.5")
    row.points_expiry_months = int(validated["points_expiry_months"])
    row.tiers = validated["tiers"]
    db.add(row)
    db.flush()
    return row


def sync_print_config(db: Session, raw_value: Any) -> PrintConfig | None:
    """Upsert print preferences. None input means documented defaults."""
    normalized = normalize_print_settings(raw_value if raw_value is not None else None)
    row = get_print_config_row(db)
    if row is None:
        row = PrintConfig(id=1)
        db.add(row)
    row.paper_width = int(normalized["paper_width"])
    row.show_logo = bool(normalized["show_logo"])
    row.show_tax = bool(normalized["show_tax"])
    row.auto_print = bool(normalized["auto_print"])
    db.add(row)
    db.flush()
    return row


__all__ = [
    "DEFAULT_PRINT_SETTINGS",
    "get_loyalty_config_row",
    "get_print_config_row",
    "get_print_settings",
    "loyalty_raw_from_row",
    "print_dict_from_row",
    "sync_loyalty_config",
    "sync_print_config",
]
