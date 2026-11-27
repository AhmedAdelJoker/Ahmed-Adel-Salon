import { TrendingUp, TrendingDown, ArrowUpRight, Hourglass, Landmark, Zap, CheckCircle2, PieChart as PieChartIcon } from "lucide-react";
import {
  ChartCard,
} from "@/components/shared/DisplayComponents";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  LabelList,
} from "recharts";
import { SYSTEM_LINKS } from "@/features/expenses/constants";
import type { ExpenseSummary, ExpenseTrendPoint } from "@/types/expenses";

/** Per-module tint + accent rail, all from the shared token set. */
const LINK_TINTS: Record<string, { tile: string; chip: string; rail: string }> = {
  inventory: { tile: "bg-success-soft text-success border-success/25", chip: "bg-success-soft text-success border-success/30", rail: "bg-success" },
  payroll:   { tile: "bg-info-soft text-info border-info/25",         chip: "bg-info-soft text-info border-info/30",         rail: "bg-info" },
  cashbox:   { tile: "bg-warning-soft text-warning border-warning/25", chip: "bg-warning-soft text-warning border-warning/30", rail: "bg-warning" },
  invoices:  { tile: "bg-primary-soft text-primary border-primary/20", chip: "bg-primary-soft text-primary border-primary/25", rail: "bg-primary" },
};

interface ExpensesSummaryCardsProps {
  summary: ExpenseSummary | null;
  hasActiveFilters: boolean;
  categoryData: Array<{ name: string; value: number; color: string }>;
  paymentData: Array<{ name: string; value: number }>;
  trend: ExpenseTrendPoint[];
  onSystemLinkClick: (href: string) => void;
  onReviewPending: () => void;
}

