"""Appointment status vocabulary and transition rules.

Split out of the appointments router: canonicalisation, the transition table
and the permission gate are shared by every appointment writer (status PATCH,
generic PATCH, delete, barber-board flows), so they belong in the domain layer
rather than beside 20 routes.
"""
from fastapi import HTTPException

from app.core.booking_status import (
    RELEASED_BOOKING_STATUSES,
    transition_permission_denied,
)
from app.core.clock import salon_now
from app.core.errors import http_error
from app.models.user import User

APPOINTMENT_STATUSES = {
    "pending",
    "confirmed",
    "waiting",
    "in-service",
    "in_service",
    "in-progress",
    "in_progress",
    "ready_for_payment",
    "ready_for_pos",
    "completed",
    "done",
    "checked_out",
    "paid",
    "cancelled",
    "auto_cancelled",
    "no_show",
}

# Canonical stored vocabulary (enforced by ck_appointments_status): legacy
# synonyms accepted as INPUT are folded to the canonical value before write,
# mirroring the backfill in migration b9f1d5e6b7c2. Stored rows only ever
# carry canonical values now.
STATUS_CANONICAL = {
    "in-service": "in_progress",
    "in_service": "in_progress",
    "in-progress": "in_progress",
    "ready_for_pos": "ready_for_payment",
    "at_cashier": "ready_for_payment",
    "paid": "done",
    "checked_out": "done",
    "invoiced": "done",
    "closed": "done",
    "scheduled": "pending",
    "at_reception": "completed",
    "active_board": "waiting",
}


def canonical_status(value) -> str:
    raw = str(value or "").strip().lower()
    return STATUS_CANONICAL.get(raw, raw)


# --- Status groupings (one vocabulary for every server projection) ----------
# The board, the KPI strip, analytics and the audit trails used to each carry
# their own status list, so "open", "late" and "cancelled" meant different
# things depending on which endpoint answered. These sets are the single
# source; callers canonicalise first and then ask the predicates below.
#
# `RELEASED_STATUSES` is derived from the slot predicate's own list so the
# board's "cancelled" bucket and `holds_barber_time()` can never disagree
# about which rows no longer occupy a chair.
RELEASED_STATUSES = set(RELEASED_BOOKING_STATUSES)
CANCELLED_STATUSES = set(RELEASED_STATUSES)
DONE_STATUSES = {"completed", "done", "checked_out", "paid"}
EARLY_STATUSES = {"pending", "confirmed", "waiting"}
IN_SERVICE_STATUSES = {"in-service", "in_service", "in-progress", "in_progress"}
READY_STATUSES = {"ready_for_payment", "ready_for_pos"}
# Everything still inside the working day (not released, not settled).
OPEN_STATUSES = {
    "pending",
    "confirmed",
    "waiting",
    "in_progress",
    "completed",
    "ready_for_payment",
}
# Terminal for archive/filter purposes: settled or released.
ARCHIVE_STATUSES = {"done"} | CANCELLED_STATUSES
# Statuses that can be "late": the customer is expected but the service has
# not started. In-service rows are busy, not late.
LATE_STATUSES = set(EARLY_STATUSES)

# --- Reception board columns ------------------------------------------------
# Column -> statuses, in display order. This is the one source for the board
# grouping: `reception_board.py` groups the day with it, and the reception
# Kanban in the frontend reads the generated TS mirror
# (`frontend/src/features/reception/generated/boardColumns.ts`, written by
# `backend/scripts/generate_appointment_status_ts.py`). Change the map here
# only, regenerate, and run the drift test.
BOARD_COLUMNS: dict[str, tuple[str, ...]] = {
    "waiting": ("waiting", "pending", "confirmed"),
    "in_service": ("in_progress",),
    "review": ("completed",),
    "cashier": ("ready_for_payment",),
    "done": ("done",),
}

# Kept as private aliases: the transition table below (and older callers)
# read the underscore names.
_EARLY_STATUSES = EARLY_STATUSES
_IN_SERVICE_STATUSES = IN_SERVICE_STATUSES
_READY_STATUSES = READY_STATUSES


def is_cancelled_status(value) -> bool:
    return canonical_status(value) in CANCELLED_STATUSES


def is_open_status(value) -> bool:
    return canonical_status(value) in OPEN_STATUSES


def is_archive_status(value) -> bool:
    return canonical_status(value) in ARCHIVE_STATUSES


def is_late_status(value) -> bool:
    return canonical_status(value) in LATE_STATUSES


