import React, { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { dashboardQueryKeys, OWNER_STALE_MS } from "@/lib/dashboardQueryKeys";
import {
  Activity,
  Banknote,
  Clock,
  Download,
  Receipt,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  Target,
  ShieldCheck,
  PieChart as PieChartIcon,
} from "lucide-react";
import { SavedViewsMenu } from "@/features/operational-reports";
import { downloadDashboardCsv } from "@/components/shared/DashboardKit";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import api from "@/services/api";
import { adaptObject } from "@/services/apiAdapter";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency } from "@/lib/core/utils";
import { PageHeader, PremiumCard } from "@/components/shared/PremiumUI";
import {
  DashboardErrorBanner,
  DashboardSection,
  KpiStrip,
} from "@/components/shared/DashboardKit";
import { Badge } from "@/components/ui/badge";

const PERIOD_OPTIONS = [
  { value: "today", labelKey: "accountant.periods.today" },
  { value: "week", labelKey: "accountant.periods.week" },
  { value: "month", labelKey: "accountant.periods.month" },
  { value: "year", labelKey: "accountant.periods.year" },
] as const;

const DEFAULT_STATS = {
  todayRevenue: 0,
  todayExpenses: 0,
  netProfit: 0,
  avgInvoice: 0,
  unconfirmedRevenue: 0,
  monthlyGrowth: null as number | null,
  collectionEfficiency: null as number | null,
};

