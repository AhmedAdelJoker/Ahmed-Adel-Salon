"""The appointment status vocabulary, and the one question the scheduler asks it.

Two modules used to carry their own copy of "which appointments count as busy",
both written as an allow-list of the three states a booking passes through on
its way in:

    ACTIVE_BOOKING_STATUSES = ("pending", "confirmed", "waiting")

The lifecycle is not three states. `booking_pos_bridge` moves a booking through
`in-service` and then `ready_for_payment` before it is `completed`, and an
appointment sitting in either of those two is the barber *currently cutting
someone's hair*. Read against the allow-list, that appointment was invisible:
the public site offered the slot it occupies, and the workstation's own
conflict checks accepted a second booking over it. A deny-list of the states
that *release* the chair cannot make that mistake, because a new status is
busy by default rather than free by default.

The same predicate is what the partial unique index on `appointments` is built
from, so the query and the constraint cannot drift into disagreeing about which
rows they cover.
"""

from __future__ import annotations

#: Statuses in which the appointment no longer occupies the barber's time.
RELEASED_BOOKING_STATUSES: tuple[str, ...] = (
    "cancelled",
    "auto_cancelled",
    "no_show",
)


def holds_barber_time():
    """SQLAlchemy clause matching every appointment that still owns its slot."""
    from app.models.appointment import Appointment

    return Appointment.status.notin_(RELEASED_BOOKING_STATUSES)


# --- Transition permissions (P2-10) -------------------------------------------
# Canonical status groups for the permission matrix below. Inputs must be
# canonical already (endpoints fold synonyms via `_canonical_status` first).
_ACTIVE_SERVICE_STATUSES = frozenset({"in_progress", "ready_for_payment"})
_EARLY_STATUSES = frozenset({"pending", "confirmed", "waiting"})
_ELEVATED_ROLES = frozenset({"owner", "manager", "admin"})


def transition_permission_denied(role: str | None, old_status: str, new_status: str) -> bool:
    """Whether `role` may not move an appointment `old_status -> new_status`.

    Granularity (routine desk work stays open; destructive or financial
    shortcuts need an elevated role):

    * Aborting a service already under way (-> cancelled/no_show from
      in_progress/ready_for_payment) is a manager decision.
    * Reactivating a released booking is a desk correction — a barber may
      not resurrect their own cancelled slot; cashier/manager may.
    * Closing straight to `done` from an early state skips the service
      entirely (payment completion belongs to the invoice paths) —
      manager only. `completed` (service finished, awaiting payment)
      remains open to the desk and the barber.

    Everything else keeps the previous rules (any staff; barbers scoped to
    their own chair by the endpoints).
    """
    from app.core.roles import normalize_role

    normalized_role = normalize_role(role)
    elevated = normalized_role in _ELEVATED_ROLES
    old = (old_status or "").strip().lower()
    new = (new_status or "").strip().lower()

    if old in _ACTIVE_SERVICE_STATUSES and new in RELEASED_BOOKING_STATUSES:
        return not elevated
    if old in RELEASED_BOOKING_STATUSES and new not in RELEASED_BOOKING_STATUSES:
        return normalized_role == "barber"
    if old in _EARLY_STATUSES and new == "done":
        return not elevated
    return False


def bump_appointment_version(appointment) -> None:
    """Advance the optimistic-locking counter after a mutation.

    Every writer of an appointment row (staff endpoints, POS bridge,
    invoicing, expiry sweep, public flows) calls this next to its change
    so the version clients read stays truthful. Enforcement lives in the
    staff endpoints (`_ensure_appointment_version` in appointments.py).
    """
    appointment.version = int(getattr(appointment, "version", 1) or 1) + 1