def is_late(appointment_date, appointment_time, value, now=None) -> bool:
    """A still-unstarted today's booking whose time has passed."""
    if not is_late_status(value):
        return False
    moment = now or salon_now()
    return (
        appointment_date == moment.date()
        and appointment_time < moment.time()
    )


# --- Cancellation counter ---------------------------------------------------
# `customers.cancellation_count` is a denormalised tally read by the customer
# profile as a no-show proxy. It used to be incremented by hand at every
# cancel/delete/auto-cancel site and never decremented, so an Undo left the
# penalty behind and cancelling an already-cancelled row counted twice. The
# delta below makes every writer symmetric: entering the released family is
# +1, leaving it is -1, moving inside it is 0.
CANCELLATION_COUNTED_STATUSES = frozenset(
    {"cancelled", "auto_cancelled", "no_show"}
)


def cancellation_count_delta(from_status, to_status) -> int:
    was_counted = canonical_status(from_status) in CANCELLATION_COUNTED_STATUSES
    is_counted = canonical_status(to_status) in CANCELLATION_COUNTED_STATUSES
    return int(is_counted) - int(was_counted)


def apply_cancellation_count(customer, from_status, to_status) -> int:
    """Apply the transition's delta to a customer row; returns the delta.

    Floors at zero: a legacy row with a stale counter must not go negative.
    """
    delta = cancellation_count_delta(from_status, to_status)
    if delta and customer is not None:
        current = int(getattr(customer, "cancellation_count", 0) or 0)
        customer.cancellation_count = max(0, current + delta)
    return delta


# --- Status transition table (PATCH /{id}/status) ---------------------------
# Deliberately permissive for the working states: the schedule modal offers
# waiting / in_progress / done / cancelled from any open appointment, and the
# bookings board activates a released booking straight to `waiting`. What the
# table actually forbids is the two moves that corrupt the record:
#   * reopening a finished appointment (done/completed/checked_out/paid are
#     terminal-ish — only a move within that finished family is allowed), and
#   * jumping a released booking (cancelled/auto_cancelled/no_show) straight
#     to finished. A released booking may be reactivated into a busy state
#     (early / in-service / ready), and the handler slot-checks that path.


def allowed_status_transitions(current: str | None) -> set[str] | None:
    """Allowed next statuses from `current`, or None for a legacy/unknown
    current value (permissive fallback so a stuck legacy row stays correctable
    instead of becoming unfixable through this endpoint)."""
    cur = canonical_status(current)
    if cur == "":
        return None
    if cur in DONE_STATUSES:
        allowed = set(DONE_STATUSES)
        # `completed` means "service finished, awaiting payment" (see the
        # permission matrix docstring), and the reception board's financial
        # review column hands it to the cashier. Treating it as fully closed
        # made that column a dead end (every button/drag 409). Paid/done stay
        # closed: the money is settled and reopening would un-count revenue.
        if cur == "completed":
            allowed |= set(_READY_STATUSES)
        return allowed
    if cur in RELEASED_STATUSES:
        return set(_EARLY_STATUSES) | set(_IN_SERVICE_STATUSES) | set(_READY_STATUSES)
    if cur in _EARLY_STATUSES or cur in _IN_SERVICE_STATUSES or cur in _READY_STATUSES:
        # Open states: any other known status, including cancelled/no_show
        # reachable from every non-final state.
        return set(APPOINTMENT_STATUSES)
    return None


def ensure_transition_permission(
    current_user: User, old_status: str | None, new_status: str
) -> None:
    """Granular transition gate (P2-10): the matrix itself lives in
    `app.core.booking_status.transition_permission_denied` so the barber
    board endpoint applies the identical rules."""
    if transition_permission_denied(
        getattr(current_user, "role", None),
        canonical_status(old_status),
        canonical_status(new_status),
    ):
        raise http_error(
            403,
            "APPOINTMENT_TRANSITION_FORBIDDEN",
            "ليس لديك صلاحية لتنفيذ هذا الانتقال — يتطلب صلاحية مدير",
            from_status=canonical_status(old_status),
            to_status=canonical_status(new_status),
        )


def ensure_status_transition(old_status: str | None, new_status: str) -> None:
    if new_status == (old_status or "").strip().lower():
        return
    allowed = allowed_status_transitions(old_status)
    if allowed is None:
        return
    if new_status not in allowed:
        raise HTTPException(
            status_code=409,
            detail=(
                f"لا يمكن الانتقال من الحالة '{old_status}' إلى '{new_status}'. "
                f"المسموح: {', '.join(sorted(allowed)) or 'لا شيء'}"
            ),
        )
