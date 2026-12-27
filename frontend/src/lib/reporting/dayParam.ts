/**
 * `?date=` plumbing shared by the day-scoped pages.
 *
 * Only the URL mechanics live here: callers keep their own fallback chain
 * (localStorage, today) and decide what to do with a missing value.
 */
import { DAY_KEY_RE } from "./range";

/** The day key stored under `key`, or null when absent or malformed. */
export function readDayParam(params: URLSearchParams, key = "date"): string | null {
  const value = params.get(key);
  return value && DAY_KEY_RE.test(value) ? value : null;
}

/** A copy of `params` carrying `day` (or without the key when null). */
export function writeDayParam(
  params: URLSearchParams,
  day: string | null,
  key = "date",
): URLSearchParams {
  const next = new URLSearchParams(params);
  if (day) next.set(key, day);
  else next.delete(key);
  return next;
}
