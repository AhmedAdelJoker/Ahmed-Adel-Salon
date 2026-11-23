import { useState } from "react";
import { AlertTriangle, PieChart, TrendingDown, TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@/components/shared/EmptyState";
import { cn, formatCurrency, formatDate } from "@/lib/core/utils";
import { getTypeLabel, salonDayLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxInsights as CashboxInsightsPayload } from "@/types/cashbox";

type InsightTab = "top" | "largest" | "avg";

const BAR_TONES = ["cb-bar-1", "cb-bar-2", "cb-bar-3", "cb-bar-4"] as const;

/**
 * Smart insights panel — mockup version.
 *
 * The tab strip switches between the three answers an owner actually asks of
 * the vault: which categories eat the till, which single movement mattered
 * most, and how a normal day looks. The ranked bars carry one hue per rank.
 */
export function CashboxInsights({
  insights,
  loading,
}: {
  insights: CashboxInsightsPayload | null;
  loading: boolean;
}) {
  const { t } = useTranslation("owner");
  const [tab, setTab] = useState<InsightTab>("top");

  const typeLabel = (type?: string | null): string => getTypeLabel(type, t);

  const tabs: Array<{ key: InsightTab; icon: typeof PieChart; labelKey: string }> = [
    { key: "top", icon: PieChart, labelKey: "mockInsightTop" },
    { key: "largest", icon: AlertTriangle, labelKey: "mockInsightLargest" },
    { key: "avg", icon: TrendingUp, labelKey: "mockInsightAvg" },
  ];

  return (
    <section
      aria-label={t("cashbox.mockInsightsTitle")}
      className="cb-anim cb-delay-4 cb-card flex h-full flex-col overflow-hidden rounded-3xl"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line-subtle)] px-5 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="cb-insight-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
            <PieChart size={16} strokeWidth={2.2} />
          </span>
          <h2 className="truncate text-sm font-bold text-[var(--content-primary)]">{t("cashbox.mockInsightsTitle")}</h2>
        </div>
        {insights?.days ? (
          <span className="shrink-0 rounded-full border border-[var(--line-subtle)] bg-[var(--surface-inset)] px-2.5 py-1 text-[12px] font-bold text-[var(--content-tertiary)]">
            {t("cashbox.lastDays", { days: insights.days })}
          </span>
        ) : null}
      </div>

      <div role="tablist" aria-label={t("cashbox.mockInsightsTitle")} className="mx-4 mt-3 flex rounded-xl border border-[var(--line-subtle)] bg-[var(--surface-inset)] p-1">
        {tabs.map(({ key, icon: Icon, labelKey }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              title={t(`cashbox.${labelKey}`)}
              className={cn(
                "flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[12px] font-bold transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-500)]/60",
                active
                  ? "border border-[var(--line-subtle)] bg-[var(--surface-raised)] text-[var(--accent-400)] shadow-sm"
                  : "text-[var(--content-secondary)] hover:text-[var(--content-primary)]",
              )}
            >
              <Icon size={12} strokeWidth={2.4} aria-hidden />
              <span className="hidden min-[460px]:inline">{t(`cashbox.${labelKey}`)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div role="status" aria-label={t("inventory.loading")} className="flex min-h-[9rem] flex-col justify-center gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-2.5">
                <div className="h-6 w-6 shrink-0 animate-pulse rounded-md bg-[var(--surface-sunken)]" />
                <div className="h-8 flex-1 animate-pulse rounded-lg bg-[var(--surface-sunken)]" />
                <div className="h-8 w-20 shrink-0 animate-pulse rounded-lg bg-[var(--surface-sunken)]" />
              </div>
            ))}
          </div>
        ) : !insights ? (
          <EmptyState
            variant="inline"
            icon={PieChart}
            title={t("cashbox.loadError")}
            className="border-0 bg-transparent shadow-none"
          />
        ) : tab === "top" ? (
          <TopExpenses rows={insights.top_expense_types} labelType={typeLabel} />
        ) : tab === "largest" ? (
          <LargestOutflow outflow={insights.largest_outflow} labelType={typeLabel} />
        ) : (
          <AvgNet insights={insights} />
        )}
      </div>
    </section>
  );
}

