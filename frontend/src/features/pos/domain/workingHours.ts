/**
 * "Is the shop open right now" for the till, from the owner's
 * `working_hours` map ({ sunday: { is_open, open_time, close_time } }).
 *
 * Pure and clock-injectable so the overnight-window edge cases are
 * unit-testable without rendering the POS. Missing/malformed config
 * reads as open: the server's shift-open gate is the enforcement point,
 * this only drives the till's own hinting.
 */

export interface WorkingDayWindow {
  is_open?: boolean;
  open_time?: string;
  close_time?: string;
}

export type WorkingHours = Record<string, WorkingDayWindow> | null | undefined;

const DAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

export function isWithinWorkingHours(
  workingHours: WorkingHours,
  now: Date = new Date(),
): boolean {
  if (!workingHours || typeof workingHours !== "object") return true;

  const dayConfig = workingHours[DAYS[now.getDay()]];
  if (!dayConfig || !dayConfig.is_open) return false;

  const openStr = dayConfig.open_time;
  const closeStr = dayConfig.close_time;
  if (!openStr || !closeStr) return true;

  try {
    const [oH, oM] = openStr.split(":").map(Number);
    const [cH, cM] = closeStr.split(":").map(Number);

    const openTime = new Date(now);
    openTime.setHours(oH, oM, 0, 0);
    const closeTime = new Date(now);
    closeTime.setHours(cH, cM, 0, 0);

    // Overnight window (e.g. 18:00–02:00): after midnight but before the
    // close still counts as open.
    if (openTime > closeTime) {
      if (now < closeTime) return true;
      return now >= openTime;
    }
    return now >= openTime && now <= closeTime;
  } catch {
    return true;
  }
}
