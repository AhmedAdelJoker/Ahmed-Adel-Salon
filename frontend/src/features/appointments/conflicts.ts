/**
 * Shared slot-conflict arithmetic for the front-desk views.
 *
 * The schedule timeline checks overlaps locally before a drag-move
 * persists, and badges same-start collisions; bookings asks the server
 * (`/appointments/check-conflict`) but renders with the same vocabulary.
 * The local checks live here once — duration parsing, clock parsing and
 * the released-status rule — so the views cannot drift apart on what
 * counts as "busy".
 */

import {
  appointmentBarberId,
  appointmentDateStr,
  appointmentTimeStr,
} from "./filtering";
import { toTimelineStatusKey } from "./status";

/** Statuses that no longer occupy the barber's time (timeline projection). */
const RELEASED_TIMELINE_STATUSES = new Set(["CANCELLED", "DONE", "NO_SHOW"]);

/**
 * "2:30 PM" / "2:30 م" / "14:30" → minutes since midnight, or null.
 * (Moved verbatim from scheduleUtils, which now delegates here.)
 */
export function timeStringToMinutes(timeStr: unknown): number | null {
  if (!timeStr) return null;
  const parts = String(timeStr).split(":");
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return null;
  const lower = String(timeStr);
  let hours = h;
  if ((lower.includes("م") && hours < 12) || lower.toLowerCase().includes("pm"))
    hours += 12;
  if (
    ((lower.includes("ص") && hours === 12) ||
      (lower.toLowerCase().includes("am") && hours === 12)) &&
    hours === 12
  )
    hours = 0;
  return hours * 60 + m;
}

/** Service minutes for one appointment record, or null when unknown. */
export function getAppointmentDurationMinutes(appointment: any): number | null {
  if (!appointment) return null;
  if (typeof appointment.duration_minutes === "number")
    return appointment.duration_minutes;
  if (typeof appointment.duration_min === "number")
    return appointment.duration_min;
  if (Array.isArray(appointment.services)) {
    const total = appointment.services.reduce(
      (sum: number, s: any) =>
        sum + (Number(s.duration_minutes || s.duration_min || s.duration) || 0),
      0,
    );
    if (total > 0) return total;
  }
  if (appointment.total_duration) {
    const n = parseInt(appointment.total_duration);
    if (!isNaN(n)) return n;
  }
  return null;
}

export interface SlotConflictQuery {
  /** Appointment being moved/created; excluded from the check. */
  excludeId?: string | number | null;
  barberId: number;
  /** YYYY-MM-DD */
  date: string;
  startMinutes: number;
  durationMinutes: number;
  /** Assumed length for existing appointments without duration data. */
  fallbackDurationMinutes?: number;
}

/**
 * True when another appointment for the same barber on the same day
 * overlaps `[startMinutes, startMinutes + durationMinutes)`.
 * Released appointments (cancelled/done/no-show) never block.
 */
export function hasSlotConflict(
  appointments: readonly any[],
  query: SlotConflictQuery,
): boolean {
  const fallback = query.fallbackDurationMinutes ?? 30;
  const targetEnd = query.startMinutes + query.durationMinutes;
  return appointments.some((appointment) => {
    if (
      query.excludeId != null &&
      String(appointment?.id) === String(query.excludeId)
    ) {
      return false;
    }
    if (appointmentBarberId(appointment) !== query.barberId) return false;
    if (appointmentDateStr(appointment) !== query.date) return false;
    if (
      RELEASED_TIMELINE_STATUSES.has(toTimelineStatusKey(appointment?.status))
    ) {
      return false;
    }
    const aStart = timeStringToMinutes(appointmentTimeStr(appointment));
    if (aStart === null) return false;
    const aDuration = getAppointmentDurationMinutes(appointment) ?? fallback;
    const aEnd = aStart + aDuration;
    return aStart < targetEnd && query.startMinutes < aEnd;
  });
}

/**
 * Ids involved in an exact same-start collision (same barber, day and
 * start time) — the timeline's conflict badge. Interval overlaps that
 * merely cross are caught by `hasSlotConflict` at move time instead.
 */
export function findSameStartConflictIds(
  appointments: readonly any[],
): Set<string> {
  const seen = new Map<string, any>();
  const ids = new Set<string>();
  for (const appointment of appointments) {
    if (
      RELEASED_TIMELINE_STATUSES.has(toTimelineStatusKey(appointment?.status))
    ) {
      continue;
    }
    const key = `${appointmentDateStr(appointment)}|${appointmentBarberId(appointment)}|${appointmentTimeStr(appointment)}`;
    const previous = seen.get(key);
    if (previous) {
      ids.add(String(previous.id));
      ids.add(String(appointment.id));
    } else {
      seen.set(key, appointment);
    }
  }
  return ids;
}