function TopExpenses({
  rows,
  labelType,
}: {
  rows: CashboxInsightsPayload["top_expense_types"];
  labelType: (t?: string | null) => string;
}) {
  const { t } = useTranslation("owner");
  if (rows.length === 0) {
    return (
      <div className="flex min-h-[9rem] items-center justify-center text-xs font-bold text-[var(--content-secondary)]">
        {t("cashbox.emptyMessage")}
      </div>
    );
  }
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <ol className="flex h-full flex-col justify-between divide-y divide-[var(--line-subtle)]">
      {rows.map((row, index) => {
        const share = total > 0 ? (row.value / total) * 100 : 0;
        return (
          <li key={row.type} className="flex items-center gap-2.5 py-3 first:pt-1 last:pb-1">
            <span
              aria-hidden
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--line-subtle)] bg-[var(--surface-inset)] text-[12px] font-bold tabular-nums text-[var(--content-secondary)]"
            >
              {index + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-[var(--content-primary)]" title={labelType(row.type)}>
                {labelType(row.type)}
              </span>
              <span aria-hidden className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]">
                <span className={cn("block h-full rounded-full transition-all duration-slow", BAR_TONES[index % BAR_TONES.length])} style={{ width: `${share}%` }} />
              </span>
            </span>
            <span className="cb-number shrink-0 text-sm font-bold text-[var(--rose-400)]" dir="ltr">
              {formatCurrency(row.value)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function LargestOutflow({
  outflow,
  labelType,
}: {
  outflow: CashboxInsightsPayload["largest_outflow"];
  labelType: (t?: string | null) => string;
}) {
  const { t } = useTranslation("owner");
  if (!outflow) {
    return (
      <div className="flex min-h-[9rem] items-center justify-center text-xs font-bold text-[var(--content-secondary)]">
        {t("cashbox.emptyMessage")}
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col justify-center gap-3">
      <div className="cb-insight-outflow rounded-2xl p-3 text-center">
        <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-[var(--content-secondary)]">
          {t("cashbox.mockInsightLargest")}
        </p>
        <p className="cb-number mt-1 text-2xl font-bold text-[var(--rose-400)]" dir="ltr">
          {formatCurrency(outflow.amount)}
        </p>
        <div className="mt-1.5 inline-flex items-center gap-2 rounded-full border border-[var(--line-subtle)] bg-[var(--surface-raised)] px-2.5 py-1 text-[12px] font-bold text-[var(--content-secondary)]">
          {labelType(outflow.type)}
          {outflow.created_at ? (
            <>
              <span aria-hidden className="h-1 w-1 rounded-full bg-[var(--line-strong)]" />
              {formatDate(outflow.created_at)}
            </>
          ) : null}
        </div>
      </div>
      {outflow.notes ? (
        <p className="line-clamp-2 text-xs font-bold leading-relaxed text-[var(--content-secondary)]" title={outflow.notes}>
          “{outflow.notes}”
        </p>
      ) : null}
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
    <div className="flex h-full flex-col justify-between gap-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-[var(--line-subtle)] bg-[var(--surface-inset)] p-3">
          <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{t("cashbox.mockInsightAvg")}</p>
          <p dir="ltr" className={cn("cb-number mt-0.5 text-base font-bold", avgPositive ? "text-[var(--emerald-400)]" : "text-[var(--rose-400)]")}>
            {avgPositive ? "+" : ""}{formatCurrency(insights.avg_daily_net)}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--line-subtle)] bg-[var(--surface-inset)] p-3">
          <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{t("cashbox.netAll")}</p>
          <p dir="ltr" className={cn("cb-number mt-0.5 text-base font-bold", positive ? "text-[var(--emerald-400)]" : "text-[var(--rose-400)]")}>
            {positive ? "+" : ""}{formatCurrency(insights.net)}
          </p>
        </div>
      </div>
      <div className="flex flex-col divide-y divide-[var(--line-subtle)] rounded-2xl border border-[var(--line-subtle)]">
        <div className="flex items-center justify-between gap-2 p-3">
          <span className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-[var(--emerald-400)]">
            <TrendingUp size={12} strokeWidth={2.4} aria-hidden /> {t("cashbox.insightsBestDay")}
          </span>
          <span className="text-[12px] font-bold tabular-nums text-[var(--content-primary)]">{bestLabel}</span>
        </div>
        <div className="flex items-center justify-between gap-2 p-3">
          <span className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-[var(--rose-400)]">
            <TrendingDown size={12} strokeWidth={2.4} aria-hidden /> {t("cashbox.insightsWorstDay")}
          </span>
          <span className="text-[12px] font-bold tabular-nums text-[var(--content-primary)]">{worstLabel}</span>
        </div>
      </div>
      <p className="text-center text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">
        {t("cashbox.insightsMovesIn")}: {insights.moves_in} · {t("cashbox.insightsMovesOut")}: {insights.moves_out}
      </p>
    </div>
  );
}

export default CashboxInsights;
