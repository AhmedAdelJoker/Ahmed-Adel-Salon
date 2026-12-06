import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import {
  Activity,
  AlertTriangle,
  LayoutDashboard,
  RefreshCw,
  Sparkles,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader, PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, formatCurrency } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";

import { PERIODS } from "@/features/reports-dashboard/constants";
import { useReportsDashboard } from "@/features/reports-dashboard/hooks/useReportsDashboard";
import { useOperatingSummary } from "@/features/reports-dashboard/hooks/useOperatingSummary";
import {
  DayStatusBar,
  Delta,
  NeedsAttention,
  RankingTable,
  RevenueChart,
  RevenueSparkline,
  SmartInsights,
} from "@/features/reports-dashboard";

/**
 * `/owner` -- executive cockpit.
 *
 * Rebuilt around one question per band, top to bottom:
 *
 *   1. What needs a decision?          (NeedsAttention, /owner/alerts)
 *   2. Is the salon trading, and how?   (DayStatusBar)
 *   3. How did today go, against the
 *      days before it?                  (KPI row + RevenueSparkline)
 *   4. Who and what is carrying it?     (RankingTable x2)
 *
 * That order is the difference between this and the previous layout, which put
 * the revenue chart above the fold and the things requiring action at the bottom.
 *
 * Two requests, not one: `useReportsDashboard` owns the period-scoped KPIs and
 * the demo-mode decision, `useOperatingSummary` owns the always-current trading
 * state. They are kept apart so the period selector cannot change what "open
 * right now" means, and so each can say which sections it has.
 *
 * Density is the point. Rows are tight, figures are tabular, and every panel is
 * a table or a strip rather than a card with a shadow. Nothing here is a
 * placeholder: a section that could not be loaded says so, and a section that is
 * genuinely empty says what was checked.
 */
