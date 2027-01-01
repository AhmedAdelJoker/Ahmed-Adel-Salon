from datetime import timedelta, datetime, timezone
import logging
import uuid

from fastapi import APIRouter, Depends, Form, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordRequestForm
import pyotp
import jwt
from jwt.exceptions import ExpiredSignatureError, PyJWTError as JWTError
from pydantic import BaseModel
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

from app.db.session import get_db
from app.core.config import settings
from app.core.security import (
    dummy_hash,
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_and_maybe_rehash,
    is_jti_revoked,
    revoke_jti,
    token_version_of,
    verify_password,
)
from app.core.rate_limit import client_identifier, rate_limit
from app.core.account_lockout import get_lockout
from app.core.audit import audit_log
from app.core import totp_enforcement
from app.core.totp_crypto import (
    TotpSecretUnavailable,
    decrypt_totp_secret,
    encrypt_totp_secret,
    is_legacy_plaintext,
)
from app.models.user import User
from app.models.user_session import UserSession
from app.schemas.auth import ManagerApprovalRequest, ManagerApprovalResponse
from app.services.manager_approval_service import issue_manager_approval

from app.api.deps_auth import (
    get_access_token,
    get_current_active_user,
    get_current_user_or_enrolling,
)
from app.api.deps import require_any_staff
from app.core.auth_cookies import (
    REFRESH_COOKIE,
    clear_session_cookies,
    issue_session_cookies,
)
from app.schemas.profile import ProfileRead

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _security_settings(db: Session) -> dict:
    """DB-backed security policies, sanitized; defaults if the read fails.

    Delegates to the password service's fail-safe read so every reader shares
    one definition of the defaults.
    """
    from app.services.password_service import security_settings

    return security_settings(db)


def _token_claims(token: str) -> dict:
    try:
        return decode_token(token) or {}
    except Exception:
        return {}


def _record_session(db: Session, user: User, sid: str | None, access_token: str, refresh_token: str | None, request: Request | None) -> None:
    """Upsert the auth_sessions row for a login/refresh. Best-effort:
    a bookkeeping failure must never break authentication itself."""
    if not sid:
        return
    try:
        access_claims = _token_claims(access_token)
        refresh_claims = _token_claims(refresh_token) if refresh_token else {}
        exp_ts = access_claims.get("exp")
        expires_at = datetime.fromtimestamp(exp_ts, tz=timezone.utc) if exp_ts else None
        ip = client_identifier(request) if request is not None else None
        ua = (request.headers.get("user-agent") or "")[:500] if request is not None else ""
        row = db.query(UserSession).filter(UserSession.sid == sid).first()
        now = datetime.now(timezone.utc)
        if row is None:
            row = UserSession(sid=sid, user_id=user.id)
            db.add(row)
        row.user_id = user.id
        row.access_jti = access_claims.get("jti")
        row.refresh_jti = refresh_claims.get("jti")
        row.ip_address = ip
        row.user_agent = ua or None
        row.last_seen_at = now
        row.expires_at = expires_at
        row.revoked_at = None
        row.revoke_reason = None
        db.commit()
    except Exception:
        logger.exception("session record failed")
        try:
            db.rollback()
        except Exception:
            pass


