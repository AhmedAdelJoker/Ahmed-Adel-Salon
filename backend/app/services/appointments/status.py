"""Appointment status vocabulary and transition rules.

Split out of the appointments router: canonicalisation, the transition table
and the permission gate are shared by every appointment writer (status PATCH,
generic PATCH, delete, barber-board flows), so they belong in the domain layer
rather than beside 20 routes.
"""
from fastapi import HTTPException

from app.core.booking_status import transition_permission_denied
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
RELEASED_STATUSES = {"cancelled", "auto_cancelled", "no_show"}
DONE_STATUSES = {"completed", "done", "checked_out", "paid"}
_EARLY_STATUSES = {"pending", "confirmed", "waiting"}
_IN_SERVICE_STATUSES = {"in-service", "in_service", "in-progress", "in_progress"}
_READY_STATUSES = {"ready_for_payment", "ready_for_pos"}


def allowed_status_transitions(current: str | None) -> set[str] | None:
    """Allowed next statuses from `current`, or None for a legacy/unknown
    current value (permissive fallback so a stuck legacy row stays correctable
    instead of becoming unfixable through this endpoint)."""
    cur = canonical_status(current)
    if cur == "":
        return None
    if cur in DONE_STATUSES:
        return set(DONE_STATUSES)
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
