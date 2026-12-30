"""Appointment realtime events.

Split from the appointments router: publishing is fire-and-forget by design
(a committed write must never fail because a broadcast did).
"""
from app.services.websocket import manager
import logging

logger = logging.getLogger(__name__)


def publish_appointment_event(event: str, appointment_id: int, **extra) -> None:
    """Sync publish for `def` endpoints (worker thread, no running loop).

    Mirrors invoices.py: the write is already committed, so a realtime
    failure must not turn a successful booking into a 500 the cashier
    retries. It is logged instead of silently swallowed.
    """
    try:
        manager.publish({"event": event, "appointment_id": appointment_id, **extra})
    except Exception:  # noqa: BLE001 - a failed broadcast must not fail the write
        logger.warning(
            "appointment realtime event %s for %s could not be published",
            event,
            appointment_id,
            exc_info=True,
        )


async def broadcast_appointment_event(event: str, appointment_id: int, **extra) -> None:
    """Async counterpart of `publish_appointment_event` for `async def`
    handlers, matching how the status endpoint broadcast before."""
    try:
        await manager.broadcast({"event": event, "appointment_id": appointment_id, **extra})
    except Exception:  # noqa: BLE001 - a failed broadcast must not fail the write
        logger.warning(
            "appointment realtime event %s for %s could not be broadcast",
            event,
            appointment_id,
            exc_info=True,
        )
