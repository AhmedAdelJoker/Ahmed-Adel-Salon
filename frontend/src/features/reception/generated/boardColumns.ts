/**
 * AUTO-GENERATED FILE - do not edit by hand.
 *
 * Source: backend/app/services/appointments/status.py (BOARD_COLUMNS)
 * Regenerate: python backend/scripts/generate_appointment_status_ts.py
 */

export const BOARD_COLUMNS = {
  waiting: ["waiting", "pending", "confirmed"],
  in_service: ["in_progress"],
  review: ["completed"],
  cashier: ["ready_for_payment"],
  done: ["done"],
} as const;
