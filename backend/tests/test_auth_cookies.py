"""Cookie session transport and CSRF for the browser app.

The web UI must never hold a JWT in localStorage: the session lives in
httpOnly cookies, mutations echo the double-submit CSRF header, and the
Bearer header keeps working for API clients, tests and the Electron shell.
"""

from app.core.auth_cookies import (
    ACCESS_COOKIE,
    CSRF_COOKIE,
    CSRF_HEADER,
    REFRESH_COOKIE,
)
from tests.helpers import login, make_user


def _set_cookie_headers(response) -> dict[str, str]:
    """Map cookie name -> raw Set-Cookie header of the last occurrence."""
    headers: dict[str, str] = {}
    for raw in response.headers.get_list("set-cookie"):
        headers[raw.split("=", 1)[0]] = raw
    return headers


def _login(client, db_session, username="cashier1", password="Cashier123"):
    user = make_user(db_session, username=username, password=password)
    response = login(client, username, password)
    assert response.status_code == 200, response.text
    return user, response


# ---------------------------------------------------------------------------
# Cookies are issued, and are actually httpOnly where it matters
# ---------------------------------------------------------------------------


def test_login_sets_session_cookies(client, db_session):
    _, response = _login(client, db_session)
    cookies = _set_cookie_headers(response)

    assert {ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE} <= set(cookies)
    assert "HttpOnly" in cookies[ACCESS_COOKIE]
    assert "HttpOnly" in cookies[REFRESH_COOKIE]
    # The CSRF nonce must be readable by our own JS to be echoed back.
    assert "HttpOnly" not in cookies[CSRF_COOKIE]
    assert "samesite=lax" in cookies[ACCESS_COOKIE].lower()
    # Refresh token is scoped to the auth endpoints only.
    assert "Path=/api/v1/auth" in cookies[REFRESH_COOKIE]


# ---------------------------------------------------------------------------
# Cookie authentication
# ---------------------------------------------------------------------------


def test_session_cookie_authenticates_without_authorization_header(client, db_session):
    _login(client, db_session)

    response = client.get("/api/v1/auth/me")

    assert response.status_code == 200, response.text


def test_bearer_header_still_authenticates(client, db_session):
    _, login_response = _login(client, db_session)
    token = login_response.json()["access_token"]
    client.cookies.clear()

    response = client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}
    )

    assert response.status_code == 200, response.text


def test_refresh_uses_cookie_when_body_is_empty(client, db_session):
    _login(client, db_session)
    old_refresh = client.cookies.get(REFRESH_COOKIE)

    response = client.post(
        "/api/v1/auth/refresh", headers={CSRF_HEADER: client.cookies.get(CSRF_COOKIE)}
    )

    assert response.status_code == 200, response.text
    assert client.cookies.get(REFRESH_COOKIE) != old_refresh
    # Rotation stays single-use through the cookie path too.
    reuse = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": old_refresh},
        headers={CSRF_HEADER: client.cookies.get(CSRF_COOKIE)},
    )
    assert reuse.status_code == 401


def test_refresh_with_cookie_requires_csrf(client, db_session):
    _login(client, db_session)

    response = client.post("/api/v1/auth/refresh")

    assert response.status_code == 403


def test_logout_expires_cookies_and_ends_session(client, db_session):
    _login(client, db_session)

    response = client.post(
        "/api/v1/auth/logout", headers={CSRF_HEADER: client.cookies.get(CSRF_COOKIE)}
    )

    assert response.status_code == 200, response.text
    cookies = _set_cookie_headers(response)
    for name in (ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE):
        assert name in cookies
        assert "Max-Age=0" in cookies[name]

    assert client.get("/api/v1/auth/me").status_code == 401


# ---------------------------------------------------------------------------
# CSRF (double submit)
# ---------------------------------------------------------------------------


def test_cookie_mutation_without_csrf_is_rejected(client, db_session):
    _login(client, db_session)

    response = client.post("/api/v1/auth/logout")

    assert response.status_code == 403


def test_cookie_mutation_with_csrf_header_passes(client, db_session):
    _login(client, db_session)

    response = client.post(
        "/api/v1/auth/logout", headers={CSRF_HEADER: client.cookies.get(CSRF_COOKIE)}
    )

    assert response.status_code == 200, response.text


def test_bearer_mutation_needs_no_csrf(client, db_session):
    _, login_response = _login(client, db_session)
    token = login_response.json()["access_token"]
    client.cookies.clear()

    response = client.post(
        "/api/v1/auth/logout",
        json={},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200, response.text


def test_stale_cookie_does_not_block_login(client, db_session):
    make_user(db_session)
    client.cookies.set(ACCESS_COOKIE, "stale-token")

    response = login(client, "cashier1", "Cashier123")

    assert response.status_code == 200, response.text


# ---------------------------------------------------------------------------
# WebSocket handshake
# ---------------------------------------------------------------------------


def test_websocket_accepts_cookie_session(client, db_session):
    user, _ = _login(client, db_session)

    with client.websocket_connect(f"/api/v1/notifications/ws/{user.id}") as ws:
        ws.send_text("ping")
