/**
 * UI-side guard for the reception board's actions.
 *
 * It mirrors the rules the server already enforces so the board does not
 * offer a button that can only end in 403/409:
 *
 * - transition table: `backend/app/services/appointments/status.py`
 *   (`allowed_status_transitions`)
 * - role matrix: `backend/app/core/booking_status.py`
 *   (`transition_permission_denied`)
 * - endpoint roles: assign-barber / fast-walk-in require
 *   `require_cashier_manager_owner` in `backend/app/api/v1/endpoints/appointments.py`
 *
 * The server remains the authority: this only decides whether to render a
 * control, never whether a request succeeds. Keep it in sync when the
 * backend matrix changes.
 */
import { normalizeRole } from "@/lib/access/roles";

const DONE = new Set(["completed", "done", "paid", "checked_out"]);
const RELEASED = new Set(["cancelled", "auto_cancelled", "no_show"]);
const ACTIVE_SERVICE = new Set(["in_progress", "ready_for_payment"]);
const EARLY = new Set(["pending", "confirmed", "waiting"]);
const READY = new Set(["ready_for_payment", "ready_for_pos"]);

const ELEVATED = new Set(["OWNER", "ADMIN", "MANAGER"]);
/** Roles `require_cashier_manager_owner` accepts. */
const DESK_ROLES = new Set(["OWNER", "ADMIN", "MANAGER", "CASHIER"]);

/** Same synonyms the backend folds before comparing (STATUS_CANONICAL). */
const STATUS_ALIASES: Record<string, string> = {
  "in-service": "in_progress",
  in_service: "in_progress",
  "in-progress": "in_progress",
  ready_for_pos: "ready_for_payment",
  at_cashier: "ready_for_payment",
  paid: "done",
  checked_out: "done",
  invoiced: "done",
  closed: "done",
  at_reception: "completed",
  active_board: "waiting",
};

export function canonicalStatus(value: unknown): string {
  const raw = String(value ?? "").trim().toLowerCase();
  return STATUS_ALIASES[raw] ?? raw;
}

export function isElevatedRole(role: unknown): boolean {
  return ELEVATED.has(normalizeRole(role));
}

export function canAssignBarber(role: unknown): boolean {
  return DESK_ROLES.has(normalizeRole(role));
}

export function canFastWalkIn(role: unknown): boolean {
  return DESK_ROLES.has(normalizeRole(role));
}

/** Editing a booking (form, status buttons) is a desk write too. */
export function canEditAppointment(role: unknown): boolean {
  return DESK_ROLES.has(normalizeRole(role));
}

/** The POS route is limited to the desk roles; barbers and accountants
 *  cannot open the till, so the board must not offer it to them. */
export function canOpenPOS(role: unknown): boolean {
  return DESK_ROLES.has(normalizeRole(role));
}

/**
 * Cancelling is refused when the appointment already sits in the finished
 * family (the transition table is one-way there) and, for a service under
 * way, without a manager-level role.
 */
export function canCancelAppointment(role: unknown, status: unknown): boolean {
  const current = canonicalStatus(status);
  if (DONE.has(current)) return false;
  if (ACTIVE_SERVICE.has(current) && !isElevatedRole(role)) return false;
  return true;
}

/** Whether `fromStatus -> toStatus` would be accepted for this role. */
export function canMoveTo(role: unknown, fromStatus: unknown, toStatus: unknown): boolean {
  const from = canonicalStatus(fromStatus);
  const to = canonicalStatus(toStatus);
  if (!from || !to || from === to) return false;

  if (DONE.has(from)) {
    const toDone = DONE.has(to);
    // `completed` still awaits payment and may hand back to the cashier.
    if (!toDone && !(from === "completed" && READY.has(to))) return false;
  } else if (RELEASED.has(from)) {
    if (!(EARLY.has(to) || ACTIVE_SERVICE.has(to) || READY.has(to))) return false;
  }

  if (ACTIVE_SERVICE.has(from) && RELEASED.has(to) && !isElevatedRole(role)) return false;
  if (RELEASED.has(from) && !RELEASED.has(to) && normalizeRole(role) === "BARBER") return false;
  if (EARLY.has(from) && to === "done" && !isElevatedRole(role)) return false;
  return true;
}
