import type { PayrollSortKey, Period } from "@/types/payroll";

/**
 * The years the period picker offers.
 *
 * The list used to be a fixed window that included years no payroll run can
 * exist for — a future month is not a period an owner can look at. The
 * options are derived now: the years the loaded records belong to, the
 * selected period, the current one and the one before it. A year that has
 * data stays reachable, and a year that has none is never offered.
 */
export function deriveYearOptions(period: Period, dataYears: number[]): number[] {
  const now = new Date().getFullYear();
  const years = new Set<number>();
  for (const year of dataYears) {
    if (Number.isFinite(year) && year <= now) years.add(year);
  }
  years.add(Math.min(period.year, now));
  years.add(now);
  years.add(now - 1);
  return Array.from(years).sort((a, b) => b - a);
}

export const PAGE_SIZES = [10, 20, 25, 30];
/** The server caps a page at 500 rows; that is also the whole team, usually. */
export const PRINT_PAGE_SIZE = 500;
export const toNumber = (v: unknown) => Number(v || 0);

/** The components a net salary is built from. */
export interface NetSalaryParts {
  base_salary?: number;
  commission_amount?: number;
  bonus_amount?: number;
  deduction_amount?: number;
  advance_amount?: number;
}

export const calculateNetSalary = (form: NetSalaryParts) =>
  toNumber(form.base_salary) +
  toNumber(form.commission_amount) +
  toNumber(form.bonus_amount) -
  toNumber(form.deduction_amount) -
  toNumber(form.advance_amount);

/**
 * What the bulk-pay answer says.
 *
 * The endpoint answers with a free-form body, so it is read through a typed
 * shape instead of a double cast.
 */
export function readBulkPayOutcome(response: unknown): { paid_count: number; total_amount: number } {
  const body = (response ?? {}) as Record<string, unknown>;
  return {
    paid_count: toNumber(body.paid_count),
    total_amount: toNumber(body.total_amount),
  };
}

export function prevPeriodOf(p: Period): Period {
  if (p.month === 1) return { month: 12, year: p.year - 1 };
  return { month: p.month - 1, year: p.year };
}

export function formatSignedPct(v: number): string {
  // Zero is not a growth of "+0.0%" — it is no change at all.
  if (!Number.isFinite(v) || v === 0) return "0.0%";
  const sign = v > 0 ? "+" : "-";
  return `${sign}${Math.abs(v).toFixed(1)}%`;
}

export function pctLabel(part: unknown, total: unknown): string {
  const p = toNumber(part);
  const t = toNumber(total);
  if (t <= 0) return "—";
  return `${((p / t) * 100).toFixed(1)}%`;
}

export const SORT_PARAM: Record<PayrollSortKey, string> = {
  net: "net_salary",
  name: "employee_name_snapshot",
  base: "base_salary",
  status: "status",
  payment_date: "payment_date",
};
