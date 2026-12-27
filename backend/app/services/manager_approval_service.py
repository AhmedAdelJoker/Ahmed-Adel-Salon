"""Manager approvals as short-lived tokens, not passwords in payloads.

Flow: the till collects a manager's username/password in the approval
dialog, exchanges them here for a five-minute token bound to one purpose
and to the signed-in cashier, and sends only that token with the invoice
or shift close. The token is revoked on first use, so it cannot be
replayed for a second sale, and a manager password never reaches an
invoice request hash or the offline queue.

The exchange endpoint is rate-limited per approver + client IP, exactly
like login, so the till cannot be used to brute-force a manager password.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import HTTPException, Request
from jwt.exceptions import PyJWTError
from sqlalchemy.orm import Session

from app.core import limiter
from app.core.audit import audit_log
from app.core.config import settings
from app.core.errors import http_error
from app.core.rate_limit import client_identifier
from app.core.roles import normalize_role
from app.core.security import (
    MANAGER_APPROVAL_TOKEN_TTL_MINUTES,
    create_manager_approval_token,
    decode_manager_approval_token,
    dummy_hash,
    is_jti_revoked,
    revoke_jti,
    verify_password,
)
from app.models.user import User

ManagerApprovalPurpose = Literal[
    "invoice_create",
    "draft_finalize",
    "shift_close",
    "financial_rules_update",
]

PURPOSE_INVOICE_CREATE: ManagerApprovalPurpose = "invoice_create"
PURPOSE_DRAFT_FINALIZE: ManagerApprovalPurpose = "draft_finalize"
PURPOSE_SHIFT_CLOSE: ManagerApprovalPurpose = "shift_close"
PURPOSE_FINANCIAL_RULES_UPDATE: ManagerApprovalPurpose = "financial_rules_update"

MANAGER_ROLES = {"manager", "owner", "admin"}
SECOND_APPROVER_ROLES = {"owner", "admin"}


def _roles_for_purpose(purpose: str | None) -> set[str]:
    # Sensitive rule changes are maker–checker between owners/admins; a
    # manager token must not satisfy them.
    if purpose == PURPOSE_FINANCIAL_RULES_UPDATE:
        return SECOND_APPROVER_ROLES
    return MANAGER_ROLES

MANAGER_APPROVAL_REQUIRED_CODE = "MANAGER_APPROVAL_REQUIRED"


def _approval_required() -> HTTPException:
    return http_error(
        403,
        MANAGER_APPROVAL_REQUIRED_CODE,
        "هذا الإجراء يتطلب اعتماد مدير — أدخل بيانات المدير أولًا",
    )


def check_manager_verify_rate_limit(username: str | None, request: Request | None) -> None:
    """Consume one manager-verification attempt, or raise 429.

    Keyed by approver username + client IP (forwarded headers only from a
    configured trusted proxy). Shares the login quota settings and bucket
    with the paths this service replaces, so behaviour does not change when
    the exchange moves here.
    """
    normalized = str(username or "").strip().lower()
    if not normalized:
        return
    client_ip = client_identifier(request) if request is not None else "unknown"
    retry_after = limiter.hit(
        f"manager-verify:{normalized}:{client_ip}",
        max_requests=settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
        window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
    )
    if retry_after is not None:
        raise HTTPException(
            status_code=429,
            detail="تم تجاوز عدد محاولات اعتماد المدير المسموح، حاول مرة أخرى بعد قليل",
            headers={"Retry-After": str(retry_after)},
        )


def authenticate_manager(
    db: Session,
    username: str,
    password: str,
    request: Request | None,
    purpose: ManagerApprovalPurpose | None = None,
) -> User:
    """Verify manager credentials for the token exchange. Generic 401s only."""
    check_manager_verify_rate_limit(username, request)
    approver = (
        db.query(User)
        .filter(User.username == str(username or "").strip())
        .first()
    )
    # Always run one verification, against a dummy digest when the account
    # does not exist, so response timing does not reveal which usernames
    # are valid manager accounts.
    password_ok = verify_password(
        password or "",
        approver.hashed_password if approver is not None else dummy_hash(),
    )
    if (
        approver is None
        or not password_ok
        or not approver.is_active
        or normalize_role(approver.role) not in _roles_for_purpose(purpose)
    ):
        raise HTTPException(
            status_code=401,
            detail="بيانات اعتماد المدير غير صحيحة",
        )
    return approver


def issue_manager_approval(
    db: Session,
    *,
    request: Request | None,
    current_user: User,
    username: str,
    password: str,
    purpose: ManagerApprovalPurpose,
    binding: str | None = None,
) -> dict[str, Any]:
    approver = authenticate_manager(db, username, password, request, purpose)
    token = create_manager_approval_token(
        approver,
        purpose=purpose,
        requester_id=int(current_user.id),
        binding=binding,
    )
    audit_log(
        db,
        request,
        current_user,
        action="manager_approval_issued",
        entity_type="user",
        entity_id=approver.id,
        description={
            "purpose": purpose,
            "approver_username": approver.username,
            "approver_role": normalize_role(approver.role),
        },
    )
    return {
        "approval_token": token,
        "token_type": "manager_approval",
        "expires_in_seconds": MANAGER_APPROVAL_TOKEN_TTL_MINUTES * 60,
        "purpose": purpose,
        "approver": {
            "id": approver.id,
            "username": approver.username,
            "full_name": approver.full_name,
            "role": normalize_role(approver.role),
        },
    }


def consume_manager_approval(
    db: Session,
    token: str | None,
    *,
    purpose: ManagerApprovalPurpose,
    requester_id: int,
    binding: str | None = None,
) -> User:
    """Verify and burn an approval token; return the approving manager.

    Revocation rides the caller's transaction (``revoke_jti`` flushes, the
    endpoint commits), so a token spent on a sale that later rolls back is
    not lost, while a committed sale can never be replayed with it.
    """
    if not token:
        raise _approval_required()
    try:
        claims = decode_manager_approval_token(token)
    except (PyJWTError, ValueError):
        raise _approval_required() from None

    if claims.get("purpose") != purpose:
        raise _approval_required()
    try:
        bound_requester = int(claims.get("requester_id"))
        approver_id = int(claims.get("approver_id") or claims.get("sub"))
    except (TypeError, ValueError):
        raise _approval_required() from None
    if bound_requester != int(requester_id):
        raise _approval_required()

    # A token minted for one operation cannot authorise another: the binding
    # (the sale's Idempotency-Key) must match exactly. Tokens without one --
    # other purposes, older clients -- keep working as before.
    expected_binding = claims.get("binding")
    if expected_binding is not None and str(expected_binding) != str(binding or ""):
        raise _approval_required()

    jti = claims.get("jti")
    if is_jti_revoked(db, jti):
        raise _approval_required()

    approver = db.query(User).filter(User.id == approver_id).first()
    if (
        approver is None
        or not approver.is_active
        or normalize_role(approver.role) not in _roles_for_purpose(purpose)
    ):
        raise _approval_required()

    expires_at = None
    exp = claims.get("exp")
    if isinstance(exp, (int, float)):
        expires_at = datetime.fromtimestamp(exp, tz=timezone.utc)
    revoke_jti(
        db,
        jti,
        user_id=approver.id,
        # RevokedToken.token_type is varchar(16); "manager_approval" would
        # overflow it on PostgreSQL.
        token_type="approval",
        reason="manager_approval_used",
        expires_at=expires_at,
    )
    return approver