export default function AccountantDashboard() {
  const { t } = useTranslation("dashboards");
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlPeriod = searchParams.get("period");
  const [period, setPeriod] = useState<string>(
    PERIOD_OPTIONS.some((p) => p.value === urlPeriod) ? (urlPeriod as string) : "today",
  );

  const handlePeriodChange = useCallback(
    (value: string) => {
      setPeriod(value);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("period", value);
          return next;
        },
        { preventScrollReset: true },
      );
    },
    [setSearchParams],
  );

  // Shares the owner cockpit's cached payload for the same period.
  const queryKey = useMemo(
    () => dashboardQueryKeys.ownerStats(period, null, null),
    [period],
  );

  const query = useQuery({
    queryKey,
    placeholderData: keepPreviousData,
    staleTime: OWNER_STALE_MS,
    queryFn: async () => {
      const res = await api.get("/owner/dashboard-stats", {
        params: { period },
      });
      const data: any = adaptObject(res.data);
      return {
        stats: { ...DEFAULT_STATS, ...(data.stats || {}) },
        weeklyData: data.weekly_data || [],
      };
    },
  });

  const stats = query.data?.stats ?? DEFAULT_STATS;
  const weeklyData = query.data?.weeklyData ?? [];
  const loading = query.isLoading;
  const loadError = query.error ? t("accountant.loadFailed") : null;

  const loadData = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey, exact: true });
  }, [queryClient, queryKey]);

  const handleExportSnapshot = useCallback(() => {
    downloadDashboardCsv(`accountant-dashboard-${period}.csv`, [
      [t("accountant.kpis.revenue"), stats.todayRevenue ?? ""],
      [t("accountant.kpis.expenses"), stats.todayExpenses ?? ""],
      [t("accountant.kpis.netProfit"), stats.netProfit ?? ""],
      [t("accountant.kpis.avgInvoice"), stats.avgInvoice ?? ""],
      [t("accountant.kpis.pendingRevenue"), stats.unconfirmedRevenue ?? ""],
      [t("accountant.kpis.monthlyGrowth"), stats.monthlyGrowth ?? ""],
      [t("accountant.cashflow.efficiency"), stats.collectionEfficiency ?? ""],
      [],
      [t("accountant.chart.title"), "", ""],
      ...weeklyData.map((row: any) => [row.name, row.revenue, row.appointments]),
    ]);
  }, [period, stats, weeklyData, t]);

  const chartRows = useMemo(
    () => (Array.isArray(weeklyData) ? weeklyData : []),
    [weeklyData],
  );

  // Computed from the payload, never typed into the page: collection
  // efficiency is the paid share of the period's invoiced revenue (null when
  // there is no revenue to collect against), and the expense share is this
  // period's approved expenses over its revenue.
  const collectionEfficiency =
    typeof stats.collectionEfficiency === "number" ? stats.collectionEfficiency : null;
  const expenseShare =
    stats.todayRevenue > 0 ? (stats.todayExpenses / stats.todayRevenue) * 100 : null;

  if (loading && stats.todayRevenue === 0) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-accent">
          <PieChartIcon className="h-10 w-10 animate-pulse" />
          <p className="text-[11px] font-black text-content-secondary">
            {t("accountant.loading")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="erp-page space-y-8 pb-8">
      <PageHeader
        title={t("accountant.welcome", {
          name: user?.full_name || t("accountant.welcomeFallback"),
        })}
        subtitle={t("accountant.subtitle")}
        badge={t("accountant.badge")}
        icon={ShieldCheck}
        className={undefined}
        actions={
          <>
            <Select value={period} onValueChange={handlePeriodChange}>
              <SelectTrigger className="h-11 rounded-xl" aria-label={t("accountant.periodLabel")}>
                <SelectValue placeholder={t("accountant.periodPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {PERIOD_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <SavedViewsMenu
              kind="dashboards"
              current={{ period }}
              onApply={(payload) => {
                const nextPeriod = payload.period;
                if (
                  typeof nextPeriod === "string" &&
                  PERIOD_OPTIONS.some((p) => p.value === nextPeriod)
                ) {
                  handlePeriodChange(nextPeriod);
                }
              }}
            />
            <Button variant="outline" className="h-11" onClick={handleExportSnapshot}>
              <Download size={15} className="ms-1.5" aria-hidden="true" />
              {t("shared.exportSnapshot")}
            </Button>
            <Button
              onClick={() => navigate("/owner/financial")}
              className="h-11 shadow-accent"
            >
              {t("accountant.financialReports")}
            </Button>
            <Button onClick={loadData} variant="outline" className="h-11">
              <Activity
                className={cn("ms-2 h-4 w-4", loading ? "animate-spin" : "")}
              />
              {t("accountant.refreshNumbers")}
            </Button>
          </>
        }
      />

      {loadError && (
        <DashboardErrorBanner
          message={loadError}
          retryLabel={t("shared.retry")}
          onRetry={() => void loadData()}
        />
      )}

      <KpiStrip
        gridClassName="grid-cols-2 md:grid-cols-3 xl:grid-cols-6"
        items={[
          {
            key: "revenue",
            label: t("accountant.kpis.revenue"),
            value: formatCurrency(stats.todayRevenue || 0),
            icon: Wallet,
            tone: "accent",
            onClick: () => navigate("/owner/financial"),
          },
          {
            key: "expenses",
            label: t("accountant.kpis.expenses"),
            value: formatCurrency(stats.todayExpenses || 0),
            icon: TrendingDown,
            tone: "danger",
            onClick: () => navigate("/expenses"),
          },
          {
            key: "netProfit",
            label: t("accountant.kpis.netProfit"),
            value: formatCurrency(stats.netProfit || 0),
            icon: Banknote,
            tone: "success",
            onClick: () => navigate("/owner/financial"),
          },
          {
            key: "avgInvoice",
            label: t("accountant.kpis.avgInvoice"),
            value: formatCurrency(stats.avgInvoice || 0),
            icon: Receipt,
            tone: "warning",
            onClick: () => navigate("/invoices"),
          },
          {
            key: "pending",
            label: t("accountant.kpis.pendingRevenue"),
            value: formatCurrency(stats.unconfirmedRevenue || 0),
            icon: Clock,
            tone: "info",
            onClick: () => navigate("/invoices"),
          },
          {
            key: "growth",
            label: t("accountant.kpis.monthlyGrowth"),
            value: stats.monthlyGrowth == null ? "—" : `${stats.monthlyGrowth}%`,
            icon: TrendingUp,
            tone: "default",
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <DashboardSection
          title={t("accountant.chart.title")}
          subtitle={t("accountant.chart.subtitle")}
          icon={TrendingUp}
          noPadding
          className="lg:col-span-2 min-w-0"
        >
          <div className="h-[320px] pb-8 pe-4 sm:h-[380px]" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartRows}>
                <defs>
                  <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="5%"
                      stopColor="var(--accent)"
                      stopOpacity={0.2}
                    />
                    <stop
                      offset="95%"
                      stopColor="var(--accent)"
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="var(--border)"
                  opacity={0.4}
                />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{
                    fill: "var(--text-content-secondary)",
                    fontSize: 10,
                    fontWeight: 800,
                  }}
                  dy={15}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{
                    fill: "var(--text-content-secondary)",
                    fontSize: 10,
                    fontWeight: 800,
                  }}
                  tickFormatter={(value) => new Intl.NumberFormat("en-US", {
                    notation: "compact",
                    maximumFractionDigits: 0,
                  }).format(Number(value) || 0)}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: "20px",
                    border: "none",
                    backgroundColor: "var(--bg-raised)",
                    boxShadow: "var(--shadow-premium)",
                  }}
                  formatter={(value) => formatCurrency(value)}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="var(--accent)"
                  strokeWidth={4}
                  fillOpacity={1}
                  fill="url(#colorRevenue)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </DashboardSection>

        <div className="space-y-6">
          <PremiumCard className={undefined}>
            <h4 className="text-[11px] font-black text-content-secondary">
              {t("accountant.cashflow.title")}
            </h4>
            <div className="relative mt-4 h-64 w-full" dir="ltr">
              <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center">
                <div className="text-5xl font-black text-content tracking-tighter">
                  {collectionEfficiency == null ? "—" : `${Math.round(collectionEfficiency)}%`}
                </div>
                <div className="mt-1 text-[11px] font-black text-content-secondary">
                  {t("accountant.cashflow.efficiency")}
                </div>
                {collectionEfficiency == null && (
                  <div className="mt-1 px-6 text-center text-[11px] font-bold text-content-secondary">
                    {t("accountant.cashflow.noRevenue")}
                  </div>
                )}
              </div>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={[
                      { name: t("accountant.cashflow.collected"), value: collectionEfficiency ?? 0 },
                      { name: t("accountant.cashflow.pending"), value: 100 - (collectionEfficiency ?? 0) },
                    ]}
                    innerRadius={85}
                    outerRadius={110}
                    paddingAngle={8}
                    dataKey="value"
                    stroke="none"
                  >
                    <Cell fill="var(--accent)" stroke="none" />
                    <Cell fill="var(--danger)" stroke="none" opacity={0.1} />
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
          </PremiumCard>

          <PremiumCard className="border-accent/10 bg-accent/5">
            <div className="mb-6 flex items-center justify-between">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-white shadow-accent">
                <Target size={22} />
              </div>
              <Badge variant="default" className="text-[11px] font-black">
                {t("accountant.computedBadge")}
              </Badge>
            </div>
            <p className="text-sm font-bold leading-7 text-content">
              {expenseShare == null
                ? t("accountant.expenseInsight.noRevenue")
                : expenseShare > 50
                  ? t("accountant.expenseInsight.high", {
                      percent: Math.round(expenseShare),
                    })
                  : t("accountant.expenseInsight.ok", {
                      percent: Math.round(expenseShare),
                    })}
            </p>
            <Button
              variant="outline"
              onClick={() => navigate("/expenses")}
              className="mt-8 w-full text-[11px] font-black h-12 rounded-xl"
            >
              {t("accountant.reviewExpenses")} <TrendingDown size={16} className="me-2" />
            </Button>
          </PremiumCard>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 pb-8 sm:grid-cols-3 xl:grid-cols-3">
        {[
          {
            labelKey: "accountant.quickLinks.financialReports",
            icon: TrendingUp,
            to: "/owner/financial",
          },
          { labelKey: "accountant.quickLinks.payroll", icon: Wallet, to: "/owner/payroll" },
          { labelKey: "accountant.quickLinks.cashbox", icon: Banknote, to: "/owner/cashbox" },
          { labelKey: "accountant.quickLinks.expenses", icon: Receipt, to: "/expenses" },
          {
            labelKey: "accountant.quickLinks.employeeReports",
            icon: Users,
            to: "/owner/employee-reports",
          },
          {
            labelKey: "accountant.quickLinks.dailySummary",
            icon: Activity,
            to: "/owner/daily-summary",
          },
        ].map((item, idx) => (
          <button
            key={item.labelKey}
            type="button"
            onClick={() => navigate(item.to)}
            className="group flex min-h-[10rem] flex-col items-center justify-center gap-4 rounded-[2rem] border border-line bg-raised/40 p-5 text-center transition-all duration-500 hover:border-accent/20 hover:bg-accent/5"
          >
            <div className="rounded-[1.25rem] bg-sunken p-4 text-content-secondary transition-all duration-500 group-hover:bg-accent group-hover:text-white">
              <item.icon size={28} strokeWidth={1.8} />
            </div>
            <span className="text-[11px] font-black text-content-secondary transition-colors group-hover:text-accent">
              {t(item.labelKey)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
