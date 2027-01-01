import { useMemo } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  CalendarCheck2,
  CalendarDays,
  CalendarRange,
  Clock3,
  Landmark,
  PieChart as PieChartIcon,
  TrendingDown,
  TrendingUp,
  XCircle,
  Zap,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { ChartCard } from "@/components/shared/DisplayComponents";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import { chartColor } from "@/lib/core/chart";
import { SYSTEM_LINKS } from "@/features/expenses";
import type {
  ExpensePeriodAnalytics,
  ExpensePeriodComparison,
  ExpensePeriodView,
  ExpenseSummary,
  ExpenseYearMonthRow,
} from "@/types/expenses";
import { parseDayKey, salonDayKey } from "@/lib/format/salonTime";
import { ExpenseBudgetsPanel } from "./ExpenseBudgetsPanel";

const LINK_TINTS: Record<string, { tile: string; chip: string; rail: string }> = {
  inventory: { tile: "bg-success-soft text-success border-success/25", chip: "bg-success-soft text-success border-success/30", rail: "bg-success" },
  payroll: { tile: "bg-info-soft text-info border-info/25", chip: "bg-info-soft text-info border-info/30", rail: "bg-info" },
  cashbox: { tile: "bg-warning-soft text-warning border-warning/25", chip: "bg-warning-soft text-warning border-warning/30", rail: "bg-warning" },
  invoices: { tile: "bg-accent-soft text-content-accent border-accent/20", chip: "bg-accent-soft text-content-accent border-accent/25", rail: "bg-accent" },
};

const tooltipStyle = { borderRadius: 16, border: "1px solid var(--line-default)", fontWeight: 800, fontSize: 12 };

export interface ExpensesAnalyticsProps {
  summary: ExpenseSummary | null;
  summaryAvailable: boolean;
  loading: boolean;
  categoryData: Array<{ name: string; value: number; color: string }>;
  paymentData: Array<{ name: string; value: number; count?: number }>;
  periodAnalytics: ExpensePeriodAnalytics | null;
  analyticsLoading: boolean;
  analyticsMonth: string;
  onAnalyticsMonthChange: (month: string) => void;
  onSystemLinkClick: (href: string) => void;
  onStatusInspect: (status: string) => void;
  canManageBudgets?: boolean;
  budgetCategoryOptions?: Array<{ value: string; labelAr?: string }>;
}