def _issue_full_session(db: Session, user: User, request: Request) -> dict:
    """Mint a full access+refresh pair and record its session.

    Shared by a normal login and by 2FA enrolment completion: verifying the
    TOTP code is the same proof a 2FA login asks for, so the restricted
    enrolment token is upgraded in place instead of forcing a second sign-in.
    """
    session_minutes = int(
        _security_settings(db).get("sessionTimeoutMinutes")
        or settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    sid = uuid.uuid4().hex
    access_token = create_access_token(
        subject=user.username,
        expires_delta=timedelta(minutes=session_minutes),
        extra_claims={"ver": token_version_of(user), "sid": sid},
    )
    refresh_token_value = create_refresh_token(
        subject=user.username,
        extra_claims={"ver": token_version_of(user), "sid": sid},
    )
    _record_session(db, user, sid, access_token, refresh_token_value, request)
    return {
        "access_token": access_token,
        "refresh_token": refresh_token_value,
        "token_type": "bearer",
        "expires_in": session_minutes * 60,
    }


def _attach_session_cookies(
    response: Response, request: Request, session_payload: dict
) -> None:
    """Mirror a freshly minted token pair into the browser session cookies.

    The JSON body keeps the tokens for Bearer clients (tests, the Electron
    file:// shell); the web app ignores them and rides the httpOnly cookies
    set here.
    """
    issue_session_cookies(
        response,
        request,
        access_token=session_payload["access_token"],
        refresh_token=session_payload.get("refresh_token"),
        access_max_age=session_payload.get("expires_in"),
    )


def _revoke_session_row(db: Session, row: UserSession, reason: str) -> None:
    """Mark revoked and denylist both token jtis (immediate invalidation)."""
    now = datetime.now(timezone.utc)
    exp_dt = row.expires_at
    for jti in (row.access_jti, row.refresh_jti):
        if jti:
            try:
                revoke_jti(db, jti, user_id=row.user_id, token_type="access", reason=reason, expires_at=exp_dt)
            except Exception:
                logger.exception("session jti denylist failed")
    row.revoked_at = now
    row.revoke_reason = reason
    db.add(row)


@router.get("/me", response_model=ProfileRead)
def get_me(current_user: User = Depends(get_current_active_user)):
    """
    الحصول على بيانات المستخدم الحالي
    """
    profile_image_url = current_user.profile_image_url
    if not profile_image_url and current_user.employee:
        profile_image_url = current_user.employee.profile_image_url

    return {
        "id": current_user.id,
        "username": current_user.username,
        "full_name": current_user.full_name,
        "email": current_user.email,
        "role": current_user.role,
        "is_active": current_user.is_active,
        "created_at": current_user.created_at,
        "display_name": current_user.display_name,
        "bio_ar": current_user.bio_ar,
        "profile_image_url": profile_image_url,
        "barber_id": current_user.employee_id,
        "permissions": current_user.permissions,
        # The 2FA panel reads this to show whether TOTP is already enabled.
        # Omitting it let Pydantic fill the schema default (False), so an
        # enabled account still rendered the setup flow and could never reach
        # the disable action.
        "totp_enabled": bool(current_user.totp_enabled),
    }


@router.post(
    "/manager-approval",
    response_model=ManagerApprovalResponse,
    # Any signed-in staff member may *request* a token; the service then
    # verifies the presented manager credentials and purpose role before
    # minting. The staff gate here makes the authenticated-staff
    # requirement explicit to the authorization audit.
    dependencies=[Depends(require_any_staff)],
)
def create_manager_approval(
    request: Request,
    payload: ManagerApprovalRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Exchange manager credentials for a single-purpose approval token.

    The till sends the returned token (never the password) with the invoice
    or shift close it authorises. Verification attempts are rate-limited per
    approver + client IP inside the service.
    """
    return issue_manager_approval(
        db,
        request=request,
        current_user=current_user,
        username=payload.username,
        password=payload.password,
        purpose=payload.purpose,
        binding=payload.binding,
    )


class ChangePasswordPayload(BaseModel):
    current_password: str
    new_password: str


class RefreshTokenPayload(BaseModel):
    # Optional: the browser sends nothing and the refresh cookie is the
    # credential. API clients keep passing the token explicitly.
    refresh_token: str | None = None


@router.post(
    "/change-password",
    dependencies=[
        Depends(
            rate_limit(
                "auth_change_password",
                max_requests=settings.SENSITIVE_AUTH_RATE_LIMIT_MAX_ATTEMPTS,
                window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
            )
        )
    ],
)
def change_password(
    request: Request,
    payload: ChangePasswordPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """The single password-change endpoint. All policy (strength gate,
    token invalidation, audit on both failure and success) lives in
    ``password_service.change_password``; the former unaudited
    ``POST /profile/change-password`` route was removed in its favour.
    """
    from app.services.password_service import change_password as _change_password

    return _change_password(
        db,
        request,
        current_user,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )


@router.post("/refresh")
def refresh_token(
    request: Request,
    response: Response,
    payload: RefreshTokenPayload | None = None,
    db: Session = Depends(get_db),
):
    """
    Mint a new access token using a valid refresh token.

    The refresh token may come in the body (API clients) or in the httpOnly
    refresh cookie (the browser). The refresh token must be:
      - Signed with the current SECRET_KEY
      - Not expired (default 7 days)
      - Of type=refresh (rejects access tokens)
    """
    presented = (payload.refresh_token if payload else None) or request.cookies.get(
        REFRESH_COOKIE
    )
    if not presented:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="رمز التحديث مطلوب",
        )
    try:
        decoded = decode_token(presented, expected_type="refresh")
    except ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى.",
        )
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="رمز التحديث غير صالح",
        )

    username = decoded.get("sub")
    if not username:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="رمز التحديث لا يحتوي على هوية المستخدم",
        )

    user = db.query(User).filter(User.username == username).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="المستخدم غير موجود أو غير نشط",
        )

    try:
        refresh_version = int(decoded.get("ver", 0) or 0)
    except (TypeError, ValueError):
        refresh_version = 0
    if refresh_version != token_version_of(user):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى.",
        )

    # Phase 3: a rotated/stolen refresh token must not be reusable.
    old_jti = decoded.get("jti")
    if is_jti_revoked(db, old_jti):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="رمز التحديث تم إبطاله. يرجى تسجيل الدخول مرة أخرى.",
        )

    ver = token_version_of(user)
    _refresh_minutes = int(
        _security_settings(db).get("sessionTimeoutMinutes")
        or settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    _sid = decoded.get("sid") or uuid.uuid4().hex
    new_access = create_access_token(
        subject=user.username,
        expires_delta=timedelta(minutes=_refresh_minutes),
        extra_claims={"ver": ver, "sid": _sid},
    )
    new_refresh = create_refresh_token(
        subject=user.username, extra_claims={"ver": ver, "sid": _sid}
    )

    # Refresh rotation: the presented refresh token is single-use.
    try:
        exp_ts = decoded.get("exp")
        exp_at = datetime.fromtimestamp(exp_ts, tz=timezone.utc) if exp_ts else None
    except (TypeError, ValueError, OSError):
        exp_at = None
    revoke_jti(
        db, old_jti, user_id=user.id, token_type="refresh",
        reason="rotation", expires_at=exp_at,
    )
    db.commit()
    _record_session(db, user, _sid, new_access, new_refresh, request)

    _attach_session_cookies(
        response,
        request,
        {
            "access_token": new_access,
            "refresh_token": new_refresh,
            "expires_in": _refresh_minutes * 60,
        },
    )

    return {
        "access_token": new_access,
        "refresh_token": new_refresh,
        "token_type": "bearer",
    }


class LogoutPayload(BaseModel):
    refresh_token: str | None = None


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    payload: LogoutPayload | None = None,
    token: str | None = Depends(get_access_token),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Revoke the current access token (and the given refresh token, if any)."""
    revoked_any = False
    if token:
        try:
            access_payload = decode_token(token, expected_type="access")
            revoked_any = revoke_jti(
                db, access_payload.get("jti"), user_id=current_user.id,
                token_type="access", reason="logout",
            ) or revoked_any
        except Exception:
            pass
    presented_refresh = (payload.refresh_token if payload else None) or request.cookies.get(
        REFRESH_COOKIE
    )
    if presented_refresh:
        try:
            refresh_payload = decode_token(presented_refresh, expected_type="refresh")
            revoked_any = revoke_jti(
                db, refresh_payload.get("jti"), user_id=current_user.id,
                token_type="refresh", reason="logout",
            ) or revoked_any
        except Exception:
            pass
    db.commit()
    audit_log(
        db, request, current_user,
        action="logout",
        entity_type="auth",
        description={"username": current_user.username},
    )
    clear_session_cookies(response)
    return {"message": "تم تسجيل الخروج بنجاح"}


class TwoFactorCode(BaseModel):
    code: str


class TwoFactorDisable(BaseModel):
    password: str


def _resolve_totp_secret(user: User) -> str | None:
    """Return the plaintext TOTP seed, migrating legacy rows in place.

    Rows written before encryption existed hold a raw base32 seed. They keep
    verifying, and the value on the user object is upgraded to ciphertext so
    the caller's existing commit persists the migration.
    """
    stored = getattr(user, "totp_secret", None)
    if not stored:
        return None
    if is_legacy_plaintext(stored):
        user.totp_secret = encrypt_totp_secret(stored)
        return stored
    return decrypt_totp_secret(stored)


@router.post("/2fa/setup")
def setup_two_factor(
    request: Request,
    db: Session = Depends(get_db),
    # Either a full session (a privileged user enrolling early) or the
    # restricted enrolment token issued when the grace period expired. Accepting
    # both is what keeps the account reachable without opening these endpoints
    # to an unrestricted caller who skipped the decision.
    current_user: User = Depends(get_current_user_or_enrolling),
):
    """Generate a TOTP secret (inactive until verified via /2fa/enable)."""
    if getattr(current_user, "totp_enabled", False):
        raise HTTPException(status_code=400, detail="المصادقة الثنائية مفعّلة بالفعل")
    secret = pyotp.random_base32()
    # Stored encrypted: a plaintext seed would let anyone with database read
    # access generate valid codes and skip 2FA entirely.
    current_user.totp_secret = encrypt_totp_secret(secret)
    current_user.totp_enabled = False
    db.add(current_user)
    db.commit()
    audit_log(
        db, request, current_user,
        action="2fa_setup",
        entity_type="auth",
        description={"username": current_user.username},
    )
    return {
        "secret": secret,
        "otpauth_url": pyotp.totp.TOTP(secret).provisioning_uri(
            name=current_user.username, issuer_name="SalonPro"
        ),
    }


@router.post("/2fa/enable")
def enable_two_factor(
    payload: TwoFactorCode,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_or_enrolling),
):
    """Verify a TOTP code against the pending secret and activate 2FA."""
    if getattr(current_user, "totp_enabled", False):
        raise HTTPException(status_code=400, detail="المصادقة الثنائية مفعّلة بالفعل")
    if not current_user.totp_secret:
        raise HTTPException(status_code=400, detail="ابدأ الإعداد أولاً عبر /2fa/setup")
    try:
        pending_secret = _resolve_totp_secret(current_user)
        ok = bool(
            pending_secret
            and pyotp.TOTP(pending_secret).verify(payload.code.strip(), valid_window=1)
        )
    except Exception:
        ok = False
    if not ok:
        raise HTTPException(status_code=400, detail="رمز التحقق غير صحيح")
    current_user.totp_enabled = True
    db.add(current_user)
    db.commit()
    audit_log(
        db, request, current_user,
        action="2fa_enabled",
        entity_type="auth",
        description={"username": current_user.username},
    )
    # The enrolment token is restricted to the 2FA endpoints. Verifying the
    # code is exactly the proof a 2FA login asks for, so hand back a full
    # session now instead of bouncing the user to the login screen.
    session_payload = _issue_full_session(db, current_user, request)
    _attach_session_cookies(response, request, session_payload)
    return {
        "message": "تم تفعيل المصادقة الثنائية بنجاح",
        **session_payload,
    }


@router.post(
    "/2fa/disable",
    dependencies=[
        Depends(
            rate_limit(
                "auth_2fa_disable",
                max_requests=settings.SENSITIVE_AUTH_RATE_LIMIT_MAX_ATTEMPTS,
                window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
            )
        )
    ],
)
def disable_two_factor(
    payload: TwoFactorDisable,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Disable 2FA after confirming the account password (recovery path)."""
    if not verify_password(payload.password, current_user.hashed_password):
        audit_log(
            db, request, current_user,
            action="2fa_disable_failed",
            entity_type="auth",
            description={"username": current_user.username, "reason": "wrong_password"},
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="كلمة المرور غير صحيحة",
        )
    current_user.totp_secret = None
    current_user.totp_enabled = False
    db.add(current_user)
    db.commit()
    audit_log(
        db, request, current_user,
        action="2fa_disabled",
        entity_type="auth",
        description={"username": current_user.username},
    )
    return {"message": "تم إيقاف المصادقة الثنائية"}


@router.get("/sessions")
def get_active_sessions(
    request: Request,
    token: str | None = Depends(get_access_token),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    الحصول على جلسات تسجيل الدخول النشطة للمستخدم الحالي

    DB-backed: one row per login (sid claim), mirroring the frontend shape.
    Tokens issued before session tracking have no sid/row; for those the
    current session is still reported (derived from the presented token)
    so the Security Center never shows an empty list to a logged-in user.
    """
    now = datetime.now(timezone.utc)
    current_claims = _token_claims(token) if token else {}
    current_sid = current_claims.get("sid")

    rows = (
        db.query(UserSession)
        .filter(UserSession.user_id == current_user.id, UserSession.revoked_at.is_(None))
        .order_by(UserSession.issued_at.desc())
        .all()
    )
    active = [r for r in rows if r.expires_at is None or _as_aware(r.expires_at) > now]

    def _iso(value) -> str | None:
        return _as_aware(value).isoformat() if value is not None else None

    result = [
        {
            "id": row.sid,
            "user_id": row.user_id,
            "username": current_user.username,
            "role": current_user.role,
            "is_current": bool(current_sid and row.sid == current_sid),
            "device_label": (row.user_agent or "Current Browser Session")[:255],
            "ip_address": row.ip_address,
            "created_at": _iso(row.issued_at),
            "last_seen_at": _iso(row.last_seen_at),
            "expires_at": _iso(row.expires_at),
        }
        for row in active
    ]
    if result:
        return result

    # Legacy token (pre-sid): fall back to describing the presented token.
    iat_ts = current_claims.get("iat")
    exp_ts = current_claims.get("exp")
    issued_at = (
        datetime.fromtimestamp(iat_ts, tz=timezone.utc)
        if iat_ts
        else now - timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    expires_at = (
        datetime.fromtimestamp(exp_ts, tz=timezone.utc)
        if exp_ts
        else now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    user_agent = request.headers.get("user-agent", "")
    return [
        {
            "id": f"access-{current_user.id}",
            "user_id": current_user.id,
            "username": current_user.username,
            "role": current_user.role,
            "is_current": True,
            "device_label": user_agent[:255] or "Current Browser Session",
            "ip_address": request.client.host if request.client else None,
            "created_at": issued_at.isoformat(),
            "last_seen_at": now.isoformat(),
            "expires_at": expires_at.isoformat(),
        }
    ]


def _as_aware(value):
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


@router.post("/sessions/revoke-all")
def revoke_all_sessions(
    request: Request,
    token: str | None = Depends(get_access_token),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Revoke every other session of the current user (keep this one)."""
    current_sid = _token_claims(token).get("sid") if token else None
    rows = (
        db.query(UserSession)
        .filter(UserSession.user_id == current_user.id, UserSession.revoked_at.is_(None))
        .all()
    )
    revoked = 0
    for row in rows:
        if current_sid and row.sid == current_sid:
            continue
        _revoke_session_row(db, row, "revoke_all")
        revoked += 1
    db.commit()
    audit_log(
        db, request, current_user,
        action="sessions_revoked_all",
        entity_type="auth",
        description={"revoked": revoked},
    )
    return {"revoked": revoked}


@router.delete("/sessions/{sid}")
def revoke_session(
    sid: str,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Revoke one session by sid: denylists both of its token jtis."""
    row = (
        db.query(UserSession)
        .filter(UserSession.sid == sid, UserSession.user_id == current_user.id)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="الجلسة غير موجودة")
    _revoke_session_row(db, row, "revoked_by_user")
    db.commit()
    audit_log(
        db, request, current_user,
        action="session_revoked",
        entity_type="auth",
        description={"sid": sid},
    )
    return {"revoked": sid}


@router.post(
    "/login",
    dependencies=[
        Depends(
            rate_limit(
                "auth_login",
                max_requests=settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
                window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
            )
        )
    ],
)
def login(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    form_data: OAuth2PasswordRequestForm = Depends(),
    totp_code: str | None = Form(None),
):
    # Phase 3: account lockout by username + IP.
    # The check is per-identifier so a single user can't lock out everyone.
    # The threshold comes from the owner's security policies (DB-backed);
    # fall back to the config default when the read fails.
    _sec = _security_settings(db)
    lockout = get_lockout(threshold=_sec.get("maxFailedLoginAttempts"))
    # Resolved through the proxy-trust policy rather than read straight off
    # `request.client`. Behind a reverse proxy the socket peer is the proxy
    # itself, so every visitor would share one "ip:" identity — and five failed
    # attempts by anyone would lock the entire salon out of its own system.
    ip = client_identifier(request)
    user_identifier = f"user:{form_data.username}"
    ip_identifier = f"ip:{ip}"

    for identifier in (user_identifier, ip_identifier):
        is_locked, retry_after = lockout.is_locked(identifier)
        if is_locked:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="تم قفل الحساب مؤقتاً بسبب محاولات فاشلة متكررة. حاول بعد "
                       f"{retry_after} ثانية.",
                headers={"Retry-After": str(retry_after)},
            )

    user = db.query(User).filter(User.username == form_data.username).first()
    if not user:
        # Constant-time-ish dummy verify to avoid leaking whether the user exists
        verify_password(form_data.password, dummy_hash())
        for identifier in (user_identifier, ip_identifier):
            lockout.record_failure(identifier)
        audit_log(
            db, request, None,
            action="login_failed",
            entity_type="auth",
            description={"username": form_data.username, "reason": "user_not_found"},
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="اسم المستخدم أو كلمة المرور غير صحيحة",
        )

    # Verifies, and upgrades the stored hash to Argon2id when it is a legacy
    # bcrypt one. Doing it here rather than in a batch migration means no
    # password reset is ever required and no plaintext is handled: the plaintext
    # is already in hand, and the account is upgraded the moment its owner signs
    # in. Accounts that never sign in keep their bcrypt hash, which is not a
    # risk worth a forced reset.
    verified, upgraded_hash = verify_and_maybe_rehash(
        form_data.password, user.hashed_password
    )
    if not verified:
        for identifier in (user_identifier, ip_identifier):
            lockout.record_failure(identifier)
        audit_log(
            db, request, user,
            action="login_failed",
            entity_type="auth",
            description={"username": form_data.username, "reason": "wrong_password"},
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="اسم المستخدم أو كلمة المرور غير صحيحة",
        )

    if not user.is_active:
        audit_log(
            db, request, user,
            action="login_failed",
            entity_type="auth",
            description={"username": form_data.username, "reason": "inactive"},
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="المستخدم غير نشط",
        )

    if upgraded_hash:
        # Written only after the password has been proven correct and the
        # account is known to be active, so a disabled account cannot be used
        # to rewrite its own credential.
        user.hashed_password = upgraded_hash
        db.commit()
        logger.info(
            "Upgraded credential hash to Argon2id for user_id=%s", user.id
        )

    # First successful sign-in. Stamped before the 2FA decision, because the
    # grace period is measured from this moment and not from `created_at`; an
    # account seeded months ago gets its full window starting now rather than
    # being blocked on the login that first proves the account is real.
    if getattr(user, "first_login_at", None) is None:
        user.first_login_at = datetime.now(timezone.utc)
        db.commit()

    # Mandatory 2FA for privileged roles.
    #
    # This runs *after* the password is proven and *after* the active check, and
    # before any token is minted. Ordering matters in both directions: it must
    # not tell an anonymous caller whether a privileged account exists, and it
    # must not upgrade a disabled account's session on the way past.
    enforcement = totp_enforcement.decide(
        role=user.role,
        totp_enabled=bool(getattr(user, "totp_enabled", False)),
        first_login_at=getattr(user, "first_login_at", None),
        created_at=getattr(user, "created_at", None),
    )
    if enforcement.blocks_full_session:
        logger.warning(
            "Blocking full session for user_id=%s role=%s: 2FA enrolment required (%s)",
            user.id, user.role, enforcement.reason,
        )
        audit_log(
            db, request, user,
            action="login_2fa_enrollment_blocked",
            entity_type="auth",
            description={
                "username": user.username,
                "role": user.role,
                "reason": enforcement.reason,
            },
        )
        # A correctly signed token that opens nothing except the two enrolment
        # endpoints. The account is not locked out: the user can complete setup
        # and sign in again with a full session.
        restricted = create_access_token(
            user.username,
            extra_claims={
                "scope": totp_enforcement.ENROLLMENT_SCOPE,
                "ver": token_version_of(user),
            },
        )
        # The restricted session rides the cookie too: the browser app must be
        # able to reach the enrolment endpoints without ever storing a token.
        issue_session_cookies(
            response,
            request,
            access_token=restricted,
            access_max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )
        return {
            "access_token": restricted,
            "token_type": "bearer",
            "2fa_enrollment_required": True,
            "2fa_reason": enforcement.reason,
            "user": {"id": user.id, "username": user.username, "role": user.role},
        }

    # Phase 3 (2FA/TOTP): users with totp_enabled must present a valid code.
    # Machine-readable signal via X-2FA-Required header (detail stays a string).
    if getattr(user, "totp_enabled", False):
        if not totp_code:
            audit_log(
                db, request, user,
                action="login_failed",
                entity_type="auth",
                description={"username": form_data.username, "reason": "totp_missing"},
            )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="رمز التحقق مطلوب",
                headers={"X-2FA-Required": "totp"},
            )
        try:
            secret = _resolve_totp_secret(user)
        except TotpSecretUnavailable:
            # SECRET_KEY was rotated: the stored seed is unreadable. Fail closed
            # but log it separately so this is not mistaken for a wrong code.
            audit_log(
                db, request, user,
                action="login_failed",
                entity_type="auth",
                description={"username": form_data.username, "reason": "totp_secret_undecryptable"},
            )
            secret = None
        try:
            totp_ok = bool(
                secret
                and pyotp.TOTP(secret).verify(totp_code.strip(), valid_window=1)
            )
        except Exception:
            totp_ok = False
        if not totp_ok:
            for identifier in (user_identifier, ip_identifier):
                lockout.record_failure(identifier)
            audit_log(
                db, request, user,
                action="login_failed",
                entity_type="auth",
                description={"username": form_data.username, "reason": "totp_invalid"},
            )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="رمز التحقق غير صحيح",
                headers={"X-2FA-Required": "totp"},
            )

    # Success: reset failure counters
    for identifier in (user_identifier, ip_identifier):
        lockout.record_success(identifier)
    audit_log(
        db, request, user,
        action="login_success",
        entity_type="auth",
        description={"username": form_data.username},
    )

    session_payload = _issue_full_session(db, user, request)
    _attach_session_cookies(response, request, session_payload)

    profile_image_url = user.profile_image_url
    if not profile_image_url and user.employee:
        profile_image_url = user.employee.profile_image_url

    return {
        **session_payload,
        # Set only for a privileged account still inside its grace period. The
        # session is fully usable; this is the client being told to prompt before
        # the prompt becomes a block. Null for everyone else, so the frontend
        # can test it directly instead of inferring it from the role.
        "2fa_enrollment_due": (
            enforcement.deadline.isoformat() if enforcement.should_prompt_enrollment else None
        ),
        "user": {
            "id": user.id,
            "username": user.username,
            "full_name": user.full_name,
            "email": user.email,
            "role": user.role,
            "barber_id": user.employee_id,
            "is_active": user.is_active,
            "profile_image_url": profile_image_url,
            "display_name": user.display_name,
            "bio_ar": user.bio_ar,
            "permissions": user.permissions,
        },
    }
