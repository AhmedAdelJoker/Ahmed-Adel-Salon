import { useState } from "react";
import { AlertTriangle, PieChart, TrendingDown, TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@/components/shared/EmptyState";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn, formatCurrency, formatDate } from "@/lib/core/utils";
import { getTypeLabel, salonDayLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxInsights as CashboxInsightsPayload } from "@/types/cashbox";

type InsightTab = "top" | "largest" | "avg";

export function CashboxInsights({ insights, loading }: { insights: CashboxInsightsPayload | null; loading: boolean }) {
  const { t } = useTranslation("owner");
  const [tab, setTab] = useState<InsightTab>("top");
  const typeLabel = (type?: string | null): string => getTypeLabel(type, t);
  const tabs: Array<{ key: InsightTab; icon: typeof PieChart; labelKey: string }> = [
    { key: "top", icon: PieChart, labelKey: "mockInsightTop" },
    { key: "largest", icon: AlertTriangle, labelKey: "mockInsightLargest" },
    { key: "avg", icon: TrendingUp, labelKey: "mockInsightAvg" },
  ];

  return (
    <section aria-label={t("cashbox.mockInsightsTitle")} className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-raised shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-content-accent">
            <PieChart size={16} strokeWidth={2.2} />
          </span>
          <h2 className="truncate text-body-sm font-black text-content">{t("cashbox.mockInsightsTitle")}</h2>
        </div>
        {insights?.days ? (
          <span className="shrink-0 rounded-full border border-line bg-sunken px-2.5 py-1 text-[11px] font-bold text-content-secondary">
            {t("cashbox.lastDays", { days: insights.days })}
          </span>
        ) : null}
      </div>

      <Tabs value={tab} onValueChange={(value) => setTab(value as InsightTab)} className="min-h-0 flex-1">
        <TabsList aria-label={t("cashbox.mockInsightsTitle")} className="mx-4 mt-3 grid h-auto w-auto grid-cols-3 gap-1 rounded-xl p-1">
          {tabs.map(({ key, icon: Icon, labelKey }) => (
            <TabsTrigger
              key={key}
              value={key}
              className="h-10 min-w-0 gap-1.5 whitespace-normal rounded-lg px-1 text-center text-[10px] font-bold leading-tight sm:px-2 sm:text-[11px]"
              title={t(`cashbox.${labelKey}`)}
            >
              <Icon size={12} strokeWidth={2.4} aria-hidden />
              <span className="min-w-0 break-words">{t(`cashbox.${labelKey}`)}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="top" className="p-4 pt-3">
          {loading ? <InsightsLoading /> : !insights ? <InsightsError /> : <TopExpenses rows={insights.top_expense_types} labelType={typeLabel} />}
        </TabsContent>
        <TabsContent value="largest" className="p-4 pt-3">
          {loading ? <InsightsLoading /> : !insights ? <InsightsError /> : <LargestOutflow outflow={insights.largest_outflow} labelType={typeLabel} />}
        </TabsContent>
        <TabsContent value="avg" className="p-4 pt-3">
          {loading ? <InsightsLoading /> : !insights ? <InsightsError /> : <AvgNet insights={insights} />}
        </TabsContent>
      </Tabs>
    </section>
  );
}

function InsightsLoading() {
  const { t } = useTranslation("owner");
  return (
    <div role="status" aria-label={t("inventory.loading")} className="flex min-h-[9rem] flex-col justify-center gap-3">
      {[0, 1, 2].map((item) => (
        <div key={item} className="flex items-center gap-2.5">
          <div className="h-6 w-6 shrink-0 animate-pulse rounded-md bg-sunken" />
          <div className="h-8 flex-1 animate-pulse rounded-lg bg-sunken" />
          <div className="h-8 w-20 shrink-0 animate-pulse rounded-lg bg-sunken" />
        </div>
      ))}
    </div>
  );
}

function InsightsError() {
  const { t } = useTranslation("owner");
  return <EmptyState variant="inline" icon={PieChart} title={t("cashbox.loadError")} className="border-0 bg-transparent shadow-none" />;
}

function TopExpenses({ rows, labelType }: { rows: CashboxInsightsPayload["top_expense_types"]; labelType: (type?: string | null) => string }) {
  const { t } = useTranslation("owner");
  if (rows.length === 0) return <div className="flex min-h-[9rem] items-center justify-center text-center text-xs font-bold text-content-secondary">{t("cashbox.emptyMessage")}</div>;
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <ol className="space-y-3">
      {rows.map((row, index) => {
        const share = total > 0 ? (row.value / total) * 100 : 0;
        return (
          <li key={row.type} className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[11px] font-bold">
              <span className="min-w-0 text-content"><span className="me-1.5 font-mono text-content-tertiary">{index + 1}</span>{labelType(row.type)}</span>
              <span className="cb-money font-mono font-bold tabular-nums text-danger-content" dir="ltr">{formatCurrency(row.value)}</span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-sunken" aria-hidden>
              <div className="h-full rounded-full bg-danger/60" style={{ width: `${share}%` }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function LargestOutflow({ outflow, labelType }: { outflow: CashboxInsightsPayload["largest_outflow"]; labelType: (type?: string | null) => string }) {
  const { t } = useTranslation("owner");
  if (!outflow) return <div className="flex min-h-[9rem] items-center justify-center text-center text-xs font-bold text-content-secondary">{t("cashbox.emptyMessage")}</div>;
  return (
    <div className="flex h-full flex-col justify-center gap-3">
      <div className="rounded-xl border border-danger-line bg-danger-bg p-4 text-center">
        <p className="text-[10px] font-black uppercase tracking-[0.16em] text-content-secondary">{t("cashbox.mockInsightLargest")}</p>
        <p className="cb-money mt-1 font-mono text-2xl font-bold tabular-nums text-danger-content" dir="ltr">{formatCurrency(outflow.amount)}</p>
        <div className="mt-2 inline-flex max-w-full flex-wrap items-center justify-center gap-2 rounded-full border border-line bg-raised px-2.5 py-1 text-[11px] font-bold text-content-secondary">
          {labelType(outflow.type)}
          {outflow.created_at ? <><span aria-hidden className="h-1 w-1 rounded-full bg-line-strong" />{formatDate(outflow.created_at)}</> : null}
        </div>
      </div>
      {outflow.notes ? <p className="line-clamp-2 text-xs font-bold leading-relaxed text-content-secondary" title={outflow.notes}>“{outflow.notes}”</p> : null}
    </div>
  );
}

function AvgNet({ insights }: { insights: CashboxInsightsPayload }) {
  const { t } = useTranslation("owner");
  const positive = insights.net >= 0;
  const avgPositive = insights.avg_daily_net >= 0;
  const bestLabel = insights.best_day ? salonDayLabel(insights.best_day.day) : t("cashbox.emptyMessage");
  const worstLabel = insights.worst_day ? salonDayLabel(insights.worst_day.day) : t("cashbox.emptyMessage");
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
        <div className="rounded-xl border border-line bg-sunken/40 p-3">
          <p className="text-[10px] font-black uppercase tracking-[0.12em] text-content-tertiary">{t("cashbox.mockInsightAvg")}</p>
          <p dir="ltr" className={cn("cb-money mt-1 font-mono text-base font-bold tabular-nums", avgPositive ? "text-success-content" : "text-danger-content")}>{avgPositive ? "+" : ""}{formatCurrency(insights.avg_daily_net)}</p>
        </div>
        <div className="rounded-xl border border-line bg-sunken/40 p-3">
          <p className="text-[10px] font-black uppercase tracking-[0.12em] text-content-tertiary">{t("cashbox.netAll")}</p>
          <p dir="ltr" className={cn("cb-money mt-1 font-mono text-base font-bold tabular-nums", positive ? "text-success-content" : "text-danger-content")}>{positive ? "+" : ""}{formatCurrency(insights.net)}</p>
        </div>
      </div>
      <div className="rounded-xl border border-line divide-y divide-line-subtle">
        <div className="flex flex-wrap items-center justify-between gap-2 p-3"><span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-success-content"><TrendingUp size={12} aria-hidden />{t("cashbox.insightsBestDay")}</span><span className="text-[11px] font-bold text-content">{bestLabel}</span></div>
        <div className="flex flex-wrap items-center justify-between gap-2 p-3"><span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-danger-content"><TrendingDown size={12} aria-hidden />{t("cashbox.insightsWorstDay")}</span><span className="text-[11px] font-bold text-content">{worstLabel}</span></div>
      </div>
      <p className="text-center text-[11px] font-bold text-content-tertiary">{t("cashbox.insightsMovesIn")}: {insights.moves_in} · {t("cashbox.insightsMovesOut")}: {insights.moves_out}</p>
    </div>
  );
}

export default CashboxInsights;
