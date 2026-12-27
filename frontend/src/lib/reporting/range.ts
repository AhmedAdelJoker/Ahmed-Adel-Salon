/**
 * Range primitives shared by every report surface.
 *
 * Pure day-key maths only: no React, no router, no feature import - a feature
 * may import this module, never the reverse.
 */

export interface ReportRange {
  from: string;
  to: string;
}

export const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` shape only (no calendar validation). */
export function isDayKey(value: unknown): value is string {
  return typeof value === "string" && DAY_KEY_RE.test(value);
}

/** `YYYY-MM-DD` that is also a real calendar day. */
export function isCalendarDay(value: unknown): value is string {
  return isDayKey(value) && dayKeyToUtcMs(value) !== null;
}

const DAY_MS = 86_400_000;

function dayKeyToUtcMs(key: string): number | null {
  if (!isDayKey(key)) return null;
  const [year, month, day] = key.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day);
  if (Number.isNaN(ms)) return null;
  const date = new Date(ms);
  // Date.UTC treats years 0-99 as 1900+year; restore the literal year.
  if (year >= 0 && year < 100) date.setUTCFullYear(year);
  // Reject keys Date.UTC silently normalised (2026-13-99 -> 2027-04-09):
  // the old feature helpers parsed such strings as Invalid Date and the
  // range maths passed them through unchanged.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function utcMsToDayKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(
    date.getUTCDate(),
  ).padStart(2, "0")}`;
}

/** Shift a day key by whole days; an invalid key is returned unchanged. */
export function shiftDayKey(key: string, days: number): string {
  const ms = dayKeyToUtcMs(key);
  if (ms === null) return key;
  return utcMsToDayKey(ms + days * DAY_MS);
}

/** Swap a reversed pair; already-ordered (or invalid) ranges pass through. */
export function clampRange(range: ReportRange): ReportRange {
  return range.from <= range.to ? range : { from: range.to, to: range.from };
}

/** Inclusive day count; 0 when the range is invalid or reversed. */
export function rangeLength(range: ReportRange): number {
  const fromMs = dayKeyToUtcMs(range.from);
  const toMs = dayKeyToUtcMs(range.to);
  if (fromMs === null || toMs === null || toMs < fromMs) return 0;
  return Math.round((toMs - fromMs) / DAY_MS) + 1;
}

/** The window immediately before the given one, of the same length. */
export function previousRangeOf(range: ReportRange): ReportRange {
  const length = rangeLength(range);
  if (!length) return { from: range.from, to: range.to };
  const prevEnd = shiftDayKey(range.from, -1);
  return { from: shiftDayKey(prevEnd, -(length - 1)), to: prevEnd };
}
