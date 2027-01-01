import type { ReactNode } from "react";
import { useState } from "react";
import {
  BarChart3,
  TrendingUp,
  Flame,
  Archive,
  Loader2,
  CheckCircle2,
  TrendingDown,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency, formatDate } from "@/lib/core/utils";
import { formatQuantity } from "@/features/inventory";
import type { InventoryInsights } from "@/features/inventory";
import { EmptyState } from "@/components/shared/EmptyState";

type InsightTab = "value" | "consumed" | "stagnant";

interface InsightsPanelProps {
  insights: InventoryInsights | null;
  loading: boolean;
}

const TABS: Array<{ key: InsightTab; icon: typeof TrendingUp; labelKey: string }> = [
  { key: "value", icon: TrendingUp, labelKey: "inventory.insightsTabValue" },
  { key: "consumed", icon: Flame, labelKey: "inventory.insightsTabConsumed" },
  { key: "stagnant", icon: Archive, labelKey: "inventory.insightsTabStagnant" },
];

/**
 * "Where the money goes" panel next to the shelf total.
 *
 * Three questions owners ask about an inventory that the KPI cards cannot
 * answer: what holds the most value, what burns the fastest, and what sits
 * untouched. Strictly a read-out of `/products/insights` -- no mutation
 * lives here on purpose, so the panel is safe next to stock-changing buttons.
 */
export function InsightsPanel({ insights, loading }: InsightsPanelProps) {
  const { t } = useTranslation("owner");
  const [tab, setTab] = useState<InsightTab>("value");

  return (
    <section
      aria-label={t("inventory.insightsTitle")}
      className="flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-raised shadow-elev1"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <BarChart3 size={17} strokeWidth={2.2} aria-hidden />
          </span>
          <h2 className="font-display text-sm font-bold text-content">
            {t("inventory.insightsTitle")}
          </h2>
        </div>
        {insights?.days ? (
          <span className="rounded-pill border border-line bg-inset px-2.5 py-1 text-label-sm font-black uppercase tracking-wide text-content-secondary tabular-nums">
            {t("inventory.insightsDays", { days: insights.days })}
          </span>
        ) : null}
      </div>

      {/*
        Scope note. `/products/insights` has no search filter, so this panel
        always reads the WHOLE catalogue -- the same set the hero's money is
        computed over. The list below may be filtered; saying so here is what
        keeps the two from reading as one number.
      */}
      <p className="border-b border-line bg-inset/60 px-4 py-2 text-label-sm font-bold leading-tight text-content-tertiary">
        {t("inventory.scopeCatalogueNote")}
      </p>

      <div
        role="tablist"
        aria-label={t("inventory.insightsTitle")}
        className="mx-3 mt-3 flex rounded-2xl border border-line bg-inset p-1"
      >
        {TABS.map(({ key, icon: Icon, labelKey }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              title={t(labelKey)}
              className={cn(
                "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl text-label-sm font-black uppercase tracking-wide transition-all duration-fast ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 motion-reduce:transition-none",
                active
                  ? "bg-raised text-content-accent shadow-elev1"
                  : "text-content-tertiary hover:text-content",
              )}
            >
              <Icon size={12} strokeWidth={2.4} aria-hidden />
              <span className="hidden min-[560px]:inline">{t(labelKey)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {loading ? (
          <div className="flex h-full min-h-[9rem] items-center justify-center gap-2 text-xs font-bold text-content-tertiary">
            <Loader2 size={15} className="animate-spin" aria-hidden />
            {t("inventory.loading")}
          </div>
        ) : !insights ? (
          <EmptyState
            variant="inline"
            icon={BarChart3}
            title={t("inventory.insightsUnavailable")}
            className="h-full"
          />
        ) : tab === "value" ? (
          <InsightList
            rows={insights.top_by_value}
            emptyTitle={t("inventory.insightsEmptyValue")}
            renderMeta={(row) => (
              <>
                <span className="text-label-sm font-bold tabular-nums text-content-tertiary">
                  {formatQuantity(row.quantity, row.unit)}
                </span>
                <span className="text-xs font-black tabular-nums text-success-content" dir="ltr">
                  {formatCurrency(row.value)}
                </span>
              </>
            )}
          />
        ) : tab === "consumed" ? (
          <InsightList
            rows={insights.most_consumed}
            emptyTitle={t("inventory.insightsEmptyConsumed")}
            renderMeta={(row) => (
              <span className="text-xs font-black tabular-nums text-content">
                {formatQuantity(row.consumed, row.unit)}
              </span>
            )}
          />
        ) : (
          <StagnantList rows={insights.stagnant} />
        )}
      </div>
    </section>
  );
}

function InsightList<Row extends { id: number; name: string }>({
  rows,
  emptyTitle,
  renderMeta,
}: {
  rows: Row[];
  emptyTitle: string;
  renderMeta: (row: Row) => ReactNode;
}) {
  if (rows.length === 0) {
    return (
      <div className="flex h-full min-h-[9rem] items-center justify-center text-xs font-bold text-content-tertiary">
        {emptyTitle}
      </div>
    );
  }
  return (
    <ol className="flex h-full flex-col justify-between divide-y divide-line-subtle">
      {rows.map((row, index) => (
        <li
          key={row.id}
          className="group flex items-center gap-2.5 rounded-lg py-2.5 transition-colors hover:bg-inset"
        >
          <span
            aria-hidden
            className={cn(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-label-sm font-black tabular-nums text-content-tertiary",
              index === 0 && "bg-accent/10 text-accent",
            )}
          >
            {index + 1}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs font-bold text-content" title={row.name}>
            {row.name}
          </span>
          <span className="flex shrink-0 flex-col items-end gap-0.5">
            {renderMeta(row)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function StagnantList({
  rows,
}: {
  rows: InventoryInsights["stagnant"];
}) {
  const { t } = useTranslation("owner");
  if (rows.length === 0) {
    return (
      <div className="flex h-full min-h-[9rem] items-center justify-center text-xs font-bold text-content-tertiary">
        {t("inventory.insightsEmptyStagnant")}
      </div>
    );
  }
  return (
    <ol className="flex h-full flex-col justify-between divide-y divide-line-subtle">
      {rows.map((row, index) => (
        <li
          key={row.id}
          className="group flex items-center gap-2.5 rounded-lg py-2.5 transition-colors hover:bg-inset"
        >
          <span
            aria-hidden
            className={cn(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-label-sm font-black tabular-nums text-content-tertiary",
              index === 0 && "bg-accent/10 text-accent",
            )}
          >
            {index + 1}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-bold text-content" title={row.name}>
              {row.name}
            </span>
            <span className="mt-0.5 flex items-center gap-1 text-label-sm font-bold tabular-nums text-content-tertiary">
              <TrendingDown size={10} strokeWidth={2.5} aria-hidden />
              {row.last_movement_at
                ? t("inventory.stagnantLastMove", {
                    date: formatDate(row.last_movement_at),
                  })
                : t("inventory.stagnantNever")}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-black tabular-nums text-content">
            <CheckCircle2 size={11} strokeWidth={2.4} className="shrink-0 text-success" aria-hidden />
            {formatQuantity(row.quantity, row.unit)}
          </span>
        </li>
      ))}
    </ol>
  );
}

export default InsightsPanel;
