"""Record appointment status transitions for the audit trail.

One helper used by the status endpoint so the history row, the
`checked_in_at` stamp (arrival) and the `started_at` stamp (service start)
are always written together with the status change itself, in the same
transaction the caller commits.
"""

from sqlalchemy.orm import Session

from app.core.clock import utc_now_naive
from app.models.appointment import Appointment
from app.models.appointment_status_history import AppointmentStatusHistory


def record_status_change(
    db: Session,
    appointment: Appointment,
    from_status: str | None,
    to_status: str,
    changed_by_user_id: int | None,
    source: str = "reception_board",
    reason: str | None = None,
) -> AppointmentStatusHistory | None:
    """Append the history row and stamp arrival/service-start times.

    Returns None when the status did not actually change, so no-op moves
    (e.g. undoing to the same value) do not pollute the trail.
    """
    if (from_status or "") == to_status:
        return None

    # Naive UTC, the storage convention of every other timestamp writer
    # (`utc_now_naive`). Mixing an aware value in here broke naive-vs-aware
    # comparisons on SQLite and shifted the salon's wall clock on read.
    now = utc_now_naive()
    if to_status == "waiting" and appointment.checked_in_at is None:
        appointment.checked_in_at = now
    if to_status == "in_progress" and appointment.started_at is None:
        appointment.started_at = now

    entry = AppointmentStatusHistory(
        appointment_id=appointment.id,
        from_status=from_status,
        to_status=to_status,
        changed_by_user_id=changed_by_user_id,
        source=source,
        reason=reason,
    )
    db.add(entry)
    return entry
