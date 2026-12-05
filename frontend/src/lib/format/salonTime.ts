/**
 * Salon-local time.
 *
 * The backend stores every timestamp in UTC (`server_default=func.now()` on
 * SQLite) while the salon books and reports in `SALON_TIMEZONE`
 * (Africa/Cairo, `backend/app/core/config.py`). Reading a UTC stamp with
 * `new Date(...)` in a browser sitting in another zone puts the day's
 * revenue on the wrong day.
 *
 * Both report pages — the operational cockpit and the financial report — file
 * their figures into calendar days, so both go through this module rather
 * than slicing the timestamp string themselves.
 */

/** Mirrors `SALON_TIMEZONE` in `backend/app/core/config.py`. */
export const SALON_TIMEZONE = "Africa/Cairo";

const DAY_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: SALON_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const TIME_ONLY_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: SALON_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/**
 * Parse a timestamp the way the API sends it.
 *
 * A naive string is UTC — that is how it was written — so the zone designator
 * is appended before parsing. Without this the browser's own offset leaks
 * into every day bucket.
 */
export function parseServerStamp(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const raw = String(value).trim();
  if (!raw) return null;
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
  const parsed = new Date(hasZone ? normalized : `${normalized}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** `YYYY-MM-DD` for the salon calendar day the stamp belongs to. */
export function salonDayKey(value: unknown): string {
  const parsed = parseServerStamp(value);
  if (!parsed) return "";
  return DAY_FORMATTER.format(parsed);
}

/** `HH:MM` for the salon clock. */
export function salonTime(value: unknown): string {
  const parsed = parseServerStamp(value);
  if (!parsed) return "—";
  return TIME_ONLY_FORMATTER.format(parsed);
}

/** Hour of day (0–23) in the salon timezone. */
export function salonHour(value: unknown): number | null {
  const parsed = parseServerStamp(value);
  if (!parsed) return null;
  const hour = TIME_ONLY_FORMATTER.format(parsed);
  const parsedHour = Number.parseInt(hour, 10);
  return Number.isFinite(parsedHour) ? parsedHour % 24 : null;
}

/**
 * The hour of a plain clock time.
 *
 * `appointments.appointment_time` is a `Time` column, so the API sends
 * "14:00:00" — a clock time, not an instant. `new Date("14:00:00")` is
 * invalid and `Number("14:00:00")` is `NaN`, so a timestamp parser silently
 * drops every appointment and the demand curve comes out empty. Read the
 * hours directly, and fall back to the timestamp parser for anything else.
 */
export function parseHourOfDay(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const raw = String(value).trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (match) {
    const hour = Number.parseInt(match[1], 10);
    if (Number.isFinite(hour) && hour >= 0 && hour < 24) return hour;
    return null;
  }
  return salonHour(value);
}

/** `YYYY-MM-DD` → `DD/MM`, the compact label used on chart axes. */
export function shortDayLabel(dateKey: string): string {
  if (!dateKey || dateKey.length < 10) return dateKey;
  return `${dateKey.slice(8, 10)}/${dateKey.slice(5, 7)}`;
}

/** `YYYY-MM-DD` → `DD/MM/YYYY`. */
export function longDayLabel(dateKey: string): string {
  if (!dateKey || dateKey.length < 10) return dateKey;
  return `${dateKey.slice(8, 10)}/${dateKey.slice(5, 7)}/${dateKey.slice(0, 4)}`;
}

/** Local-midnight `Date` for a `YYYY-MM-DD` key, used for range arithmetic. */
export function parseDayKey(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00`);
}

/** `Date` → `YYYY-MM-DD` (no timezone involved — pure calendar arithmetic). */
export function toDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

/** Shift a `YYYY-MM-DD` key by whole days. */
export function shiftDayKey(dateKey: string, days: number): string {
  const date = parseDayKey(dateKey);
  date.setDate(date.getDate() + days);
  return toDayKey(date);
}

/** Inclusive day count between two keys. */
export function daySpan(from: string, to: string): number {
  const start = parseDayKey(from);
  const end = parseDayKey(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return 0;
  return Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
}

/** Every `YYYY-MM-DD` key in an inclusive range. */
export function dayKeys(from: string, to: string): string[] {
  const span = daySpan(from, to);
  if (span <= 0) return [];
  return Array.from({ length: span }, (_, i) => shiftDayKey(from, i));
}
