"""Payroll realtime events.

Every payroll mutation that changes what the owner sees — pay (single and
bulk), calculate, audit, edit, cancel, advance create/delete, period
lock/unlock — publishes one event on the shared realtime bus
(`app.services.websocket.manager`). The frontend's existing socket
(`SocketContext`) maps `payroll_*` types to the payroll query keys, so every
open payroll screen refetches immediately instead of waiting for the 30s
sweep.

The publish is deliberately defensive: realtime must never break a money
movement. `manager.publish` can raise when no event loop is bound yet
(startup ordering) — that is logged and swallowed here, *after* the caller
has committed, so a dropped event can never roll back a payment.
"""

import logging

from app.services.websocket import manager

logger = logging.getLogger(__name__)


def publish_payroll_event(
    event_type: str,
    *,
    year: int | None = None,
    month: int | None = None,
    record_id: int | None = None,
    actor_id: int | None = None,
    **extra,
) -> None:
    """Broadcasts one payroll event. Safe to call from sync endpoints."""
    message = {
        "type": event_type,
        "event": event_type,
        "periodYear": year,
        "periodMonth": month,
        "payrollId": record_id,
        "actorId": actor_id,
        "message": "تحديث في الرواتب",
        **extra,
    }
    try:
        manager.publish(message)
    except Exception:
        logger.warning("Payroll realtime publish failed (%s)", event_type, exc_info=True)
