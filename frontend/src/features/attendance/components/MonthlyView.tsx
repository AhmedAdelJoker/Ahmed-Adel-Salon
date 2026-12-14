import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Receipt } from "lucide-react";
import api from "@/services/api";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { salonDayKey } from "@/lib/format/salonTime";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";
import { TableCard } from "@/components/shared/TableCard";
import type {
  AttendanceRecord,
  EmployeeRecord,
  WorkingHours,
} from "@/features/attendance/types";
import {
  deriveMonthlyData,
  effectiveShift,
  type TranslateFn,
} from "@/features/attendance/utils/attendance";
import { formatEmployeeMoney } from "@/features/hr/utils/helpers";

interface TrendPoint {
  date: string;
  label: string;
  present: number;
  late: number;
  absent: number;
  leave: number;
  overtime: number;
}

function trendLabel(date: string): string {
  return `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`;
}

function monthsBetween(
  startDate?: string,
  endDate?: string,
): Array<{ y: number; m: number }> {
  if (!startDate || !endDate) return [];
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return [];
  }
  const months: Array<{ y: number; m: number }> = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  while (cursor <= end && months.length <= 12) {
    months.push({ y: cursor.getFullYear(), m: cursor.getMonth() + 1 });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}

const TREND_TOOLTIP_STYLE = {
  border: "1px solid var(--line-default)",
  background: "var(--surface-overlay)",
  boxShadow: "var(--elevation-2)",
  borderRadius: 12,
  fontSize: 12,
} as const;

/** Per-employee daily-activity sparkline: 1 = punched that salon day. */
function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length === 0) {
    return <span className="text-content-tertiary">—</span>;
  }
  const W = 76;
  const H = 22;
  const P = 2;
  const px = (i: number) =>
    values.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (values.length - 1);
  const py = (v: number) => H - P - v * (H - 2 * P);
  const points = values
    .map((v, i) => `${px(i).toFixed(1)},${py(v).toFixed(1)}`)
    .join(" ");
  const presentDays = values.reduce((acc, v) => acc + v, 0);
  return (
    <svg
      width={W}
      height={H}
      role="img"
      aria-label={`${label}: ${presentDays}/${values.length}`}
      className="overflow-visible"
    >
      <polyline
        points={points}
        fill="none"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        style={{ stroke: "var(--chart-3)" }}
      />
      {values.length === 1 && (
        <circle
          cx={px(0)}
          cy={py(values[0])}
          r={2.5}
          style={{ fill: "var(--chart-3)" }}
        />
      )}
    </svg>
  );
}

