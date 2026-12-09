"""Namespaced runtime settings, DB-backed with a legacy file fallback.

The canonical store is the `runtime_settings` table (one versioned row per
namespace): a JSON file on the host is invisible to backups, differs per
replica/process, and carries no attribution. The file remains only as a
read-through migration source (first DB read imports any legacy values, once)
and as the no-session fallback for helper code paths that have no `db`.

Callers that hold a session should pass it (`db=...`) so they always see the
canonical rows; `db=None` preserves the historical file behavior.
"""
from app.core.clock import utc_now
from fastapi.middleware.cors import CORSMiddleware
import json
from pathlib import Path
from threading import Lock
from typing import Any

from sqlalchemy.orm import Session

from app.models.runtime_setting import RuntimeSetting


# Single definition of the security-policy defaults. The endpoint, the login
# lockout/expiry wiring and exports all merge against this dict; previously
# three copies existed and could drift silently.
SECURITY_SETTINGS_DEFAULTS: dict[str, Any] = {
    "enforceStrongPasswords": True,
    "requireShiftForSales": True,
    "lockClosedShiftEdits": True,
    "enableActivityLogs": True,
    "restrictExportsToManagers": True,
    "requireDiscountApproval": True,
    "sessionTimeoutMinutes": 60,
    "maxFailedLoginAttempts": 5,
}


_RUNTIME_SETTINGS_LOCK = Lock()
_RUNTIME_SETTINGS_PATH = (
    Path(__file__).resolve().parents[2] / "runtime_data" / "runtime_settings.json"
)


def _ensure_runtime_settings_file() -> None:
    _RUNTIME_SETTINGS_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not _RUNTIME_SETTINGS_PATH.exists():
        _RUNTIME_SETTINGS_PATH.write_text("{}", encoding="utf-8")


def _read_all_settings() -> dict[str, Any]:
    _ensure_runtime_settings_file()
    try:
        raw = _RUNTIME_SETTINGS_PATH.read_text(encoding="utf-8").strip() or "{}"
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _legacy_namespace(namespace: str) -> dict[str, Any] | None:
    stored = _read_all_settings().get(namespace)
    return stored if isinstance(stored, dict) else None


def _db_read(db: Session, namespace: str) -> dict[str, Any] | None:
    """DB value for a namespace, importing legacy file values on first read."""
    row = db.query(RuntimeSetting).filter_by(namespace=namespace).first()
    if row is not None:
        return row.value if isinstance(row.value, dict) else {}
    legacy = _legacy_namespace(namespace)
    if legacy is None:
        return None
    try:
        db.add(RuntimeSetting(namespace=namespace, value=legacy, version=1))
        db.commit()
    except Exception:
        db.rollback()
        return legacy
    return legacy


def get_runtime_settings(
    namespace: str,
    defaults: dict[str, Any],
    db: Session | None = None,
) -> dict[str, Any]:
    if db is not None:
        try:
            stored = _db_read(db, namespace)
        except Exception:
            db.rollback()
            stored = None
        if stored is None:
            return dict(defaults)
        return {**defaults, **stored}
    with _RUNTIME_SETTINGS_LOCK:
        data = _read_all_settings()
        stored = data.get(namespace, {})
        if not isinstance(stored, dict):
            stored = {}
        return {**defaults, **stored}


def update_runtime_settings(
    namespace: str,
    payload: dict[str, Any],
    defaults: dict[str, Any],
    db: Session | None = None,
    updated_by_user_id: int | None = None,
) -> dict[str, Any]:
    if db is not None:
        # Lock the namespace row so two concurrent writers serialize on
        # PostgreSQL instead of silently losing one update (the version
        # column is bumped by both). SQLite degrades to a plain read.
        from app.core.locking import lock_one

        row = lock_one(db, RuntimeSetting, namespace, id_column=RuntimeSetting.namespace)
        current: dict[str, Any] = {}
        if row is not None and isinstance(row.value, dict):
            current = row.value
        else:
            legacy = _legacy_namespace(namespace)
            if legacy is not None:
                current = legacy
        merged = {**defaults, **current, **payload}
        now = utc_now()
        if row is None:
            db.add(
                RuntimeSetting(
                    namespace=namespace,
                    value=merged,
                    version=1,
                    updated_at=now,
                    updated_by_user_id=updated_by_user_id,
                )
            )
        else:
            row.value = merged
            row.version = int(row.version or 1) + 1
            row.updated_at = now
            row.updated_by_user_id = updated_by_user_id
        db.flush()
        return merged
    with _RUNTIME_SETTINGS_LOCK:
        data = _read_all_settings()
        current = data.get(namespace, {})
        if not isinstance(current, dict):
            current = {}

        merged = {**defaults, **current, **payload}
        data[namespace] = merged

        _ensure_runtime_settings_file()
        _RUNTIME_SETTINGS_PATH.write_text(
            json.dumps(data, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return merged


def get_security_settings(db: Session) -> dict[str, Any]:
    """Sanitized security policies from the canonical DB rows.

    Audit logging cannot be switched off from the UI: `enableActivityLogs`
    is forced on here regardless of the stored value, so an owner toggle can
    never silently blind the trail. The session/lockout numerics are clamped
    to the same bounds the API schema enforces.
    """
    merged = {
        **SECURITY_SETTINGS_DEFAULTS,
        **get_runtime_settings(
            "security_settings", SECURITY_SETTINGS_DEFAULTS, db=db
        ),
    }
    merged["enableActivityLogs"] = True
    try:
        merged["sessionTimeoutMinutes"] = min(
            1440, max(5, int(merged.get("sessionTimeoutMinutes", 60) or 60))
        )
    except (TypeError, ValueError):
        merged["sessionTimeoutMinutes"] = 60
    try:
        merged["maxFailedLoginAttempts"] = min(
            20, max(1, int(merged.get("maxFailedLoginAttempts", 5) or 5))
        )
    except (TypeError, ValueError):
        merged["maxFailedLoginAttempts"] = 5
    return merged
