"""The one audited password-change path.

Two endpoints used to change a password: ``POST /auth/change-password``
(audited, strength policy honoured) and ``POST /profile/change-password``
(neither — a stolen session plus a known password could quietly reset it with
no trace). Both now funnel through :func:`change_password`, and the profile
route is gone, so there is exactly one behaviour to test and one audit trail.

The commit-then-audit ordering of the original auth handler is preserved:
the password write lands first, then the audit row is written by
``audit_log`` in its own transaction. A failed attempt (wrong current
password, weak new password) is audited too — those rows are the signal that
someone is probing an account.
"""

from __future__ import annotations

import logging

from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.audit import audit_log
from app.core.security import (
    get_password_hash,
    token_version_of,
    validate_password_strength,
    verify_password,
)
from app.models.user import User

logger = logging.getLogger(__name__)


def security_settings(db: Session) -> dict:
    """DB-backed security policies, sanitized; defaults if the read fails.

    Auth must never fail open *or* closed because a settings read hiccuped:
    the sanitized defaults keep login working with the conservative values.
    """
    try:
        from app.services.runtime_settings_service import get_security_settings

        return get_security_settings(db)
    except Exception:
        logger.exception("security settings read failed; using defaults")
        try:
            db.rollback()
        except Exception:
            pass
        from app.services.runtime_settings_service import SECURITY_SETTINGS_DEFAULTS

        return dict(SECURITY_SETTINGS_DEFAULTS)


def change_password(
    db: Session,
    request: Request,
    current_user: User,
    *,
    current_password: str,
    new_password: str,
) -> dict:
    """Verify, policy-check, rotate and audit a password change.

    Raises ``400`` for a wrong current password or a weak new password (when
    the strong-password policy is on); both failures are audited before the
    raise. On success every previously issued token is invalidated via the
    ``token_version`` bump.
    """
    if not verify_password(current_password, current_user.hashed_password):
        audit_log(
            db,
            request,
            current_user,
            action="change_password_failed",
            entity_type="auth",
            description={"reason": "wrong_current"},
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="كلمة المرور الحالية غير صحيحة",
        )

    if security_settings(db).get("enforceStrongPasswords", True):
        try:
            validate_password_strength(new_password)
        except ValueError as exc:
            audit_log(
                db,
                request,
                current_user,
                action="change_password_failed",
                entity_type="auth",
                description={"reason": "weak_password"},
            )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
            ) from exc

    current_user.hashed_password = get_password_hash(new_password)
    # Invalidate every previously issued token (logout everywhere).
    current_user.token_version = token_version_of(current_user) + 1
    db.add(current_user)
    db.commit()
    audit_log(
        db,
        request,
        current_user,
        action="change_password",
        entity_type="auth",
        description={"username": current_user.username},
    )
    return {"message": "تم تغيير كلمة المرور بنجاح"}