export function ExpensesSummaryCards({
  summary,
  hasActiveFilters,
  categoryData,
  paymentData,
  trend,
  onSystemLinkClick,
  onReviewPending,
}: ExpensesSummaryCardsProps) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const monthLabel = (key: string) => {
    const [y, m] = key.split("-").map(Number);
    return new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(y, (m ?? 1) - 1, 1));
  };
  const trendData = (trend || []).map((p) => ({ ...p, label: monthLabel(p.month) }));
  const trendTotal = trendData.reduce((s, p) => s + p.total, 0);
  const pieTotal = categoryData.reduce((s, c) => s + Number(c.value || 0), 0);
  const sortedCategories = [...categoryData].sort((a, b) => b.value - a.value);
  const topCategories = sortedCategories.slice(0, 6);
  const restOfCategories = sortedCategories.slice(6).reduce((s, c) => s + c.value, 0);
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  const pendingCount = Number(summary?.pending_count ?? 0);
  const pendingTotal = Number(summary?.pending_total ?? 0);

  return (
    <>
      {/* Expense ↔ system linkage — brand panel + four live integration cards */}
      <section aria-labelledby="expenses-linkage-title" className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary-strong via-primary to-primary-strong p-5 text-primary-foreground shadow-premium xl:col-span-4">
          <div aria-hidden="true" className="pointer-events-none absolute -top-16 end-[-15%] h-48 w-48 rounded-full bg-white/10 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.08]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.4) 1px, transparent 0)", backgroundSize: "22px 22px" }} />
          <Landmark aria-hidden="true" size={110} strokeWidth={0.7} className="pointer-events-none absolute -bottom-6 -end-6 text-white/10" />
          <div className="relative flex h-full flex-col justify-between gap-5">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.2em] text-white/90"><Zap size={10} /> {t("expenses.autoIntegration")}</span>
                <span className="inline-flex items-center gap-1 text-[9px] font-black text-white/80"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" />{t("expenses.linkLive")}</span>
              </div>
              <h3 id="expenses-linkage-title" className="mt-3 text-lg font-black leading-snug text-white">{t("expenses.linkageTitle")}</h3>
              <p className="mt-1.5 max-w-[34ch] text-[11px] font-bold leading-relaxed text-white/80">{t("expenses.linkageSubtitle")}</p>
            </div>
            <div className="relative flex items-center gap-2 border-t border-white/15 pt-3 text-[10px] font-black text-white/75">
              <CheckCircle2 size={12} className="shrink-0" />
              <span>{t("expenses.linkageNote")}</span>
            </div>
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
                className="group relative overflow-hidden rounded-2xl border border-line bg-raised p-4 text-start transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-premium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border", tint.tile)}>
                    <link.icon size={19} strokeWidth={2.2} />
                  </span>
                  <ArrowUpRight size={15} className="mt-0.5 shrink-0 text-content-secondary transition-all duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <span className="text-[12px] font-black text-content">{t(`expenses.systemLinks.${link.key}Label`)}</span>
                  <span className={cn("inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider", tint.chip)}><Zap size={8} />{t("expenses.linkAuto")}</span>
                </div>
                <p className="mt-1 text-[10px] font-bold leading-snug text-content-secondary line-clamp-2">{t(`expenses.systemLinks.${link.key}Desc`)}</p>
                <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-0.5 opacity-60", tint.rail)} />
              </button>
            );
          })}
        </div>
      </section>

      {pendingCount > 0 && (
        <button
          type="button"
          onClick={onReviewPending}
          role="status"
          className="flex w-full flex-wrap items-center gap-3 rounded-2xl border border-warning/40 bg-gradient-to-l from-warning-soft to-warning-soft px-4 py-3 text-start text-[11px] font-black text-warning-content transition-all hover:border-warning/60 hover:shadow-md"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-warning text-primary-foreground"><Hourglass size={16} /></span>
          <span className="min-w-0">
            <span className="block">{t("expenses.pendingRibbon", { count: pendingCount, amount: formatCurrency(pendingTotal) })}</span>
            <span className="mt-0.5 block text-[10px] font-bold text-warning-content/80">{t("expenses.pendingRibbonHint")}</span>
          </span>
          <span className="ms-auto inline-flex shrink-0 items-center gap-1 rounded-xl border border-warning/40 bg-raised/70 px-3 py-1.5 text-[10px] font-black text-warning-content">{t("expenses.reviewPending")} <ArrowUpRight size={12} /></span>
        </button>
      )}

      {/* Charts: donut (split + legend) · payment mix (labeled bars) · 12-month trajectory */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <ChartCard title={t("expenses.categoryDistribution")} subtitle={t("expenses.categoryDistributionSub")}
          badge={<Badge variant="outline" className="rounded-full text-[10px] font-black whitespace-nowrap"><PieChartIcon size={11} className="me-1" />{formatCurrency(pieTotal)}</Badge>}
          data={categoryData} height={300} emptyTitle={t("expenses.noCategoryData")} emptyHint={t("expenses.noCategoryDataHint")}>
          <div className="flex h-full flex-col">
            <div className="relative">
              <ResponsiveContainer width="100%" height={196}>
                <PieChart margin={{ top: 4, right: 0, bottom: 4, left: 0 }}>
                  <Pie data={categoryData} cx="50%" cy="50%" innerRadius={56} outerRadius={84} paddingAngle={4} dataKey="value" stroke="var(--surface-raised)" strokeWidth={3}>
                    {categoryData.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
                  </Pie>
                  <Tooltip formatter={(value, name) => [formatCurrency(value), name]} contentStyle={{ borderRadius: 16, border: "1px solid var(--border)", fontWeight: 800, fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[9px] font-black uppercase tracking-[0.18em] text-content-secondary">{t("expenses.chartCenterLabel")}</span>
                <span className="mt-0.5 text-lg font-black tabular-nums tracking-tight text-content">{formatCurrency(pieTotal)}</span>
              </div>
            </div>
            <div className="mt-2 max-h-24 space-y-1 overflow-y-auto pe-1">
              {topCategories.map((row) => {
                const pct = pieTotal > 0 ? (row.value / pieTotal) * 100 : 0;
                return (
                  <div key={row.name} className="flex items-center gap-2 text-[10px]">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                    <span className="min-w-0 flex-1 truncate font-bold text-content-secondary">{row.name}</span>
                    <span className="tabular-nums font-black text-content">{formatCurrency(row.value)}</span>
                    <span className="w-9 text-end tabular-nums font-bold text-content-secondary">{pct.toFixed(0)}%</span>
                  </div>
                );
              })}
              {restOfCategories > 0 && (
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-sunken" />
                  <span className="min-w-0 flex-1 truncate font-bold text-content-secondary">{t("expenses.chartOthers")}</span>
                  <span className="tabular-nums font-black text-content">{formatCurrency(restOfCategories)}</span>
                  <span className="w-9 text-end tabular-nums font-bold text-content-secondary">{((restOfCategories / pieTotal) * 100).toFixed(0)}%</span>
                </div>
              )}
            </div>
          </div>
        </ChartCard>

        <ChartCard title={t("expenses.paymentMethodsChart")} subtitle={t("expenses.paymentMethodsChartSub")}
          badge={<Badge variant="outline" className="rounded-full text-[10px] font-black whitespace-nowrap">{t("expenses.paymentMethodsCount", { count: paymentData.length })}</Badge>}
          data={paymentData} height={300} emptyTitle={t("expenses.noPaymentData")} emptyHint={t("expenses.noPaymentDataHint")}>
          <ResponsiveContainer width="100%" height={288}>
            <BarChart data={paymentData} margin={{ top: 18, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-10" vertical={false} />
              <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 10, fontWeight: 800 }} interval={0} />
              <YAxis hide domain={[0, (dataMax: number) => dataMax * 1.15]} />
              <Tooltip cursor={{ fill: "rgba(0,0,0,0.05)" }} formatter={(value, _name, entry) => [formatCurrency(value), `${(entry?.payload as { count?: number }).count ?? 0} ${t("expenses.recordsSuffix")}`]} contentStyle={{ borderRadius: 14, border: "1px solid var(--border)", fontWeight: 800, fontSize: 11 }} />
              <Bar dataKey="value" radius={[10, 10, 4, 4]} maxBarSize={56}>
                {paymentData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={`var(--chart-${(index % 6) + 1})`} />
                ))}
                <LabelList dataKey="value" position="top" formatter={(v: number) => compact.format(v)} style={{ fill: "var(--text-content)", fontSize: 10, fontWeight: 900 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard className="xl:col-span-1" title={t("expenses.trendTitle")} subtitle={t("expenses.trendSub")}
          badge={trendTotal > 0 ? <Badge variant="outline" className="rounded-full text-[10px] font-black whitespace-nowrap"><TrendingUp size={11} className="me-1" />{formatCurrency(trendTotal)}</Badge> : undefined}
          data={trendData} height={300} emptyTitle={t("expenses.noTrendData")} emptyHint={t("expenses.noTrendDataHint")}>
          <ResponsiveContainer width="100%" height={288}>
            <BarChart data={trendData} margin={{ top: 18, right: 0, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="expenses-trend-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.95} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.25} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-10" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 9.5, fontWeight: 700 }} interval={0} />
              <YAxis hide domain={[0, (dataMax: number) => dataMax * 1.18]} />
              <Tooltip
                cursor={{ fill: "rgba(0,0,0,0.05)" }}
                contentStyle={{ borderRadius: 14, border: "1px solid var(--border)", fontWeight: 800, fontSize: 11 }}
                formatter={(value, _name, entry) => {
                  const point = entry?.payload as ExpenseTrendPoint | undefined;
                  return [formatCurrency(value), point ? `${point.count} ${t("expenses.recordsSuffix")}` : t("expenses.totalAmountLabel")];
                }}
              />
              <Bar dataKey="total" radius={[8, 8, 3, 3]} maxBarSize={36}>
                {trendData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={index === trendData.length - 1 ? "var(--accent)" : "url(#expenses-trend-fill)"} />
                ))}
                <LabelList dataKey="total" position="top" formatter={(v: number) => (v > 0 ? compact.format(v) : "")} style={{ fill: "var(--text-content-secondary)", fontSize: 9, fontWeight: 800 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {summary && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <span className="text-content-secondary">{t("expenses.totalCountLabel")}</span>
          <Badge className="bg-primary text-primary-foreground rounded-full px-3 font-black">{summary.count || 0} {t("expenses.recordsSuffix")}</Badge>
          <span className="h-1 w-1 rounded-full bg-border" />
          <span className="text-content-secondary">{t("expenses.totalAmountLabel")}</span>
          <span className="font-black text-content">{formatCurrency(summary.total_amount || 0)}</span>
          {hasActiveFilters && <Badge variant="outline" className="rounded-full bg-warning-soft text-warning-content border-warning/30">{t("expenses.filteredBadge")}</Badge>}
          {trendTotal > 0 && (
            <>
              <span className="h-1 w-1 rounded-full bg-border" />
              <span className="text-content-secondary">{t("expenses.trendTotalLabel")}</span>
              <span className="font-black text-content inline-flex items-center gap-1"><TrendingDown size={12} className="text-danger" />{formatCurrency(trendTotal)}</span>
            </>
          )}
        </div>
      )}
    </>
  );
}