export function ExpensesAnalytics({
  summary,
  summaryAvailable,
  loading,
  categoryData,
  paymentData,
  periodAnalytics,
  analyticsLoading,
  analyticsMonth,
  onAnalyticsMonthChange,
  onSystemLinkClick,
  onStatusInspect,
  canManageBudgets = false,
  budgetCategoryOptions,
}: ExpensesAnalyticsProps) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const pieTotal = categoryData.reduce((sum, item) => sum + Number(item.value || 0), 0);
  const sortedCategories = [...categoryData].sort((a, b) => b.value - a.value);
  const topCategories = sortedCategories.slice(0, 6);
  const otherCategories = sortedCategories.slice(6).reduce((sum, item) => sum + item.value, 0);
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 0 });
  const status = summary?.status_breakdown || {};
  const statusRows = [
    { key: "approved", label: t("expenses.statusApproved"), count: Number(status.approved?.count ?? 0), amount: Number(status.approved?.amount ?? 0), dot: "bg-success", icon: BadgeCheck },
    { key: "pending_audit", label: t("expenses.statusPending"), count: Number(status.pending_audit?.count ?? 0), amount: Number(status.pending_audit?.amount ?? 0), dot: "bg-warning", icon: Clock3 },
    { key: "rejected", label: t("expenses.statusRejected"), count: Number(status.rejected?.count ?? 0), amount: Number(status.rejected?.amount ?? 0), dot: "bg-danger", icon: XCircle },
    { key: "cancelled", label: t("expenses.cancelled"), count: Number(status.cancelled?.count ?? 0), amount: Number(status.cancelled?.amount ?? 0), dot: "bg-content-tertiary", icon: XCircle },
  ];

  const selectedMonthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(new Date(`${analyticsMonth}-01T12:00:00`));

  const monthLabel = (key: string, style: "short" | "long" = "short") => {
    const [year, month] = key.split("-").map(Number);
    if (!year || !month) return key;
    return new Intl.DateTimeFormat(locale, style === "short" ? { month: "short" } : { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
  };
  const fmtDay = (iso: string) => {
    const parsed = parseDayKey(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(parsed);
  };

  const quarterMonths = useMemo(() => {
    if (!periodAnalytics) return [];
    const quarterStartMonth = Number(periodAnalytics.quarter_view.start.slice(5, 7));
    return (periodAnalytics.year_view.months ?? []).filter((row) => {
      const month = Number(row.key.slice(5, 7));
      return month >= quarterStartMonth && month < quarterStartMonth + 3;
    });
  }, [periodAnalytics]);

  const yearMonths = useMemo(() => {
    if (!periodAnalytics) return [];
    return (periodAnalytics.year_view.months ?? []).map((row) => ({
      ...row,
      label: monthLabel(row.key),
    }));
  }, [periodAnalytics, locale]);

  if (!summaryAvailable) {
    return (
      <section className="space-y-5" aria-labelledby="expenses-analytics-title">
        <div>
          <h2 id="expenses-analytics-title" className="font-display text-lg font-bold tracking-tight text-content">{t("expenses.analyticsTitle")}</h2>
          <p className="mt-1 text-label-sm font-bold text-content-secondary">{t("expenses.analyticsSubtitle")}</p>
        </div>
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-line bg-sunken/50 p-5 text-sm font-bold text-content-secondary">
          <AlertTriangle size={18} className="shrink-0 text-warning" aria-hidden="true" />
          {loading ? t("finRep.loading") : t("expenses.summaryUnavailable")}
        </div>
      </section>
    );
  }

  const comparisonTone = (comparison: ExpensePeriodComparison) => {
    const change = Number(comparison.change_amount || 0);
    if (change > 0) return { badge: "border-danger-line bg-danger-soft text-danger", amount: "text-danger", icon: TrendingUp };
    if (change < 0) return { badge: "border-success-line bg-success-soft text-success", amount: "text-success", icon: TrendingDown };
    return { badge: "text-content-secondary", amount: "text-content-tertiary", icon: Clock3 };
  };

  const ComparisonCard = ({ label, comparison }: { label: string; comparison: ExpensePeriodComparison }) => {
    const tone = comparisonTone(comparison);
    const Icon = tone.icon;
    return (
      <article className="rounded-2xl border border-line bg-sunken/40 p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-black text-content-secondary">{label}</p>
          <Badge variant="outline" className={cn("rounded-full text-[12px] font-black tabular-nums", tone.badge)} dir="ltr">
            {comparison.change_percent == null ? t("expenses.noBaseline") : `${comparison.change_percent > 0 ? "+" : ""}${comparison.change_percent}%`}
          </Badge>
        </div>
        <p className="mt-3 text-base font-black tabular-nums text-content" dir="ltr">{formatCurrency(comparison.amount)}</p>
        <p className="mt-1 text-[12px] font-bold text-content-tertiary">{monthLabel(comparison.key, "long")} · {fmtDay(comparison.start)} — {fmtDay(comparison.end)}</p>
        <p className={cn("mt-2 inline-flex items-center gap-1 text-[12px] font-black tabular-nums", tone.amount)} dir="ltr">
          <Icon size={11} aria-hidden="true" />
          {comparison.change_amount > 0 ? "+" : ""}{formatCurrency(comparison.change_amount)}
        </p>
      </article>
    );
  };

  const PeriodHero = ({ view }: { view: ExpensePeriodView }) => {
    const perDay = view.days > 0 ? view.current.amount / view.days : 0;
    return (
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent/20 bg-gradient-to-br from-accent/10 via-raised to-raised p-5">
        <div className="min-w-0">
          <p className="text-[12px] font-black uppercase tracking-[0.16em] text-content-tertiary">{t("expenses.approvedPeriodSpend")}</p>
          <p className="mt-1 text-2xl font-black tabular-nums text-content" dir="ltr">{formatCurrency(view.current.amount)}</p>
          <p className="mt-1 text-[12px] font-bold text-content-secondary">
            {t("expenses.periodWindow", { start: fmtDay(view.current.start), end: fmtDay(view.current.end) })}
            <span aria-hidden="true"> · </span>
            {formatNumber(view.current.count)} {t("expenses.recordsSuffix")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="rounded-full text-[12px] font-black tabular-nums">
            {view.days} {t("expenses.daysSuffix")}
          </Badge>
          <Badge variant="outline" className={cn("rounded-full text-[12px] font-black", view.complete ? "border-success-line bg-success-soft text-success" : "border-warning-line bg-warning-soft text-warning-content")}>
            {view.complete ? t("expenses.periodComplete") : t("expenses.periodInProgress")}
          </Badge>
          <Badge variant="outline" className="rounded-full text-[12px] font-black tabular-nums text-content-secondary">
            {t("expenses.averagePerDay")}: <span dir="ltr">{formatCurrency(perDay)}</span>
          </Badge>
        </div>
      </div>
    );
  };

  const AnalyticsSkeleton = ({ rows = 2 }: { rows?: number }) => (
    <div aria-busy="true" className="space-y-3">
      <div className="h-24 animate-pulse rounded-2xl border border-line bg-sunken/60" />
      <div className={cn("grid gap-3", rows > 1 ? "md:grid-cols-2" : "")}>
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="h-32 animate-pulse rounded-2xl border border-line bg-sunken/40" />
        ))}
      </div>
    </div>
  );

  const yearChange = (row: ExpenseYearMonthRow) => {
    if (row.future || row.previous_year_amount == null) return null;
    return row.change_percent;
  };

  return (
    <section className="space-y-5" aria-labelledby="expenses-analytics-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="expenses-analytics-title" className="font-display text-lg font-bold tracking-tight text-content">{t("expenses.analyticsTitle")}</h2>
          <p className="mt-1 text-label-sm font-bold text-content-secondary">{t("expenses.analyticsSubtitle")}</p>
        </div>
        <label className="space-y-1 text-[12px] font-black text-content-tertiary" htmlFor="expense-analytics-month">
          {t("expenses.analyticsMonthLabel")}
          <input
            id="expense-analytics-month"
            type="month"
            value={analyticsMonth}
            max={salonDayKey(new Date()).slice(0, 7)}
            onChange={(event) => { if (event.target.value) onAnalyticsMonthChange(event.target.value); }}
            className="block h-11 rounded-xl border border-line bg-sunken px-3 text-xs font-black text-content outline-none focus:border-accent"
          />
        </label>
      </div>

      <Tabs defaultValue="month" className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1.5 rounded-2xl border border-line bg-raised p-1.5 shadow-soft">
          <TabsTrigger value="month" className="min-h-11 gap-2 text-xs font-bold">
            <CalendarDays size={15} /> {t("expenses.tabMonth")}
          </TabsTrigger>
          <TabsTrigger value="quarter" className="min-h-11 gap-2 text-xs font-bold">
            <CalendarRange size={15} /> {t("expenses.tabQuarter")}
          </TabsTrigger>
          <TabsTrigger value="year" className="min-h-11 gap-2 text-xs font-bold">
            <CalendarCheck2 size={15} /> {t("expenses.tabYear")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="month" className="mt-0 space-y-3">
          {analyticsLoading && !periodAnalytics ? <AnalyticsSkeleton /> : periodAnalytics ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-black text-content">{selectedMonthLabel}</p>
                <p className="text-[12px] font-bold text-content-tertiary">{t("expenses.monthsIsolatedHint")}</p>
              </div>
              <PeriodHero view={periodAnalytics.month_view} />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <ComparisonCard label={t("expenses.comparePrevMonth")} comparison={periodAnalytics.month_view.previous} />
                <ComparisonCard label={t("expenses.compareSameMonthLastYear")} comparison={periodAnalytics.month_view.year_ago} />
              </div>
            </>
          ) : (
            <p className="rounded-2xl border border-line bg-sunken/50 p-5 text-sm font-bold text-content-secondary">{t("expenses.analyticsUnavailable")}</p>
          )}
        </TabsContent>

        <TabsContent value="quarter" className="mt-0 space-y-3">
          {analyticsLoading && !periodAnalytics ? <AnalyticsSkeleton /> : periodAnalytics ? (
            <>
              <PeriodHero view={periodAnalytics.quarter_view} />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <ComparisonCard label={t("expenses.comparePrevQuarter")} comparison={periodAnalytics.quarter_view.previous} />
                <ComparisonCard label={t("expenses.compareSameQuarterLastYear")} comparison={periodAnalytics.quarter_view.year_ago} />
              </div>
              {quarterMonths.length > 0 && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {quarterMonths.map((row) => (
                    <div key={row.key} className="rounded-xl border border-line bg-raised px-3 py-2.5">
                      <p className="text-[12px] font-black text-content-tertiary">{monthLabel(row.key, "long")}</p>
                      <p className="mt-1 text-sm font-black tabular-nums text-content" dir="ltr">{row.future ? "—" : formatCurrency(row.amount)}</p>
                      <p className="text-[11px] font-bold text-content-tertiary">{row.future ? t("expenses.monthNotStarted") : `${formatNumber(row.count)} ${t("expenses.recordsSuffix")}`}</p>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="rounded-2xl border border-line bg-sunken/50 p-5 text-sm font-bold text-content-secondary">{t("expenses.analyticsUnavailable")}</p>
          )}
        </TabsContent>

        <TabsContent value="year" className="mt-0 space-y-3">
          {analyticsLoading && !periodAnalytics ? <AnalyticsSkeleton rows={1} /> : periodAnalytics ? (
            <>
              <PeriodHero view={periodAnalytics.year_view} />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <ComparisonCard label={t("expenses.comparePrevYear")} comparison={periodAnalytics.year_view.previous} />
                <article className="rounded-2xl border border-line bg-sunken/40 p-4">
                  <p className="text-[11px] font-black text-content-secondary">{t("expenses.yearAtGlance")}</p>
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px] font-bold text-content-tertiary">
                    <div className="rounded-xl bg-raised px-3 py-2">
                      <dt>{t("expenses.highestMonth")}</dt>
                      <dd className="mt-1 text-xs font-black text-content">{yearMonths.filter((row) => !row.future).reduce((best, row) => row.amount > (best?.amount ?? -1) ? row : best, yearMonths[0])?.label || "—"}</dd>
                    </div>
                    <div className="rounded-xl bg-raised px-3 py-2">
                      <dt>{t("expenses.lowestMonth")}</dt>
                      <dd className="mt-1 text-xs font-black text-content">{yearMonths.filter((row) => !row.future).reduce((low, row) => row.amount < (low?.amount ?? Infinity) ? row : low, yearMonths[0])?.label || "—"}</dd>
                    </div>
                    <div className="rounded-xl bg-raised px-3 py-2">
                      <dt>{t("expenses.monthsRecorded")}</dt>
                      <dd className="mt-1 text-xs font-black text-content">{formatNumber(yearMonths.filter((row) => !row.future && row.count > 0).length)} / 12</dd>
                    </div>
                    <div className="rounded-xl bg-raised px-3 py-2">
                      <dt>{t("expenses.lastYearTotal")}</dt>
                      <dd className="mt-1 text-xs font-black text-content" dir="ltr">{formatCurrency(periodAnalytics.year_view.previous.amount)}</dd>
                    </div>
                  </dl>
                </article>
              </div>

              <div className="rounded-2xl border border-line bg-raised p-4 shadow-soft">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-content">{t("expenses.monthByMonthTitle")}</h3>
                    <p className="mt-0.5 text-[12px] font-bold text-content-tertiary">{t("expenses.monthByMonthSub")}</p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-black text-content-secondary">
                    <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />{t("expenses.thisYear")}</span>
                    <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-line-strong" aria-hidden="true" />{t("expenses.lastYear")}</span>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={yearMonths} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-10" vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 9.5, fontWeight: 700 }} interval={0} />
                    <YAxis hide />
                    <Tooltip
                      cursor={{ fill: "var(--surface-hover)" }}
                      contentStyle={tooltipStyle}
                      formatter={(value, name) => [
                        formatCurrency(Number(value)),
                        name === "amount" ? t("expenses.thisYear") : t("expenses.lastYear"),
                      ]}
                    />
                    <Bar dataKey="previous_year_amount" fill="var(--line-strong)" radius={[5, 5, 2, 2]} maxBarSize={16} />
                    <Bar dataKey="amount" fill="var(--accent-500)" radius={[5, 5, 2, 2]} maxBarSize={16}>
                      <LabelList dataKey="amount" position="top" formatter={(value: number) => value > 0 ? compact.format(value) : ""} style={{ fill: "var(--content-secondary)", fontSize: 8.5, fontWeight: 800 }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-line text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                        <th className="px-2 py-2 text-start">{t("expenses.colMonth")}</th>
                        <th className="px-2 py-2 text-end">{t("expenses.thisYear")}</th>
                        <th className="px-2 py-2 text-end">{t("expenses.lastYear")}</th>
                        <th className="px-2 py-2 text-end">{t("expenses.colChange")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {yearMonths.map((row) => {
                        const change = yearChange(row);
                        return (
                          <tr key={row.key} className="border-b border-line/60 last:border-0 hover:bg-sunken/40">
                            <td className="px-2 py-2 font-bold text-content">{monthLabel(row.key, "long")}</td>
                            <td className="px-2 py-2 text-end font-black tabular-nums text-content" dir="ltr">{row.future ? "—" : formatCurrency(row.amount)}</td>
                            <td className="px-2 py-2 text-end font-bold tabular-nums text-content-secondary" dir="ltr">{row.previous_year_amount == null ? "—" : formatCurrency(row.previous_year_amount)}</td>
                            <td className={cn("px-2 py-2 text-end font-black tabular-nums", change == null ? "text-content-tertiary" : change > 0 ? "text-danger" : change < 0 ? "text-success" : "text-content-secondary")} dir="ltr">
                              {change == null ? "—" : `${change > 0 ? "+" : ""}${change}%`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <p className="rounded-2xl border border-line bg-sunken/50 p-5 text-sm font-bold text-content-secondary">{t("expenses.analyticsUnavailable")}</p>
          )}
        </TabsContent>
      </Tabs>

      <ExpenseBudgetsPanel
        month={analyticsMonth}
        canManage={canManageBudgets}
        categoryOptions={budgetCategoryOptions}
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {statusRows.map((row) => (
          <button
            key={row.key}
            type="button"
            onClick={() => onStatusInspect(row.key)}
            className="focus-ring flex min-h-28 min-w-0 flex-col justify-between rounded-2xl border border-line bg-raised p-4 text-start shadow-soft transition-colors hover:border-accent/40 hover:bg-sunken/40"
            aria-label={t("expenses.inspectStatus", { status: row.label, count: row.count })}
          >
            <span className="flex w-full items-center justify-between gap-2 text-label-sm font-bold text-content-secondary">
              <span className="inline-flex min-w-0 items-center gap-2">
                <row.icon size={15} aria-hidden="true" />
                <span className="truncate">{row.label}</span>
              </span>
              <span className={cn("h-2 w-2 shrink-0 rounded-full", row.dot)} aria-hidden="true" />
            </span>
            <span className="mt-3 block truncate font-display text-lg font-bold tabular-nums text-content" dir="ltr" title={formatCurrency(row.amount)}>
              {formatCurrency(row.amount)}
            </span>
            <span className="text-label-sm font-bold text-content-tertiary">{formatNumber(row.count)} {t("expenses.recordsSuffix")}</span>
          </button>
        ))}
      </div>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-12" aria-labelledby="expenses-linkage-title">
        <div className="relative overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent-strong via-accent to-accent-strong p-5 text-primary-foreground shadow-premium xl:col-span-4">
          <div aria-hidden="true" className="pointer-events-none absolute -top-16 end-[-15%] h-48 w-48 rounded-full bg-white/10 blur-3xl" />
          <Landmark aria-hidden="true" size={110} strokeWidth={0.7} className="pointer-events-none absolute -bottom-6 -end-6 text-white/10" />
          <div className="relative flex h-full flex-col justify-between gap-5">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-white/90">
                <Zap size={10} aria-hidden="true" /> {t("expenses.autoIntegration")}
              </span>
              <h3 id="expenses-linkage-title" className="mt-3 text-lg font-black leading-snug text-white">{t("expenses.linkageTitle")}</h3>
              <p className="mt-1.5 max-w-[34ch] text-[11px] font-bold leading-relaxed text-white/80">{t("expenses.linkageSubtitle")}</p>
            </div>
            <p className="flex items-center gap-2 border-t border-white/15 pt-3 text-[12px] font-black text-white/75">{t("expenses.linkageNote")}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:col-span-8">
          {SYSTEM_LINKS.map((link) => {
            const tint = LINK_TINTS[link.key];
            return (
              <button
                key={link.key}
                type="button"
                onClick={() => onSystemLinkClick(link.href)}
                className="focus-ring group relative min-h-36 min-w-0 overflow-hidden rounded-2xl border border-line bg-raised p-4 text-start shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-elev2"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border", tint.tile)}><link.icon size={19} aria-hidden="true" /></span>
                  <ArrowUpRight size={15} aria-hidden="true" className="text-content-tertiary" />
                </span>
                <span className="mt-3 flex items-center gap-2 text-label-sm font-black text-content">
                  {t(`expenses.systemLinks.${link.key}Label`)}
                  <span className={cn("inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[8px] font-black", tint.chip)}><Zap size={8} aria-hidden="true" />{t("expenses.linkAuto")}</span>
                </span>
                <span className="mt-1 block text-[12px] font-bold leading-snug text-content-secondary line-clamp-2">{t(`expenses.systemLinks.${link.key}Desc`)}</span>
                <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-0.5 opacity-60", tint.rail)} />
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard
          title={t("expenses.categoryDistribution")}
          subtitle={t("expenses.categoryDistributionSub")}
          badge={<Badge variant="outline" className="rounded-full text-[12px] font-black"><PieChartIcon size={11} className="me-1" aria-hidden="true" /><span dir="ltr">{formatCurrency(pieTotal)}</span></Badge>}
          data={categoryData}
          height={300}
          emptyTitle={t("expenses.noCategoryData")}
          emptyHint={t("expenses.noCategoryDataHint")}
        >
          <div className="flex h-full flex-col">
            <div className="relative">
              <ResponsiveContainer width="100%" height={196}>
                <PieChart margin={{ top: 4, right: 0, bottom: 4, left: 0 }}>
                  <Pie data={categoryData} cx="50%" cy="50%" innerRadius={56} outerRadius={84} paddingAngle={4} dataKey="value" stroke="var(--surface-raised)" strokeWidth={3}>
                    {categoryData.map((entry, index) => <Cell key={`category-${index}`} fill={entry.color} aria-label={`${entry.name}: ${formatCurrency(entry.value)}`} />)}
                  </Pie>
                  <Tooltip formatter={(value, name) => [formatCurrency(Number(value)), name]} contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[11px] font-black uppercase tracking-[0.18em] text-content-tertiary">{t("expenses.chartCenterLabel")}</span>
                <span className="mt-0.5 text-lg font-black tabular-nums text-content" dir="ltr">{formatCurrency(pieTotal)}</span>
              </div>
            </div>
            <div className="mt-2 max-h-24 space-y-1 overflow-y-auto pe-1">
              {topCategories.map((row) => (
                <div key={row.name} className="flex items-center gap-2 text-[12px]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                  <span className="min-w-0 flex-1 truncate font-bold text-content-secondary">{row.name}</span>
                  <span dir="ltr" className="tabular-nums font-black text-content">{formatCurrency(row.value)}</span>
                  <span className="w-9 text-end tabular-nums text-content-tertiary">{((row.value / pieTotal) * 100).toFixed(0)}%</span>
                </div>
              ))}
              {otherCategories > 0 && (
                <div className="flex items-center gap-2 text-[12px]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-sunken" />
                  <span className="min-w-0 flex-1 truncate font-bold text-content-secondary">{t("expenses.chartOthers")}</span>
                  <span dir="ltr" className="tabular-nums font-black text-content">{formatCurrency(otherCategories)}</span>
                  <span className="w-9 text-end tabular-nums text-content-tertiary">{((otherCategories / pieTotal) * 100).toFixed(0)}%</span>
                </div>
              )}
            </div>
          </div>
        </ChartCard>

        <ChartCard
          title={t("expenses.paymentMethodsChart")}
          subtitle={t("expenses.paymentMethodsChartSub")}
          badge={<Badge variant="outline" className="rounded-full text-[12px] font-black">{t("expenses.paymentMethodsCount", { count: paymentData.length })}</Badge>}
          data={paymentData}
          height={300}
          emptyTitle={t("expenses.noPaymentData")}
          emptyHint={t("expenses.noPaymentDataHint")}
        >
          <ResponsiveContainer width="100%" height={288}>
            <BarChart data={paymentData} margin={{ top: 18, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-10" vertical={false} />
              <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 10, fontWeight: 800 }} interval={0} />
              <YAxis hide domain={[0, (max: number) => max * 1.15]} />
              <Tooltip cursor={{ fill: "var(--surface-hover)" }} formatter={(value, _name, entry) => [formatCurrency(Number(value)), `${(entry?.payload as { count?: number }).count ?? 0} ${t("expenses.recordsSuffix")}`]} contentStyle={tooltipStyle} />
              <Bar dataKey="value" radius={[10, 10, 4, 4]} maxBarSize={56}>
                {paymentData.map((entry, index) => <Cell key={`payment-${index}`} fill={chartColor(index)} />)}
                <LabelList dataKey="value" position="top" formatter={(value: number) => compact.format(value)} style={{ fill: "var(--content-primary)", fontSize: 10, fontWeight: 900 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title={t("expenses.statusBreakdownLabel")}
          subtitle={t("expenses.statusBreakdownSub")}
          badge={<Badge variant="outline" className="rounded-full text-[12px] font-black">{formatNumber(statusRows.reduce((sum, row) => sum + row.count, 0))} {t("expenses.recordsSuffix")}</Badge>}
          data={statusRows}
          height={300}
          emptyTitle={t("expenses.noStatusData")}
          emptyHint={t("expenses.noStatusDataHint")}
        >
          <div className="space-y-2.5 p-1">
            {statusRows.map((row) => {
              const max = Math.max(...statusRows.map((item) => item.amount), 1);
              return (
                <button key={row.key} type="button" onClick={() => onStatusInspect(row.key)} className="group w-full rounded-xl px-2 py-2 text-start transition-colors hover:bg-sunken/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40">
                  <span className="flex items-center justify-between gap-2 text-[12px] font-black text-content-secondary">
                    <span className="inline-flex items-center gap-1.5"><span className={cn("h-2 w-2 rounded-full", row.dot)} aria-hidden="true" />{row.label}</span>
                    <span className="tabular-nums" dir="ltr">{formatCurrency(row.amount)}</span>
                  </span>
                  <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-sunken">
                    <span className={cn("block h-full rounded-full transition-all", row.dot)} style={{ width: `${Math.max((row.amount / max) * 100, row.amount > 0 ? 4 : 0)}%` }} />
                  </span>
                  <span className="mt-1 block text-[11px] font-bold text-content-tertiary">{formatNumber(row.count)} {t("expenses.recordsSuffix")}</span>
                </button>
              );
            })}
          </div>
        </ChartCard>
      </div>
    </section>
  );
}

export default ExpensesAnalytics;
