"""Session transport for staff authentication.

Two transports, one authority:

* **httpOnly cookies** for the browser app. JavaScript can never read the
  access or refresh token, so an XSS payload cannot exfiltrate a session that
  survives the tab. This is the default the web UI uses.
* **Authorization: Bearer** for API clients, the test suite, and the Electron
  shell loaded from ``file://`` -- a cross-site context where SameSite=Lax
  cookies are not sent on subresource requests, so the desktop build keeps the
  legacy header transport until it grows its own secure storage.

The cookie is only a transport. Every token is still validated exactly like a
Bearer one (signature, type, jti denylist, token version, 2FA scope), so the
two paths cannot drift apart in what they authorise.

CSRF is the price of cookie auth: a cookie is attached by the browser
automatically, including to requests a hostile page triggers. The defence is
the double-submit pair below -- ``salonpro_csrf`` is readable by our own
JavaScript, echoed in ``X-CSRF-Token``, and compared server-side (see
``app.core.csrf``). A cross-site attacker can make the browser *send* the
cookie but cannot *read* it to fill the header.
"""

from __future__ import annotations

import secrets

from fastapi import Request, Response

from app.core.config import settings

ACCESS_COOKIE = "salonpro_access"
REFRESH_COOKIE = "salonpro_refresh"
CSRF_COOKIE = "salonpro_csrf"
CSRF_HEADER = "X-CSRF-Token"

# The refresh token is only ever presented to the auth endpoints, so its
# cookie is scoped there: a leaked request log from an unrelated endpoint
# cannot carry it.
REFRESH_COOKIE_PATH = "/api/v1/auth"

ACCESS_COOKIE_PATH = "/"
CSRF_COOKIE_PATH = "/"

# SameSite=Lax: same-site subresource requests (the SPA, the WebSocket
# handshake, the Vite proxy) carry the cookie, while cross-site POSTs do not.
# Strict would also break returning to the app from an external link.
_COOKIE_SAMESITE = "lax"


def request_is_secure(request: Request) -> bool:
    """Whether the ``Secure`` attribute may be set on this response.

    A ``Secure`` cookie on a plain-http origin is silently dropped by the
    browser, so this must follow the actual scheme -- including the one a
    reverse proxy terminated TLS on -- and not just the environment name.
    """
    if request.url.scheme == "https":
        return True
    forwarded = request.headers.get("x-forwarded-proto", "")
    if forwarded.split(",")[0].strip().lower() == "https":
        return True
    return settings.ENVIRONMENT == "production"


def issue_session_cookies(
    response: Response,
    request: Request,
    *,
    access_token: str,
    refresh_token: str | None = None,
    access_max_age: int | None = None,
) -> str:
    """Attach the session (and a fresh CSRF nonce) to ``response``.

    Called on login, on refresh rotation and on 2FA enrolment completion --
    every moment a new token pair is minted. The CSRF value is regenerated
    with each pair so it ages exactly like the session it protects.

    Returns the CSRF value (the client reads it from its cookie; tests use
    the return value).
    """
    secure = request_is_secure(request)
    csrf_token = secrets.token_urlsafe(32)
    refresh_max_age = settings.REFRESH_TOKEN_EXPIRE_MINUTES * 60

    response.set_cookie(
        ACCESS_COOKIE,
        access_token,
        max_age=access_max_age,
        httponly=True,
        samesite=_COOKIE_SAMESITE,
        secure=secure,
        path=ACCESS_COOKIE_PATH,
    )
    if refresh_token:
        response.set_cookie(
            REFRESH_COOKIE,
            refresh_token,
            max_age=refresh_max_age,
            httponly=True,
            samesite=_COOKIE_SAMESITE,
            secure=secure,
            path=REFRESH_COOKIE_PATH,
        )
    response.set_cookie(
        CSRF_COOKIE,
        csrf_token,
        max_age=refresh_max_age,
        httponly=False,  # must be readable by the SPA to echo it back
        samesite=_COOKIE_SAMESITE,
        secure=secure,
        path=CSRF_COOKIE_PATH,
    )
    return csrf_token


def clear_session_cookies(response: Response) -> None:
    """Expire all three cookies.

    Paths must match the ones they were set with, or the browser keeps the
    original cookie and logout silently leaves the session alive.
    """
    response.delete_cookie(ACCESS_COOKIE, path=ACCESS_COOKIE_PATH)
    response.delete_cookie(REFRESH_COOKIE, path=REFRESH_COOKIE_PATH)
    response.delete_cookie(CSRF_COOKIE, path=CSRF_COOKIE_PATH)