export default function MonthlyView({
  processedData,
  records = [],
  startDate,
  endDate,
  refreshKey = 0,
  onSelectDay,
  employees = [],
  workingHours,
  t,
  locale = "ar-EG",
  language,
}: {
  processedData: AttendanceRecord[];
  /** Raw history-window logs feeding the fallback daily trend. */
  records?: AttendanceRecord[];
  /** Command-bar window; the trend's authoritative per-day counts
   *  (scheduled-aware absent/leave) come from /month-register for it. */
  startDate?: string;
  endDate?: string;
  /** Bump after a punch correction so the register read refetches. */
  refreshKey?: number;
  /** Chart drill-down: clicking a day bar opens that day's drawer. */
  onSelectDay?: (date: string) => void;
  /** Roster + salon hours driving the weekly overtime derivation. */
  employees?: EmployeeRecord[];
  workingHours?: WorkingHours;
  t: TranslateFn;
  locale?: string;
  language?: string;
}) {
  const rows = Array.isArray(processedData) ? processedData : [];

  // Fallback per-salon-day headcount derived from the already-fetched
  // history logs: present (any punch) + late. Used only when the
  // month-register read is unavailable or the window exceeds 12 months.
  const fallbackSeries = useMemo((): TrendPoint[] => {
    const byDay = new Map<string, { present: Set<string>; late: Set<string> }>();
    for (const rec of records) {
      const day = salonDayKey(rec.created_at);
      if (!day || rec.employee_id == null) continue;
      const id = String(rec.employee_id);
      let bucket = byDay.get(day);
      if (!bucket) {
        bucket = { present: new Set(), late: new Set() };
        byDay.set(day, bucket);
      }
      if (["in", "out", "break", "break_end"].includes(String(rec.status || ""))) {
        bucket.present.add(id);
      }
      if (rec.is_late || Number((rec as any).late_minutes || 0) > 0) {
        bucket.late.add(id);
      }
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, bucket]): TrendPoint => ({
        date,
        label: trendLabel(date),
        present: bucket.present.size,
        late: bucket.late.size,
        absent: 0,
        leave: 0,
        overtime: 0,
      }));
  }, [records]);

  // Authoritative trend from /month-register: scheduled-aware absent and
  // leave counts the punch logs alone cannot know. One read per month in
  // the command-bar window (capped at 12), closed/future days excluded.
  const trendMonths = useMemo(
    () => monthsBetween(startDate, endDate),
    [startDate, endDate],
  );
  const registerQuery = useQuery({
    queryKey: ["attendance", "trend-register", startDate, endDate, refreshKey],
    queryFn: async (): Promise<TrendPoint[]> => {
      const perMonth = await Promise.all(
        trendMonths.map(async ({ y, m }) => {
          const res = await api.get("/barber-presence/month-register", {
            params: { year: y, month: m },
          });
          const days = Array.isArray(res.data?.days) ? res.data.days : [];
          return days
            .filter(
              (d: { future?: boolean; closed?: boolean; date?: string }) =>
                !d.future &&
                !d.closed &&
                d.date &&
                (!startDate || d.date >= startDate) &&
                (!endDate || d.date <= endDate),
            )
            .map(
              (d: {
                date: string;
                present?: number;
                late?: number;
                absent?: number;
                leave?: number;
              }): TrendPoint => ({
                date: d.date,
                label: trendLabel(d.date),
                present: Number(d.present || 0),
                late: Number(d.late || 0),
                absent: Number(d.absent || 0),
                leave: Number(d.leave || 0),
                overtime: 0,
              }),
            );
        }),
      );
      return perMonth.flat().sort((a, b) => a.date.localeCompare(b.date));
    },
    enabled: trendMonths.length > 0 && trendMonths.length <= 12,
    retry: 1,
  });

  const dailySeries =
    registerQuery.data && registerQuery.data.length > 0
      ? registerQuery.data
      : fallbackSeries;
  const hasAbsent = dailySeries.some((p) => p.absent > 0);
  const hasLeave = dailySeries.some((p) => p.leave > 0);

  const handleBarClick = (_data: unknown, index: number) => {
    const point = dailySeries[index];
    if (point && onSelectDay) onSelectDay(point.date);
  };

  const [trendMode, setTrendMode] = useState<"daily" | "weekly">("daily");

  // Weekly overtime: slice the same logs into Saturday-start weeks and
  // run the shared domain derivation per slice, so the figure agrees
  // with the monthly table's overtime column definition.
  const weeklySeries = useMemo((): TrendPoint[] => {
    if (employees.length === 0) return [];
    const buckets = new Map<string, AttendanceRecord[]>();
    for (const rec of records) {
      const day = salonDayKey(rec.created_at);
      if (!day) continue;
      const [y, mo, dd] = day.split("-").map(Number);
      const base = new Date(y, mo - 1, dd);
      base.setDate(dd - ((base.getDay() + 1) % 7));
      const key = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}-${String(base.getDate()).padStart(2, "0")}`;
      const slice = buckets.get(key);
      if (slice) slice.push(rec);
      else buckets.set(key, [rec]);
    }
    return [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([weekStart, recs]): TrendPoint => {
        const derived = deriveMonthlyData(recs, employees, {
          shift: effectiveShift(workingHours),
        });
        const overtime = derived.reduce(
          (acc, r) => acc + Number(r.stats?.overtime || 0),
          0,
        );
        return {
          date: weekStart,
          label: trendLabel(weekStart),
          present: 0,
          late: 0,
          absent: 0,
          leave: 0,
          overtime: Math.round(overtime * 10) / 10,
        };
      });
  }, [records, employees, workingHours]);

  const chartSeries = trendMode === "daily" ? dailySeries : weeklySeries;
  const chartTitle =
    trendMode === "daily"
      ? t("attendance.analyticsTrendTitle")
      : t("attendance.analyticsOvertimeWeekly");

  // Per-employee presence bitmap over the trend window's days, feeding
  // the table sparklines from the same logs as the fallback series.
  const sparkByEmployee = useMemo(() => {
    const presentByEmp = new Map<string, Set<string>>();
    for (const rec of records) {
      if (!["in", "out", "break", "break_end"].includes(String(rec.status || ""))) {
        continue;
      }
      const day = salonDayKey(rec.created_at);
      if (!day || rec.employee_id == null) continue;
      const id = String(rec.employee_id);
      let set = presentByEmp.get(id);
      if (!set) {
        set = new Set();
        presentByEmp.set(id, set);
      }
      set.add(day);
    }
    const map = new Map<string, number[]>();
    for (const [id, set] of presentByEmp) {
      map.set(
        id,
        dailySeries.map((p) => (set.has(p.date) ? 1 : 0)),
      );
    }
    return map;
  }, [records, dailySeries]);
  const emptySpark = useMemo(() => dailySeries.map(() => 0), [dailySeries]);
  const { pageRows, page, setPage, total } = usePagedRows(rows, TABLE_PAGE_SIZE);
  const penaltyOf = (r: AttendanceRecord) =>
    Number((r as any).payroll?.latePenalty ?? 0);
  const totals = rows.reduce<{ hours: number; overtime: number; late: number; penalty: number }>(
    (acc, r) => {
      acc.hours += Number(r.stats?.totalHours || 0);
      acc.overtime += Number(r.stats?.overtime || 0);
      acc.late += Number(r.stats?.lateMinutes || 0);
      acc.penalty += penaltyOf(r);
      return acc;
    },
    { hours: 0, overtime: 0, late: 0, penalty: 0 },
  );

  return (
    <div
      id="attendance-panel-analytics"
      role="tabpanel"
      aria-labelledby="attendance-tab-analytics"
    >
      {chartSeries.length > 0 && (
        <section
          aria-label={chartTitle}
          className="mb-4 overflow-hidden rounded-2xl border border-line bg-raised shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-black text-content">{chartTitle}</h3>
              <div
                className="flex items-center gap-1 rounded-full border border-line bg-sunken p-0.5"
                role="group"
                aria-label={chartTitle}
              >
                {(
                  [
                    { id: "daily", label: t("attendance.trendDaily") },
                    { id: "weekly", label: t("attendance.trendWeekly") },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={trendMode === mode.id}
                    onClick={() => setTrendMode(mode.id)}
                    className={
                      trendMode === mode.id
                        ? "rounded-full bg-accent px-2.5 py-1 text-[11px] font-bold text-primary-foreground"
                        : "rounded-full px-2.5 py-1 text-[11px] font-bold text-content-secondary transition-colors hover:text-content"
                    }
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-bold text-content-secondary">
              {trendMode === "daily" ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--chart-3)" }} />
                    {t("attendance.registerPresent")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--status-warning)" }} />
                    {t("attendance.kpiLate")}
                  </span>
                  {hasAbsent && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--status-danger)" }} />
                      {t("attendance.registerAbsent")}
                    </span>
                  )}
                  {hasLeave && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--status-info)" }} />
                      {t("attendance.onLeaveToday")}
                    </span>
                  )}
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--chart-7)" }} />
                  {t("attendance.overtime")}
                </span>
              )}
            </div>
          </div>
          <div
            className={`h-[240px] px-2 py-3 ${onSelectDay && trendMode === "daily" ? "cursor-pointer" : ""}`}
            dir="ltr"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartSeries} margin={{ top: 4, right: 12, left: 0, bottom: 0 }} barGap={3}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-10" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--line-default)" }}
                  minTickGap={16}
                />
                <YAxis
                  allowDecimals={false}
                  width={30}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip contentStyle={TREND_TOOLTIP_STYLE} cursor={{ fill: "var(--surface-sunken)" }} />
                {trendMode === "daily" ? (
                  <>
                    <Bar dataKey="present" name={t("attendance.registerPresent")} fill="var(--chart-3)" radius={[4, 4, 0, 0]} maxBarSize={16} onClick={handleBarClick} />
                    <Bar dataKey="late" name={t("attendance.kpiLate")} fill="var(--status-warning)" radius={[4, 4, 0, 0]} maxBarSize={16} onClick={handleBarClick} />
                    {hasAbsent && (
                      <Bar dataKey="absent" name={t("attendance.registerAbsent")} fill="var(--status-danger)" radius={[4, 4, 0, 0]} maxBarSize={16} onClick={handleBarClick} />
                    )}
                    {hasLeave && (
                      <Bar dataKey="leave" name={t("attendance.onLeaveToday")} fill="var(--status-info)" radius={[4, 4, 0, 0]} maxBarSize={16} onClick={handleBarClick} />
                    )}
                  </>
                ) : (
                  <Bar dataKey="overtime" name={t("attendance.overtime")} fill="var(--chart-7)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      <TableCard
        title={t("attendance.analyticsTitle")}
        description={t("attendance.analyticsHint")}
        count={rows.length}
        empty={rows.length === 0}
        emptyTitle={t("attendance.analyticsUnavailable")}
        emptyDescription={t("attendance.analyticsUnavailableHint")}
        footer={
          total > TABLE_PAGE_SIZE ? (
            <Pagination
              paginator={createPaginationState({
                page,
                size: TABLE_PAGE_SIZE,
                total,
              })}
              onPageChange={setPage}
              showSizeChanger={false}
              locale={locale.startsWith("ar") ? "ar" : "en"}
            />
          ) : undefined
        }
      >
        {rows.length > 0 && (
          <>
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 sm:p-5">
              <div className="rounded-xl border border-line bg-muted/10 p-3">
                <p className="text-xs font-bold text-content-secondary">{t("attendance.kpiHours")}</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-content">{totals.hours.toFixed(1)}</p>
              </div>
              <div className="rounded-xl border border-line bg-muted/10 p-3">
                <p className="text-xs font-bold text-content-secondary">{t("attendance.lateMinutesLabel")}</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-content">{Math.round(totals.late)}</p>
              </div>
              <div className="rounded-xl border border-line bg-muted/10 p-3">
                <p className="text-xs font-bold text-content-secondary">{t("attendance.overtime")}</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-content">{totals.overtime.toFixed(1)}</p>
              </div>
              <div className="rounded-xl border border-danger-soft bg-danger-soft p-3">
                <p className="flex items-center gap-1.5 text-xs font-bold text-danger">
                  <Receipt size={12} /> {t("attendance.kpiPenaltyTotal")}
                </p>
                <p className="mt-1 text-2xl font-black tabular-nums text-danger">
                  {formatEmployeeMoney(totals.penalty, locale, language)}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-start text-xs font-bold text-content-secondary">
                    <th className="px-2 py-2 text-start">{t("attendance.colEmployee")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.kpiHours")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.lateMinutesLabel")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.overtime")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.colPenalty")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.score")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.activityTrend")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pageRows.map((r) => (
                    <tr key={String(r.employee_id ?? r.id)}>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-2">
                          <EmployeeAvatar name={r.employee_name || r.full_name || "—"} size="xs" shape="circle" />
                          <span className="font-bold text-content">{r.employee_name || r.full_name || "—"}</span>
                        </div>
                      </td>
                      <td className="px-2 py-2 tabular-nums font-semibold">{Number(r.stats?.totalHours || 0).toFixed(1)}</td>
                      <td className="px-2 py-2 tabular-nums font-semibold">{Number(r.stats?.lateMinutes || 0)}</td>
                      <td className="px-2 py-2 tabular-nums font-semibold">{Number(r.stats?.overtime || 0).toFixed(1)}</td>
                      <td className="px-2 py-2 text-danger">
                        {penaltyOf(r) > 0 ? formatEmployeeMoney(penaltyOf(r), locale, language) : "—"}
                      </td>
                      <td className="px-2 py-2 font-semibold">{r.ai?.score != null ? `${r.ai.score}` : "—"}</td>
                      <td className="px-2 py-2">
                        <Sparkline
                          values={
                            sparkByEmployee.get(String(r.employee_id ?? r.id)) ??
                            emptySpark
                          }
                          label={`${t("attendance.activityTrend")} — ${r.employee_name || r.full_name || ""}`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </TableCard>
    </div>
  );
}
