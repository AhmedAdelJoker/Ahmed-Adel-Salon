from datetime import datetime
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import ensure_page_access, require_owner
from app.db.session import get_db
from app.models.user import User
from app.services.activity_service import log_activity
from app.services.runtime_settings_service import (
    SECURITY_SETTINGS_DEFAULTS,
    get_runtime_settings,
    get_security_settings,
    update_runtime_settings,
)

router = APIRouter(prefix="/security/settings", tags=["Security Settings"])

# Re-exported for the existing importers (auth/exports/invoices); the single
# definition now lives in runtime_settings_service.
DEFAULT_SECURITY_SETTINGS = SECURITY_SETTINGS_DEFAULTS


class SecuritySettingsPayload(BaseModel):
    enforce_strong_passwords: bool = True
    require_shift_for_sales: bool = True
    # Reserved/not wired as toggles: kept in the payload for compatibility,
    # no longer presented in the UI. `enable_activity_logs` is additionally
    # forced on by get_security_settings (audit trail is non-negotiable).
    lock_closed_shift_edits: bool = True
    enable_activity_logs: bool = True
    restrict_exports_to_managers: bool = True
    require_discount_approval: bool = True
    session_timeout_minutes: int = Field(default=60, ge=5, le=1440)
    max_failed_login_attempts: int = Field(default=5, ge=1, le=20)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


def _sanitize_settings(data: dict) -> dict:
    merged = {**DEFAULT_SECURITY_SETTINGS, **(data or {})}
    # The audit trail cannot be disabled from this screen.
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


@router.get("", response_model=SecuritySettingsPayload)
def read_security_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    ensure_page_access(current_user, "/owner/security-access", "/owner/settings")
    return _sanitize_settings(get_security_settings(db))


@router.put("", response_model=SecuritySettingsPayload)
def update_security_settings(
    payload: SecuritySettingsPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    ensure_page_access(current_user, "/owner/security-access", "/owner/settings")
    previous = _sanitize_settings(get_security_settings(db))
    updated = _sanitize_settings(
        update_runtime_settings(
            "security_settings",
            payload.model_dump(by_alias=True),
            DEFAULT_SECURITY_SETTINGS,
            db=db,
            updated_by_user_id=current_user.id,
        )
    )
    log_activity(
        db,
        user_id=current_user.id,
        action="update_security_settings",
        entity_type="security_settings",
        description="تم تحديث سياسات الأمان والوصول",
        old_values=previous,
        new_values=updated,
    )
    return updated



