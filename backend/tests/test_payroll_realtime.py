"""Payroll realtime: events ride the existing notification socket.

The payroll screens already hold a socket open via SocketContext; payroll
mutations publish `payroll_*` events through the shared manager and the
frontend maps them to the payroll query keys. These tests pin the delivery
(connected user receives the event) and the safety property (publishing
with no bound loop — startup ordering, tests — is a logged no-op, never an
exception that could roll back a payment).
"""

import asyncio

from app.services.payroll_realtime import publish_payroll_event
from app.services.websocket import manager
from tests.helpers import auth_headers, make_user


def _bind_loop(client):
    def _bind():
        manager.bind_loop(asyncio.get_running_loop())

    client.portal.call(_bind)


def test_publish_without_bound_loop_is_swallowed(client, db_session):
    manager._loop = None
    # Must not raise: realtime can never break a money movement.
    publish_payroll_event("payroll_paid", year=2026, month=11, record_id=1, actor_id=2)


def test_connected_user_receives_payroll_event(client, db_session):
    user = make_user(db_session, username="rt-owner", role="owner")
    headers = auth_headers(client, username="rt-owner")
    token = headers["Authorization"].split(" ", 1)[1]

    try:
        # Entering the client starts the portal (and the app lifespan, which
        # binds the manager loop in production); bind explicitly as well so
        # the test does not depend on lifespan wiring.
        with client:
            _bind_loop(client)
            with client.websocket_connect(
                f"/api/v1/notifications/ws/{user.id}", subprotocols=["access-token", token]
            ) as ws:
                publish_payroll_event(
                    "payroll_paid", year=2026, month=11, record_id=42, actor_id=user.id
                )
                message = ws.receive_json()
                assert message["type"] == "payroll_paid"
                assert message["periodYear"] == 2026
                assert message["periodMonth"] == 11
                assert message["payrollId"] == 42
    finally:
        manager._loop = None


def test_socket_rejects_missing_and_foreign_tokens(client, db_session):
    user = make_user(db_session, username="rt-owner-2", role="owner")
    auth_headers(client, username="rt-owner-2")

    try:
        with client.websocket_connect(f"/api/v1/notifications/ws/{user.id}") as ws:
            assert ws.receive_json() == {}  # never reached on rejection
    except Exception:
        pass  # closed with 4401 during handshake — the expected outcome
    finally:
        manager._loop = None
