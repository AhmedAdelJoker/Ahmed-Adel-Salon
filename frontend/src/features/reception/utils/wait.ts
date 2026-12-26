import type { ReceptionAppointment } from "@/features/reception/types";

/**
 * Minutes elapsed in the current stage, from the *right* start stamp:
 *
 * - `in_progress`  → `started_at` (service actually began), falling back to
 *   `updated_at` for rows created before the stamp existed.
 * - `waiting`      → `checked_in_at` (customer actually arrived), falling
 *   back to `updated_at`. Previously this measured from the *scheduled*
 *   slot, so a customer who arrived late looked like they had waited the
 *   whole lateness.
 * - `pending`/`confirmed` → the scheduled slot itself. A future slot
 *   returns a negative number and the card hides the badge.
 */
export function getWaitMinutes(
  appt: ReceptionAppointment | null | undefined,
  now: number,
): number | null {
  if (!appt) return null;
  const status = String(appt.status || "").toLowerCase();

  let start: Date | null = null;
  if (status === "in_progress") {
    // Server timestamps are UTC (SQLite stores them naive, without the
    // offset), so they must be parsed as UTC — `new Date("…T17:58:00")`
    // would read as salon-local and inflate the badge by the UTC offset.
    start =
      parseServerTimestamp(appt.started_at) ??
      parseServerTimestamp(appt.updated_at);
  } else if (status === "waiting") {
    start =
      parseServerTimestamp(appt.checked_in_at) ??
      parseServerTimestamp(appt.updated_at) ??
      scheduledStart(appt);
  } else {
    start = scheduledStart(appt);
  }

  if (!start || isNaN(start.getTime())) return null;
  return Math.floor((now - start.getTime()) / 60000);
}

/**
 * Parse a server timestamp that may arrive naive (SQLite strips the UTC
 * offset: "2026-12-07T17:58:00"). Naive values are UTC by convention in
 * this codebase (`utc_now_naive`, func.now()), so append `Z` before
 * parsing; values that already carry an offset pass through untouched.
 * The scheduled slot (appointment_date + time) is salon-local wall time
 * and deliberately does NOT use this helper.
 */
export function parseServerTimestamp(
  value: string | null | undefined,
): Date | null {
  if (!value) return null;
  const text = value.trim().replace(" ", "T");
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  const date = new Date(hasTimezone ? text : `${text}Z`);
  return isNaN(date.getTime()) ? null : date;
}

function scheduledStart(appt: ReceptionAppointment): Date | null {
  const dateStr = appt.appointment_date;
  const timeStr = String(appt.appointment_time || "").slice(0, 5);
  if (!dateStr || !timeStr) return null;
  const d = new Date(`${dateStr}T${timeStr}:00`);
  return isNaN(d.getTime()) ? null : d;
}
