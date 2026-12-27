/**
 * Occurrence dates for a recurring booking.
 *
 * MVP scope: the occurrences are independent appointments generated through
 * the normal create endpoint, so every one gets the existing slot/conflict
 * checks and there is no series-editing model to get wrong. Monthly repeats
 * follow JS date arithmetic (Jan 31 → Mar 3 in a non-leap year), which is the
 * same behaviour as the native date input and is documented here rather than
 * silently surprising the cashier.
 */
export type RepeatFrequency = "none" | "weekly" | "biweekly" | "monthly";

export const MAX_OCCURRENCES = 12;

function toISODate(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(
    value.getDate(),
  ).padStart(2, "0")}`;
}

export function buildOccurrenceDates(
  start: string,
  frequency: RepeatFrequency,
  count: number,
): string[] {
  if (frequency === "none") return [start];
  const base = new Date(`${start}T00:00:00`);
  if (Number.isNaN(base.getTime())) return [start];

  const total = Math.max(1, Math.min(Math.floor(count) || 1, MAX_OCCURRENCES));
  const dates = [start];
  for (let i = 1; i < total; i += 1) {
    const next = new Date(base);
    if (frequency === "monthly") next.setMonth(base.getMonth() + i);
    else next.setDate(base.getDate() + i * (frequency === "biweekly" ? 14 : 7));
    dates.push(toISODate(next));
  }
  return dates;
}
