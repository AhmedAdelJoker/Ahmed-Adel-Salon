from fastapi import Cookie, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt.exceptions import PyJWTError as JWTError
from sqlalchemy.orm import Session

from app.core.auth_cookies import ACCESS_COOKIE
from app.core.roles import normalize_role
from app.core.security import decode_token, is_jti_revoked, token_version_of
from app.core.totp_enforcement import ENROLLMENT_SCOPE
from app.db.session import get_db
from app.models.user import User

# The staff API accepts two transports for the same token: an Authorization
# header (API clients, tests, the Electron file:// shell) and the httpOnly
# session cookie the browser app runs on. `auto_error=False` so the cookie can
# be tried when the header is absent; the 401 is raised by the dependency that
# actually requires a token.
bearer_scheme = HTTPBearer(auto_error=False)


def get_access_token(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    access_cookie: str | None = Cookie(default=None, alias=ACCESS_COOKIE),
) -> str | None:
    """The caller's access token, header first, cookie second.

    Header wins when both are present: an API client that sends an explicit
    token must be authenticated as that token, not as whatever session cookie
    its HTTP client happens to carry.
    """
    if credentials is not None and credentials.credentials:
        return credentials.credentials
    return access_cookie


def _require_access_token(token: str | None = Depends(get_access_token)) -> str:
    if not token:
        raise _credentials_exception()
    return token



def _credentials_exception() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="تعذر التحقق من بيانات الدخول",
        headers={"WWW-Authenticate": "Bearer"},
    )


def authenticate_access_token(db: Session, token: str) -> User:
    try:
        payload = decode_token(token, expected_type="access")
    except JWTError:
        raise _credentials_exception()

    username = payload.get("sub")
    if not username:
        raise _credentials_exception()
    if is_jti_revoked(db, payload.get("jti")):
        raise _credentials_exception()

    user = db.query(User).filter(User.username == username).first()
    if user is None:
        raise _credentials_exception()

    # An enrolment-only token is a valid, correctly signed, unexpired token that
    # must not open anything. Rejecting it here rather than in each endpoint is
    # the point: the scope is checked once, in the single place every staff route
    # passes through, so a new endpoint added later is covered by default instead
    # of needing to remember.
    #
    # This is the difference between "2FA is required" and "2FA is requested".
    # A check placed in the frontend, or in a list of endpoints that remember to
    # call it, is bypassed by the next endpoint somebody adds.
    if payload.get("scope") == ENROLLMENT_SCOPE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Finish setting up two-factor authentication to continue.",
            headers={
                "X-2FA-Enrollment-Required": "true",
                "WWW-Authenticate": "Bearer",
            },
        )

    try:
        token_version = int(payload.get("ver", 0) or 0)
    except (TypeError, ValueError):
        token_version = 0
    if token_version != token_version_of(user):
        raise _credentials_exception()

    user.role = normalize_role(user.role)
    return user


def get_current_user(
    db: Session = Depends(get_db),
    token: str = Depends(_require_access_token),
) -> User:
    return authenticate_access_token(db, token)


def get_current_user_optional(
    db: Session = Depends(get_db),
    token: str | None = Depends(get_access_token),
) -> User | None:
    """Resolve the caller if a valid token is present, else ``None``.

    For endpoints that must stay reachable precisely when things are broken --
    client-error telemetry, for instance. The browser can lose its session
    *because* the app crashed, so requiring a token there would suppress the
    report in the exact case it exists to capture.

    A malformed or revoked token resolves to ``None`` rather than raising: an
    invalid credential is indistinguishable from no credential here, and neither
    grants anything. The dependency is still declared, so the authorization
    audit classifies the route as authenticated rather than unprotected.
    """
    if not token:
        return None
    try:
        return authenticate_access_token(db, token)
    except HTTPException:
        return None


def get_current_active_user(
    current_user: User = Depends(get_current_user),
) -> User:
    if not current_user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="المستخدم غير نشط",
        )
    return current_user


def get_current_enrollment_user(
    db: Session = Depends(get_db),
    token: str = Depends(_require_access_token),
) -> User:
    """The one dependency that accepts an enrolment-only token.

    Deliberately *only* that token, so an attacker holding a stolen `owner`
    password cannot use the enrolment endpoints to reach anything -- but the
    legitimate owner, whose grace period expired, can still finish setup and get
    back in.
    """
    try:
        payload = decode_token(token, expected_type="access")
    except JWTError:
        raise _credentials_exception()

    if payload.get("scope") != ENROLLMENT_SCOPE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This endpoint is only available during two-factor setup.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    username = payload.get("sub")
    if not username:
        raise _credentials_exception()
    if is_jti_revoked(db, payload.get("jti")):
        raise _credentials_exception()

    user = db.query(User).filter(User.username == username).first()
    if user is None or not user.is_active:
        raise _credentials_exception()
    return user


def get_current_user_or_enrolling(
    db: Session = Depends(get_db),
    token: str = Depends(_require_access_token),
) -> User:
    """Accepts a full session *or* an enrolment-only token.

    For `/2fa/setup` and `/2fa/enable` only. Both flows must reach these two
    endpoints: a privileged user enrolling early has a normal session, and the
    same user blocked by an expired grace period has the restricted one. Refusing
    either would make one of those two paths impossible.

    The security of this rests on `authenticate_access_token` rejecting the
    restricted scope everywhere else -- one check, in the single choke point
    every other route passes through. It is why these two endpoints are the only
    ones that bypass the normal dependency: a wider exception here would be a
    hole with a very small hole in it.
    """
    try:
        payload = decode_token(token, expected_type="access")
    except JWTError:
        raise _credentials_exception()

    if payload.get("scope") != ENROLLMENT_SCOPE:
        # Not restricted, so the normal path applies, scope rejection included.
        return authenticate_access_token(db, token)

    username = payload.get("sub")
    if not username:
        raise _credentials_exception()
    if is_jti_revoked(db, payload.get("jti")):
        raise _credentials_exception()

    user = db.query(User).filter(User.username == username).first()
    if user is None or not user.is_active:
        raise _credentials_exception()
    return user