export default function ReportsDashboard() {
  const navigate = useNavigate();
  const { t } = useTranslation("owner");
  const dir = i18n.dir() as "rtl" | "ltr";

  const {
    stats,
    weeklyData,
    serviceDistribution,
    loading,
    period,
    chartType,
    loadError,
    employeeId,
    employeeName,
    displayName,
    scopeLabel,
    chartRows,
    loadData,
    handlePeriodChange,
    setChartType,
  } = useReportsDashboard();

  const { summary, loading: opsLoading, failures, error: opsError, reload: reloadOps } =
    useOperatingSummary(14);

  const busy = loading || opsLoading;

  // The salon view moves faster than the month; keep it fresh without a manual
  // click. 60s is a compromise between "current" and "not a poll storm".
  // Deps matter: `loadData` closes over the selected period, so an empty deps
  // array kept polling the period that was selected at mount forever.
  useEffect(() => {
    const id = setInterval(() => {
      loadData();
      reloadOps();
    }, 60_000);
    return () => clearInterval(id);
  }, [loadData, reloadOps]);

  // Today's revenue against the mean of the days before it. Null when there is no
  // baseline, which renders as an em dash rather than a confident percentage.
  const todayVsBaseline = useMemo(() => {
    const today = summary?.daily?.find((d) => d.is_today);
    const baseline = summary?.previous_window_average;
    if (!today || baseline == null || baseline <= 0) return null;
    return ((today.revenue - baseline) / baseline) * 100;
  }, [summary]);

  const topBarbers = useMemo(
    () =>
      summary?.top_barbers?.map((b) => ({
        name: b.name,
        revenue: b.revenue,
        count: b.invoices,
        countLabel: t("reports.countInvoice"),
      })) ?? null,
    [summary],
  );

  const topServices = useMemo(
    () =>
      summary?.top_services?.map((s) => ({
        name: s.name,
        revenue: s.revenue,
        count: s.count,
        countLabel: t("reports.countTime"),
      })) ?? null,
    [summary],
  );

  const kpis = useMemo(
    () => [
      {
        key: "todayRevenue",
        label: t("reports.todayRevenue"),
        value: stats.todayRevenue,
        icon: Wallet,
        trend: stats.todayRevenueTrend,
        money: true,
        to: "/owner/financial",
      },
      {
        key: "netProfit",
        label: t("reports.netProfit"),
        value: stats.netProfit,
        icon: Activity,
        trend: stats.netProfitTrend,
        money: true,
        to: "/owner/financial",
      },
      {
        key: "todayAppointments",
        label: t("reports.todayAppointments"),
        value: stats.todayAppointments,
        icon: LayoutDashboard,
        trend: stats.todayAppointmentsTrend,
        money: false,
        to: "/bookings",
      },
      {
        key: "occupancy",
        label: t("reports.occupancy"),
        value: stats.occupancy,
        icon: Zap,
        trend: null,
        money: false,
        percent: true,
        to: "/owner/reports",
      },
    ],
    [stats],
  );

  const isEmptyHome =
    !loading &&
    !loadError &&
    !opsError &&
    weeklyData.length === 0 &&
    serviceDistribution.length === 0 &&
    Number(stats?.todayRevenue ?? 0) === 0 &&
    Number(stats?.todayAppointments ?? 0) === 0;

  if (loading && weeklyData.length === 0 && serviceDistribution.length === 0) {
    return (
      <div className="erp-page space-y-4 pb-8" dir={dir} aria-busy="true" aria-live="polite">
        <PageHeader
          title={t("reports.welcome", { name: displayName })}
          subtitle={scopeLabel}
          badge={t("reports.executiveBadgeLoading")}
          icon={LayoutDashboard}
         
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpis.map((kpi) => (
            <SkeletonCard key={kpi.key} variant="stats" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SkeletonCard variant="content" />
          <SkeletonCard variant="content" />
        </div>
      </div>
    );
  }

  return (
    <div
      className="erp-page space-y-4 pb-8"
      dir={dir}
      aria-busy={busy}
      aria-live="polite"
    >
      <PageHeader
        title={t("reports.welcome", { name: displayName })}
        subtitle={scopeLabel}
        badge={t("reports.executiveBadge")}
        icon={LayoutDashboard}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={period} onValueChange={handlePeriodChange}>
              <SelectTrigger className="h-9 rounded-xl" aria-label={t("reports.periodSelect")}>
                <SelectValue placeholder={t("reports.periodPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {PERIODS.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {t(`reports.${p.label}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {employeeId && (
              <Badge variant="info" size="sm" className="rounded-xl px-3 py-1.5">
                {employeeName || t("reports.employeeLabel", { id: employeeId })}
              </Badge>
            )}

            <Button
              onClick={() => {
                loadData();
                reloadOps();
              }}
              variant="outline"
              className="h-9 rounded-xl"
              disabled={busy}
              aria-label={t("reports.refreshData")}
            >
              <RefreshCw
                className={cn("ms-1.5 h-3.5 w-3.5", busy && "animate-spin")}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{t("reports.refresh")}</span>
            </Button>

          </div>
        }
       
      />

      {/* 1. Needs a decision. */}
      <NeedsAttention onNavigate={navigate} />

      {/* 2. Is the salon trading. */}
      <DayStatusBar
        status={summary?.day_status ?? null}
        unavailable={failures.status || Boolean(opsError)}
       
      />

      {/* Load failures, stated once and precisely. Both sources merged into one strip. */}
      {!loading && (loadError || opsError) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-danger/20 bg-danger-soft px-4 py-2.5 text-danger">
          <AlertTriangle size={16} className="shrink-0" />
          <div className="min-w-[200px] flex-1 space-y-1">
            {loadError && <p className="text-[11px] font-bold">{loadError}</p>}
            {opsError && <p className="text-[11px] font-bold">{opsError}</p>}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (loadError) loadData();
              if (opsError) reloadOps();
            }}
            className="shrink-0"
          >
            <RefreshCw size={13} className="ms-1.5" />
            {t("reports.retry")}
          </Button>
        </div>
      )}

      {isEmptyHome && (
        <PremiumCard className="p-6 sm:p-8 border border-dashed border-accent/20 bg-accent/5" hoverable={false} animate={false}>
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/10 text-accent">
                <Sparkles size={24} />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-content">
                  {t("reports.emptyHomeTitle", { defaultValue: "Your salon is ready to get started" })}
                </h3>
                <p className="text-sm font-medium text-content-secondary max-w-2xl">
                  {t("reports.emptyHomeDesc", { defaultValue: "No activity recorded yet. Start by creating a booking, opening POS, or adding customers to see your dashboard come alive." })}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="rounded-xl" onClick={() => navigate("/bookings")}>
                {t("reports.emptyHomeBookings", { defaultValue: "Create booking" })}
              </Button>
              <Button size="sm" variant="outline" className="rounded-xl" onClick={() => navigate("/pos")}>
                {t("reports.emptyHomePos", { defaultValue: "Open POS" })}
              </Button>
            </div>
          </div>
        </PremiumCard>
      )}

      {/* 3. Today against the days before it. */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
            {kpis.map((kpi) => (
              <KpiCell
                key={kpi.key}
                label={kpi.label}
                value={kpi.value}
                icon={kpi.icon}
                trend={kpi.trend}
                money={kpi.money}
                percent={kpi.percent}

                to={kpi.to}
                onNavigate={navigate}
              />
            ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <PremiumCard className="lg:col-span-2 p-0 overflow-hidden" hoverable={false} animate={false}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h3 className="text-[10px] font-black text-content-secondary">
              {t("reports.revenueTrend")}
            </h3>
            <Delta value={todayVsBaseline} />
          </div>
          <div className="p-4">
            <RevenueSparkline
              data={summary?.daily ?? []}
              baseline={summary?.previous_window_average ?? null}
              unavailable={failures.daily || Boolean(opsError)}
             
            />
          </div>
        </PremiumCard>

        <div className="flex flex-col gap-3">
          <MiniPanel
            title={t("reports.summaryPanel")}
            loading={loading}
            rows={[
              { label: t("reports.expenses"), value: stats.todayExpenses, money: true },
              { label: t("reports.avgInvoice"), value: stats.avgInvoice, money: true },
              { label: t("reports.monthGoal"), value: stats.monthGoal, percent: true },
              { label: t("reports.newCustomers"), value: stats.newCustomersThisWeek ?? 0 },
            ]}
          />
        </div>
      </div>

      {/* 4. Who and what is carrying it. */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <RankingTable
          title={t("reports.topRevenue")}
          rows={topBarbers}
          unavailable={failures.barbers || Boolean(opsError)}
          emptyMessage={t("reports.noInvoicesByEmployee")}
         
        />
        <RankingTable
          title={t("reports.topServices")}
          rows={topServices}
          unavailable={failures.services || Boolean(opsError)}
          emptyMessage={t("reports.noSalesData")}
         
        />
      </div>

      {/* 5. Period analysis. Kept below the cockpit bands because it answers a
          question you go looking for, rather than one you check on the way in.
          The sparkline above is the glanceable version of the same story. */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <RevenueChart
            chartRows={chartRows}
            chartType={chartType}
            onChartTypeChange={setChartType}
            period={period}
            onPeriodChange={handlePeriodChange}
          />
        <div className="xl:col-span-1">
            <SmartInsights
              newCustomersThisWeek={stats.newCustomersThisWeek}
              onNavigate={navigate}
              cancellations={summary?.cancellations ?? null}
              daily={summary?.daily ?? null}
            />
        </div>
      </div>
    </div>
  );
}

/**
 * One KPI cell, 28px padding instead of a card.
 *
 * `value` may be null, which means the server could not compute it. That renders
 * as an em dash with the reason underneath rather than as 0.
 */
function KpiCell({
  label,
  value,
  icon: Icon,
  trend,
  money = false,
  percent = false,
  to,
  onNavigate,
}: {
  label: string;
  value: number | null | undefined;
  icon: LucideIcon;
  trend: number | null | undefined;
  money?: boolean;
  percent?: boolean;
  to?: string;
  onNavigate?: (to: string) => void;
}) {
  const unknown = value === null || value === undefined;

  const cell = (
    <div className="group relative overflow-hidden rounded-2xl border border-line bg-raised px-4 py-3 transition-colors hover:border-accent/25">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[9px] font-black text-content-secondary">
          <Icon size={11} className="text-accent" />
          {label}
        </span>
        {trend !== undefined && trend !== null && !unknown && (
          <Delta value={trend} />
        )}
      </div>

      <div className="mt-1.5 flex items-baseline gap-2">
        <span
          className={cn(
            "text-xl font-black tabular-nums tracking-tight",
            unknown ? "text-content-secondary" : "text-content",
          )}
        >
          {unknown
            ? "—"
            : money
              ? formatCurrency(value)
              : percent
                ? `${value}%`
                : Number(value).toLocaleString(getIntlLocale(i18n.language))}
        </span>
      </div>

      {unknown && (
        <p className="mt-0.5 text-[9px] font-bold text-content-secondary">{i18n.t("owner:reports.couldNotCalculate")}</p>
      )}
    </div>
  );

  if (!to || !onNavigate) return cell;
  return (
    <button type="button" onClick={() => onNavigate(to)} className="block w-full text-right">
      {cell}
    </button>
  );
}

function MiniPanel({
  title,
  rows,
  loading,
}: {
  title: string;
  loading: boolean;
  rows: { label: string; value: number | null | undefined; money?: boolean; percent?: boolean }[];
}) {
  return (
    <PremiumCard className="p-0 overflow-hidden" hoverable={false} animate={false}>
      <div className="border-b border-line px-4 py-3">
        <h3 className="text-[10px] font-black text-content-secondary">
          {title}
        </h3>
      </div>
      <dl className="divide-y divide-border/50">
        {rows.map((row) => {
          const unknown = row.value === null || row.value === undefined;
          return (
            <div key={row.label} className="flex items-center justify-between px-4 py-2">
              <dt className="text-[10px] font-bold text-content-secondary">{row.label}</dt>
              <dd className="text-[11px] font-black tabular-nums text-content">
                {loading || unknown
                  ? "—"
                  : row.money
                    ? formatCurrency(row.value)
                    : row.percent
                      ? (
                        <span className="inline-flex items-center gap-2">
                          <GoalRing value={Number(row.value ?? 0)} />
                          {`${row.value}%`}
                        </span>
                      )
                      : Number(row.value).toLocaleString("ar-EG-u-nu-latn")}
              </dd>
            </div>
          );
        })}
      </dl>
    </PremiumCard>
  );
}

/** 18px progress ring for goal rows. */
function GoalRing({ value }: { value: number }) {
  const clamped = Math.min(100, Math.max(0, value));
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <svg width={18} height={18} viewBox="0 0 18 18" role="img" aria-label={`${clamped}%`}>
      <circle cx={9} cy={9} r={r} fill="none" stroke="var(--border)" strokeWidth={2.5} />
      <circle
        cx={9}
        cy={9}
        r={r}
        fill="none"
        stroke="var(--primary)"
        strokeWidth={2.5}
        strokeDasharray={`${(clamped / 100) * c} ${c}`}
        strokeLinecap="round"
        transform="rotate(-90 9 9)"
      />
    </svg>
  );
}




