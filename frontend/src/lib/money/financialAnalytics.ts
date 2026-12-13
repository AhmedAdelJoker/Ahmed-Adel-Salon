/**
 * Pure financial-analytics helpers for the owner Financial Reports page.
 * Kept side-effect free (except downloadCsvFile) so they are unit-testable.
 */
import type { TrendPoint } from "@/types/reports";

export interface DayAnomaly {
  date: string;
  label: string;
  kind: "rev_spike" | "exp_spike" | "net_drop";
  value: number;
  mean: number;
  severity: "high" | "medium";
  message?: string;
}

export interface MonthlyBucket {
  key: string;
  label: string;
  rev: number | null;
  exp: number | null;
  net: number | null;
}

/** % change vs baseline, or null when there is no baseline to compare against. */
export function pctGrowth(curr: number, prev: number): number | null {
  if (!Number.isFinite(curr) || !Number.isFinite(prev) || prev <= 0) return null;
  return ((curr - prev) / prev) * 100;
}

/** Mean + population std-dev for a numeric series. */
export function meanStd(values: number[]): { mean: number; std: number } {
  if (!values.length) return { mean: 0, std: 0 };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}

/** Median of a numeric series (0 for empty) — the robust centre 2σ rules lack. */
export function medianOf(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Minimum evidence before anomaly maths means anything: 14 calendar points
 * with revenue on at least 7 of them. Below that, a ±2σ flag on a handful
 * of mostly-zero days is noise dressed as insight — the page shows an
 * explicit "insufficient sample" state instead (see `anomalySample`).
 */
export const MIN_ANOMALY_POINTS = 14;
export const MIN_ANOMALY_ACTIVE_DAYS = 7;

export interface AnomalySample {
  /** Calendar points in the window. */
  points: number;
  /** Points with any revenue (closed/zero days excluded from the baseline). */
  activeDays: number;
  /** True when `detectAnomalies` is allowed to run. */
  sufficient: boolean;
}

export function anomalySample(trends: TrendPoint[]): AnomalySample {
  const activeDays = trends.filter((t) => t.rev > 0).length;
  return {
    points: trends.length,
    activeDays,
    sufficient: trends.length >= MIN_ANOMALY_POINTS && activeDays >= MIN_ANOMALY_ACTIVE_DAYS,
  };
}

/**
 * Flag statistically unusual days: revenue spikes, expense spikes (incl. 3x
 * median rule), and deep net drops. Baselines are computed over *active*
 * days (revenue > 0) so a run of closed days cannot drag the mean down
 * and make ordinary trading look like a spike. Returns [] when the sample
 * is insufficient — callers distinguish that via `anomalySample`.
 */
export function detectAnomalies(trends: TrendPoint[]): DayAnomaly[] {
  if (!anomalySample(trends).sufficient) return [];
  const active = trends.filter((t) => t.rev > 0);
  const r = meanStd(active.map((t) => t.rev));
  const e = meanStd(trends.map((t) => t.exp));
  const n = meanStd(active.map((t) => t.net));
  const medianExp = medianOf(trends.map((t) => t.exp));
  const out: DayAnomaly[] = [];
  trends.forEach((t) => {
    if (t.rev > 0 && r.std > 0 && t.rev >= r.mean + 2 * r.std) {
      out.push({
        date: t.date,
        label: t.label,
        kind: "rev_spike",
        value: t.rev,
        mean: r.mean,
        severity: t.rev >= r.mean + 3 * r.std ? "high" : "medium",
      });
    }
    const expSpike =
      (e.std > 0 && t.exp >= e.mean + 2 * e.std && t.exp > 0) ||
      (medianExp > 0 && t.exp >= medianExp * 3);
    if (expSpike) {
      out.push({
        date: t.date,
        label: t.label,
        kind: "exp_spike",
        value: t.exp,
        mean: e.mean,
        severity: medianExp > 0 && t.exp >= medianExp * 3 ? "high" : "medium",
      });
    }
    if (t.rev > 0 && n.std > 0 && t.net <= n.mean - 2 * n.std) {
      out.push({
        date: t.date,
        label: t.label,
        kind: "net_drop",
        value: t.net,
        mean: n.mean,
        severity: "medium",
      });
    }
  });
  const rank = { high: 0, medium: 1 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]).slice(0, 6);
}

