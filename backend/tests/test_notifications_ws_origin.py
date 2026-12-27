"""Origin gate for the notifications WebSocket handshake.

The browser app talks to the backend through the Vite dev proxy, which
forwards the page's Origin on the WS upgrade. Vite auto-increments to :5174
when :5173 is already busy — how the salon dev machine actually runs — so
:5174 must pass `_origin_allowed` alongside :5173/:3000, while unknown
origins keep being rejected with close code 4403.
"""

import pytest
from starlette.websockets import WebSocketDisconnect

from app.api.v1.endpoints.notifications import _origin_allowed
from app.core.config import settings
from tests.helpers import login, make_user


class _StubWebSocket:
    """Minimal stand-in: `_origin_allowed` only reads `.headers`."""

    def __init__(self, origin: str | None = None):
        self.headers = {} if origin is None else {"origin": origin}


@pytest.fixture(autouse=True)
def _pin_configured_origins(monkeypatch):
    # Settings reads the developer's `.env`, so pin the configured origins:
    # every expectation below then depends only on the hardcoded dev set,
    # never on whatever this machine's environment happens to declare.
    monkeypatch.setattr(
        settings, "BACKEND_CORS_ORIGINS", ["https://configured.example.com"]
    )


# ---------------------------------------------------------------------------
# Unit level: the origin gate itself
# ---------------------------------------------------------------------------


def test_vite_fallback_port_5174_is_allowed():
    # :5174 is Vite's automatic fallback when :5173 is occupied; the Vite
    # proxy forwards that Origin on the WS handshake, so it must be allowed
    # even though it is not in BACKEND_CORS_ORIGINS.
    assert _origin_allowed(_StubWebSocket("http://localhost:5174")) is True
    assert _origin_allowed(_StubWebSocket("http://127.0.0.1:5174")) is True
    # Trailing slashes are normalised away by the gate.
    assert _origin_allowed(_StubWebSocket("http://localhost:5174/")) is True


def test_existing_dev_origins_still_allowed():
    for origin in (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ):
        assert _origin_allowed(_StubWebSocket(origin)) is True


def test_configured_origin_is_allowed():
    assert _origin_allowed(_StubWebSocket("https://configured.example.com")) is True


def test_unknown_origin_is_rejected():
    assert _origin_allowed(_StubWebSocket("http://evil.example.com")) is False


@pytest.mark.parametrize(
    "origin",
    [
        None,  # no Origin header at all (API clients, same-origin tools)
        "null",  # sandboxed iframes and some privacy browsers
        "file:///C:/salon/index.html",  # the Electron shell
    ],
)
def test_missing_null_or_file_origin_is_allowed(origin):
    assert _origin_allowed(_StubWebSocket(origin)) is True


# ---------------------------------------------------------------------------
# Endpoint level: the real handshake through the app
# ---------------------------------------------------------------------------


def test_ws_handshake_accepted_with_5174_origin_and_token(client, db_session):
    user = make_user(db_session, username="wsorigin5174", role="cashier")
    access = login(client, "wsorigin5174", "Cashier123").json()["access_token"]

    with client.websocket_connect(
        f"/api/v1/notifications/ws/{user.id}",
        subprotocols=["access-token", access],
        headers={"Origin": "http://localhost:5174"},
    ) as ws:
        assert ws.accepted_subprotocol == "access-token"
        ws.send_text("ping")


def test_ws_handshake_accepted_with_5173_origin_and_token(client, db_session):
    # No regression on the port the project rules document.
    user = make_user(db_session, username="wsorigin5173", role="cashier")
    access = login(client, "wsorigin5173", "Cashier123").json()["access_token"]

    with client.websocket_connect(
        f"/api/v1/notifications/ws/{user.id}",
        subprotocols=["access-token", access],
        headers={"Origin": "http://localhost:5173"},
    ) as ws:
        ws.send_text("ping")


def test_ws_handshake_rejected_without_token_on_5174_origin(client, db_session):
    # 4401 (not 4403) proves the origin gate passed first, and that the
    # missing token was what the handshake was then rejected for.
    user = make_user(db_session, username="wsnotoken5174", role="cashier")

    with pytest.raises(WebSocketDisconnect) as excinfo:
        with client.websocket_connect(
            f"/api/v1/notifications/ws/{user.id}",
            headers={"Origin": "http://127.0.0.1:5174"},
        ):
            pass
    assert excinfo.value.code == 4401


def test_ws_handshake_rejected_for_unknown_origin(client, db_session):
    user = make_user(db_session, username="wseviloc", role="cashier")
    access = login(client, "wseviloc", "Cashier123").json()["access_token"]

    with pytest.raises(WebSocketDisconnect) as excinfo:
        with client.websocket_connect(
            f"/api/v1/notifications/ws/{user.id}",
            subprotocols=["access-token", access],
            headers={"Origin": "http://evil.example.com"},
        ):
            pass
    assert excinfo.value.code == 4403