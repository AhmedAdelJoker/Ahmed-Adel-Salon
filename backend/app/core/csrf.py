"""CSRF defence for cookie-authenticated requests (double-submit).

Why this exists
---------------
Once the session travels in a cookie, the browser attaches it to requests a
hostile page causes, not just the ones our SPA makes. SameSite=Lax already
stops cookies on cross-site POSTs, but it is one attribute in one browser's
interpretation and it does nothing against same-site attackers (a sibling
subdomain, a compromised page on the same origin). The header check is the
second, independent lock.

The rule
--------
A mutating request (anything but GET/HEAD/OPTIONS/TRACE) under the staff API is
rejected with 403 when it is authenticated *by cookie* (no Authorization
header, an access or refresh cookie present) and does not echo the CSRF cookie
in ``X-CSRF-Token``.

Deliberately exempt:

* **Bearer requests.** They carry no ambient credential, so there is nothing
  to forge -- API clients and the Electron shell keep working untouched.
* **Requests without auth cookies.** Login and the public endpoints have no
  session yet to protect; requiring a nonce there would just lock people out
  of the door they are trying to open.
* **``/auth/login``.** Exempt even with stale cookies present: a leftover
  cookie from a previous session must never make logging in impossible.
"""

from __future__ import annotations

import hmac

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.auth_cookies import (
    ACCESS_COOKIE,
    CSRF_COOKIE,
    CSRF_HEADER,
    REFRESH_COOKIE,
)
from app.core.config import settings

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS", "TRACE"})
_LOGIN_PATH_SUFFIX = "/auth/login"


class CsrfCookieMiddleware:
    """ASGI middleware; no body buffering, so uploads and streams are safe."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request = Request(scope)
        if (
            request.method in _SAFE_METHODS
            or not scope.get("path", "").startswith(settings.API_V1_STR)
            or scope.get("path", "").rstrip("/").endswith(_LOGIN_PATH_SUFFIX)
            # An explicit Bearer token is not ambient: nothing to forge.
            or "authorization" in request.headers
        ):
            await self.app(scope, receive, send)
            return

        cookies = request.cookies
        if ACCESS_COOKIE not in cookies and REFRESH_COOKIE not in cookies:
            await self.app(scope, receive, send)
            return

        expected = cookies.get(CSRF_COOKIE)
        supplied = request.headers.get(CSRF_HEADER)
        if expected and supplied and hmac.compare_digest(expected, supplied):
            await self.app(scope, receive, send)
            return

        response = JSONResponse(
            status_code=403,
            content={
                "detail": "طلب غير موثوق: رمز الحماية من CSRF مفقود أو غير صالح. أعد تحميل الصفحة وحاول مجددًا."
            },
        )
        await response(scope, receive, send)