/**
 * The best-trading days by net, excluding zero-revenue days: a closed day
 * with no expenses must never appear as a "top day" merely by sorting.
 */
export function selectTopDays(trends: TrendPoint[], limit = 5): TrendPoint[] {
  return trends
    .filter((point) => point.rev > 0)
    .sort((a, b) => b.net - a.net)
    .slice(0, limit);
}

/**
 * Neutralise spreadsheet formula injection: a cell whose text begins with
 * `=`, `+`, `-`, `@` or `|` is executed as a formula by Excel/Sheets when a
 * staff/exported name (customer, employee, note) starts with it. Prefixing
 * an apostrophe forces text mode. Numeric cells are untouched.
 */
export function neutralizeCsvFormula(value: string): string {
  return /^[\s\uFEFF]*[=+\-@|]/.test(value) ? `'${value}` : value;
}

/** Client-side CSV download (BOM for Arabic Excel compatibility). No backend needed. */
export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>,
): void {
  const escape = (v: string | number): string => {
    const s = typeof v === "string" ? neutralizeCsvFormula(v) : String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = `\uFEFF${headers.map(escape).join(",")}\n${rows.map((r) => r.map(escape).join(",")).join("\n")}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename.endsWith(".csv") ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export const AR_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

export function monthKeyOf(iso: string): string {
  return iso.length >= 7 ? iso.slice(0, 7) : "";
}

export type TrendGranularity = "day" | "week" | "month";

/**
 * Aggregate a daily series into chart buckets.
 *
 * - day: identity (points pass through untouched, no isBucket flag).
 * - week: consecutive 7-day chunks anchored at the window start, so a
 *   previous equal-length window produces the same bucket count and the
 *   comparison lines stay index-aligned.
 * - month: calendar-month groups keyed by YYYY-MM (counts may differ
 *   between windows; callers guard alignment by length).
 *
 * Buckets carry isBucket/rangeEnd so clicks still drill into the exact
 * underlying days via the server drilldown endpoint.
 */
export function bucketTrends(points: TrendPoint[], granularity: TrendGranularity): TrendPoint[] {
  if (granularity === "day" || points.length === 0) return points;

  const groups: TrendPoint[][] = [];
  if (granularity === "week") {
    for (let i = 0; i < points.length; i += 7) {
      groups.push(points.slice(i, i + 7));
    }
  } else {
    const byMonth = new Map<string, TrendPoint[]>();
    for (const point of points) {
      const key = monthKeyOf(point.date);
      const group = byMonth.get(key);
      if (group) group.push(point);
      else byMonth.set(key, [point]);
    }
    groups.push(...byMonth.values());
  }

  return groups.map((group) => {
    const first = group[0];
    const last = group[group.length - 1];
    if (group.length === 1) return first;
    return {
      name: first.label,
      date: first.date,
      label: first.label,
      rev: group.reduce((sum, p) => sum + p.rev, 0),
      exp: group.reduce((sum, p) => sum + p.exp, 0),
      net: group.reduce((sum, p) => sum + p.net, 0),
      isBucket: true,
      rangeEnd: last.date,
    };
  });
}

export function monthLabelAr(key: string): string {
  const [y, m] = key.split("-");
  const idx = Number(m) - 1;
  if (!y || !(idx >= 0 && idx < 12)) return key;
  return `${AR_MONTHS[idx]} ${y}`;
}

/** Last N month keys (YYYY-MM) ending at the current month, ascending. */
export function lastNMonthKeys(n: number): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}
