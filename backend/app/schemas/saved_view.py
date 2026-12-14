import json
import math
import re
from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field

VALID_KINDS = (
    "reports",
    "expenses",
    "payroll",
    # Role dashboards (owner cockpit + accountant centre period views).
    "dashboards",
    # Front-desk surfaces (section 7.3 saved views): same per-user store.
    "invoices",
    "bookings",
    "customers",
    "customers_archive",
    "appointments",
    # HR roster filter sets (per-user, mirrors the localStorage v1 shape).
    "hr_roster",
    # Approval center: queue + search + order + overdue, per user.
    "approvals",
    # Attendance page: area/sub-tab + date window + employee search, per user.
    "attendance",
    # Financial reports page: tab + period + preset, per user.
    "financial_report",
    # Cashbox: tab + unified scope + ledger filters, per user.
    "cashbox",
    # Drawer settlement: day/archive view + status/sort/search filters.
    "cashbox_settlement",
)


class SavedViewCreate(BaseModel):
    kind: str = Field(default="reports", max_length=30)
    name: str = Field(min_length=1, max_length=120)
    payload: dict[str, Any] = Field(default_factory=dict)


class SavedViewUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    payload: Optional[dict[str, Any]] = None


class SavedViewRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    kind: str
    name: str
    payload: dict[str, Any]
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


# --------------------------------------------------------------------------- #
# Payload validation.
#
# The payload used to be stored verbatim. Each page applies its saved view
# by trusting the shape (tab ids, date ranges, period objects), so one
# malformed row — written by any client, forever — blanked or broke the
# page on every later apply. Validation is generic for every kind
# (size/depth/JSON-value sanity) and strict about the fields whose
# vocabularies this codebase owns (reports presets/views/tabs/range,
# payroll period/status/view). Unknown extra keys stay allowed: a newer
# frontend must be able to save fields an older backend does not know.
# --------------------------------------------------------------------------- #
_MAX_PAYLOAD_BYTES = 8192
_MAX_PAYLOAD_KEYS = 64
_MAX_PAYLOAD_DEPTH = 3

_REPORTS_PRESETS = frozenset({"today", "week", "month", "quarter", "custom"})
_REPORTS_VIEWS = frozenset({"overview", "employees", "daily"})
_REPORTS_TABS = frozenset({"overview", "performance", "operations", "ledger", "customers"})
_DAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _check_generic_payload(payload: Any) -> None:
    if not isinstance(payload, dict):
        raise ValueError("payload must be a JSON object")
    if len(payload) > _MAX_PAYLOAD_KEYS:
        raise ValueError(f"payload has too many keys (max {_MAX_PAYLOAD_KEYS})")

    def walk(value: Any, depth: int) -> None:
        if depth > _MAX_PAYLOAD_DEPTH:
            raise ValueError(f"payload is nested too deeply (max {_MAX_PAYLOAD_DEPTH})")
        if isinstance(value, dict):
            for key, item in value.items():
                if not isinstance(key, str):
                    raise ValueError("payload keys must be strings")
                walk(item, depth + 1)
        elif isinstance(value, list):
            for item in value:
                walk(item, depth + 1)
        elif isinstance(value, float):
            if not math.isfinite(value):
                raise ValueError("payload numbers must be finite")
        elif value is None or isinstance(value, (str, int, bool)):
            return
        else:
            raise ValueError("payload values must be JSON scalars, arrays or objects")

    walk(payload, 1)
    size = len(json.dumps(payload, ensure_ascii=False).encode("utf-8"))
    if size > _MAX_PAYLOAD_BYTES:
        raise ValueError(f"payload exceeds {_MAX_PAYLOAD_BYTES} bytes")


def _validate_reports_payload(payload: dict[str, Any]) -> None:
    preset = payload.get("preset")
    if preset is not None and preset not in _REPORTS_PRESETS:
        raise ValueError(f"preset must be one of {sorted(_REPORTS_PRESETS)}")
    view = payload.get("view")
    if view is not None and view not in _REPORTS_VIEWS:
        raise ValueError(f"view must be one of {sorted(_REPORTS_VIEWS)}")
    tab = payload.get("tab")
    if tab is not None and tab not in _REPORTS_TABS:
        raise ValueError(f"tab must be one of {sorted(_REPORTS_TABS)}")
    rng = payload.get("range")
    if rng is not None:
        if not isinstance(rng, dict):
            raise ValueError("range must be an object with from/to")
        frm, to = rng.get("from"), rng.get("to")
        if not (
            isinstance(frm, str)
            and _DAY_RE.match(frm)
            and isinstance(to, str)
            and _DAY_RE.match(to)
        ):
            raise ValueError("range.from and range.to must be YYYY-MM-DD dates")
        if frm > to:
            raise ValueError("range.from must not be after range.to")


def _is_plain_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _validate_payroll_payload(payload: dict[str, Any]) -> None:
    period = payload.get("period")
    if period is not None:
        if not isinstance(period, dict):
            raise ValueError("period must be an object with month/year")
        month, year = period.get("month"), period.get("year")
        if not (_is_plain_int(month) and 1 <= month <= 12):
            raise ValueError("period.month must be an integer 1-12")
        if not (_is_plain_int(year) and 2000 <= year <= 2100):
            raise ValueError("period.year must be an integer 2000-2100")
    for key in ("q", "status", "view"):
        value = payload.get(key)
        if value is not None and not isinstance(value, str):
            raise ValueError(f"{key} must be a string")
    view = payload.get("view")
    if view is not None and view not in ("table", "grid"):
        raise ValueError("view must be 'table' or 'grid'")


_SETTLEMENT_VIEWS = frozenset({"day", "archive"})
_SETTLEMENT_STATUSES = frozenset({"all", "unsettled", "shortage", "overage", "settled"})
_SETTLEMENT_SORTS = frozenset({"latest", "shortage", "overage"})
_MONTH_RE = re.compile(r"^\d{4}-\d{2}$")


def _validate_cashbox_settlement_payload(payload: dict[str, Any]) -> None:
    view = payload.get("view")
    if view is not None and view not in _SETTLEMENT_VIEWS:
        raise ValueError(f"view must be one of {sorted(_SETTLEMENT_VIEWS)}")
    status = payload.get("status")
    if status is not None and status not in _SETTLEMENT_STATUSES:
        raise ValueError(f"status must be one of {sorted(_SETTLEMENT_STATUSES)}")
    sort = payload.get("sort")
    if sort is not None and sort not in _SETTLEMENT_SORTS:
        raise ValueError(f"sort must be one of {sorted(_SETTLEMENT_SORTS)}")
    query = payload.get("q")
    if query is not None and (not isinstance(query, str) or len(query) > 200):
        raise ValueError("q must be a string of at most 200 characters")
    shift = payload.get("shift")
    if shift is not None and not (_is_plain_int(shift) and shift > 0):
        raise ValueError("shift must be a positive integer id")
    archive_month = payload.get("archiveMonth")
    if archive_month is not None and not (
        isinstance(archive_month, str) and _MONTH_RE.match(archive_month)
    ):
        raise ValueError("archiveMonth must be a YYYY-MM month")


def validate_saved_view_payload(kind: str, payload: Any) -> None:
    """Raise ValueError when a saved-view payload is malformed for its kind."""
    _check_generic_payload(payload)
    if kind == "reports":
        _validate_reports_payload(payload)
    elif kind == "payroll":
        _validate_payroll_payload(payload)
    elif kind == "cashbox_settlement":
        _validate_cashbox_settlement_payload(payload)
