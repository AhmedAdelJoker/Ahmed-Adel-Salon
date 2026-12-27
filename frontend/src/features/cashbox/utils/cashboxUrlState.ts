import type { VaultPeriod } from "@/features/cashbox/utils/cashboxHelpers";

export const PERIOD_OPTIONS: Array<{ value: VaultPeriod; labelKey: string }> = [
  { value: "all", labelKey: "cashbox.periodAll" },
  { value: "day", labelKey: "cashbox.periodDay" },
  { value: "week", labelKey: "cashbox.periodWeek" },
  { value: "month", labelKey: "cashbox.periodMonth" },
  { value: "year", labelKey: "cashbox.periodYear" },
  { value: "custom", labelKey: "cashbox.custom" },
];

export interface CashboxUrlState {
  tab: string;
  scope: string;
  year: number;
  month: number;
  period: VaultPeriod;
  startDate: string;
  endDate: string;
}

export interface HydratedCashboxUrl {
  period?: VaultPeriod;
  from?: string;
  to?: string;
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidDay(value: string | null): value is string {
  return Boolean(value && DAY_PATTERN.test(value) && !Number.isNaN(Date.parse(value)));
}

/**
 * Mount-only hydration: read period/from/to back out of the URL defensively
 * (invalid values ignored, never thrown). Pure extraction of the page's
 * hydrate effect so the rules are unit-testable (CBX-008).
 */
export function hydrateCashboxUrl(params: URLSearchParams): HydratedCashboxUrl {
  const periodParam = params.get("period");
  const from = params.get("from");
  const to = params.get("to");
  return {
    ...(periodParam && PERIOD_OPTIONS.some((option) => option.value === periodParam)
      ? { period: periodParam as VaultPeriod }
      : {}),
    ...(isValidDay(from) ? { from } : {}),
    ...(isValidDay(to) ? { to } : {}),
  };
}

/**
 * Continuous URL write: serialize tab/scope/year/month/period (+ from/to for
 * the custom preset) onto the previous params.
 *
 * Preserved quirk (pinned by test, CBX-008): outside the custom preset,
 * from/to are never written AND never deleted — stale values from an earlier
 * custom selection stay in the URL (harmless: hydration ignores them unless
 * period is custom, and the scope resolver keys off `period`).
 */
export function serializeCashboxUrl(previous: URLSearchParams, state: CashboxUrlState): URLSearchParams {
  const next = new URLSearchParams(previous);
  next.set("tab", state.tab);
  next.set("scope", state.scope);
  next.set("year", String(state.year));
  next.set("month", String(state.month));
  next.set("period", state.period);
  if (state.period === "custom") {
    if (state.startDate) next.set("from", state.startDate);
    if (state.endDate) next.set("to", state.endDate);
  }
  return next;
}
