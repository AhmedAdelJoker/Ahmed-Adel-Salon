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
