/**
 * Shared appointment-status vocabulary for the front desk.
 *
 * The backend stores one canonical status per appointment (enforced by
 * ck_appointments_status since the vocabulary unification), but legacy rows
 * and older clients still speak aliases (`in-service`, `ready_for_pos`,
 * `paid`…). Every front-desk view first folds an incoming status through
 * THIS table to its canonical key, then applies its own view-specific
 * bucketing (bookings board groups vs. schedule timeline states). Keeping
 * the alias fold in one place is what stops the views drifting apart again.
 */
export const STATUS_ALIASES: Record<string, string> = {
  "IN-SERVICE": "IN_PROGRESS",
  IN_SERVICE: "IN_PROGRESS",
  "IN-PROGRESS": "IN_PROGRESS",
  READY_FOR_POS: "READY_FOR_PAYMENT",
  AT_CASHIER: "READY_FOR_PAYMENT",
  AT_RECEPTION: "COMPLETED",
  SCHEDULED: "PENDING",
  PAID: "DONE",
  CHECKED_OUT: "DONE",
  INVOICED: "DONE",
  CLOSED: "DONE",
  AUTO_CANCELLED: "CANCELLED",
  NOSHOW: "NO_SHOW",
  ACTIVE_BOARD: "WAITING",
};

/** Fold any raw status (any case/spelling) to its canonical uppercase key. */
export function canonicalStatusKey(status: unknown): string {
  const value = String(status || "")
    .trim()
    .toUpperCase();
  return STATUS_ALIASES[value] ?? value;
}

/**
 * Bookings-board projection: the board groups every in-flight state
 * (waiting → in-service → completed → ready-to-pay) into one ACTIVE_BOARD
 * badge; only pending/confirmed/done/cancelled stay distinct. Unknown
 * values pass through uppercased (legacy rows stay visible as-is).
 */
export function toBoardStatusKey(status: unknown): string {
  const value = canonicalStatusKey(status);
  switch (value) {
    case "WAITING":
    case "IN_PROGRESS":
    case "COMPLETED":
    case "READY_FOR_PAYMENT":
      return "ACTIVE_BOARD";
    default:
      return value;
  }
}

/**
 * Schedule-timeline projection: each lifecycle phase is its own timeline
 * state (AT_RECEPTION = service finished, AT_CASHIER = ready to pay).
 * Unknown values fall back to WAITING, matching the timeline's historical
 * default for unrecognized statuses.
 */
export function toTimelineStatusKey(status: unknown): string {
  const value = canonicalStatusKey(status);
  switch (value) {
    case "PENDING":
    case "WAITING":
      return "WAITING";
    case "CONFIRMED":
    case "IN_PROGRESS":
    case "DONE":
    case "CANCELLED":
    case "NO_SHOW":
    case "LATE":
      return value;
    case "COMPLETED":
      return "AT_RECEPTION";
    case "READY_FOR_PAYMENT":
      return "AT_CASHIER";
    default:
      return "WAITING";
  }
}
