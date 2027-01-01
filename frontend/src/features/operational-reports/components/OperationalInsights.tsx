import { useMemo } from "react";
import {
  Activity,
  AlertTriangle,
  Lightbulb,
  TrendingDown,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { InsightCard, type InsightIconColor } from "@/features/reports-dashboard";
import { formatCurrency, formatNumber } from "@/lib/core/utils";

import type {
  AppointmentSummary,
  CashSummary,
  InvoiceSummary,
  OpTabId,
  SourceFailures,
} from "@/features/operational-reports/types";
import { OpPanel } from "@/features/operational-reports/components/OpPrimitives";
import { longDayLabel } from "@/features/operational-reports/utils";

/**
 * One insight to render. The builder stays pure/data-only (i18n keys, not
 * text) so the rules are unit-testable without a DOM; the component maps
 * each kind to its card copy.
 */
export interface OperationalInsight {
  key: string;
  icon: LucideIcon;
  tone: InsightIconColor;
  titleKey: string;
  bodyKey: string;
  params: Record<string, string | number>;
  /** Translated at render time (expense category label). */
  categoryLabelKey?: string;
  actionLabelKey: string;
  tab?: OpTabId;
  day?: string;
}

const CANCELLATIONS_TRIGGER_PCT = 15;
const COMPLETION_FLOOR_PCT = 65;
const EXPENSE_SHARE_TRIGGER_PCT = 40;
const NET_DROP_TRIGGER_PCT = -25;
const MAX_INSIGHTS = 3;

export interface OperationalInsightsInput {
  cash: CashSummary;
  invoices: InvoiceSummary;
  appointments: AppointmentSummary;
  deltas: { net: number | null };
  failures: SourceFailures;
}

/**
 * The rules, in priority order. Every figure comes from the same payload
 * the KPIs render — an insight never introduces a second definition of
 * revenue or loss. A rule whose source section failed is skipped, never
 * guessed. Warnings outrank the one celebratory card; the panel caps at
 * three so it stays a strip, not a report.
 */
export function buildOperationalInsights(
  input: OperationalInsightsInput,
): OperationalInsight[] {
  const { cash, invoices, appointments, deltas, failures } = input;
  const insights: OperationalInsight[] = [];

  if (!failures.cash && deltas.net !== null && deltas.net <= NET_DROP_TRIGGER_PCT) {
    insights.push({
      key: "net-drop",
      icon: TrendingDown,
      tone: "danger",
      titleKey: "opRep.insights.netDropTitle",
      bodyKey: "opRep.insights.netDropBody",
      params: { pct: Math.abs(deltas.net).toFixed(1) },
      actionLabelKey: "opRep.tabs.ledger",
      tab: "ledger",
    });
  }

  if (!failures.appointments && appointments.booked > 0) {
    const lostPct = appointments.cancelledPct + appointments.noShowPct;
    if (lostPct >= CANCELLATIONS_TRIGGER_PCT) {
      insights.push({
        key: "cancellations",
        icon: AlertTriangle,
        tone: "warning",
        titleKey: "opRep.insights.cancellationsTitle",
        bodyKey: "opRep.insights.cancellationsBody",
        params: {
          cancelled: formatNumber(appointments.cancelled),
          noShow: formatNumber(appointments.noShow),
          total: formatNumber(appointments.booked),
          rate: lostPct.toFixed(1),
        },
        actionLabelKey: "opRep.tabs.operations",
        tab: "operations",
      });
    } else if (
      appointments.booked >= 10 &&
      appointments.completionPct < COMPLETION_FLOOR_PCT
    ) {
      insights.push({
        key: "completion",
        icon: Activity,
        tone: "warning",
        titleKey: "opRep.insights.completionTitle",
        bodyKey: "opRep.insights.completionBody",
        params: { pct: appointments.completionPct.toFixed(1) },
        actionLabelKey: "opRep.tabs.operations",
        tab: "operations",
      });
    }
  }

  if (!failures.cash && cash.expenses > 0 && cash.categories.length > 0) {
    const top = cash.categories[0];
    const share = (top.value / cash.expenses) * 100;
    if (share >= EXPENSE_SHARE_TRIGGER_PCT) {
      insights.push({
        key: "expense-share",
        icon: Wallet,
        tone: "info",
        titleKey: "opRep.insights.expenseShareTitle",
        bodyKey: "opRep.insights.expenseShareBody",
        params: { pct: Math.round(share).toString() },
        categoryLabelKey: top.labelKey,
        actionLabelKey: "opRep.tabs.ledger",
        tab: "ledger",
      });
    }
  }

  if (!failures.invoices) {
    const best = invoices.timeline.reduce<{ date: string; revenue: number } | null>(
      (top, day) => (top === null || day.revenue > top.revenue ? day : top),
      null,
    );
    if (best && best.revenue > 0) {
      insights.push({
        key: "best-day",
        icon: TrendingUp,
        tone: "success",
        titleKey: "opRep.insights.bestDayTitle",
        bodyKey: "opRep.insights.bestDayBody",
        params: { date: longDayLabel(best.date), revenue: formatCurrency(best.revenue) },
        actionLabelKey: "opRep.insights.viewDay",
        day: best.date,
      });
    }
  }

  return insights.slice(0, MAX_INSIGHTS);
}

/**
 * The strip above the KPI grid: at most three cards, hidden entirely when
 * the period raises nothing worth a decision. Each card drills somewhere
 * useful (a tab, or the best day's invoices).
 */
export function OperationalInsights({
  cash,
  invoices,
  appointments,
  deltas,
  failures,
  onNavigateTab,
  onDayDrill,
}: OperationalInsightsInput & {
  onNavigateTab: (tab: OpTabId) => void;
  onDayDrill: (date: string) => void;
}) {
  const { t } = useTranslation("owner");
  const insights = useMemo(
    () => buildOperationalInsights({ cash, invoices, appointments, deltas, failures }),
    [cash, invoices, appointments, deltas, failures],
  );

  if (!insights.length) return null;

  return (
    <OpPanel title={t("opRep.insights.title")} icon={Lightbulb} className="print:hidden">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {insights.map((item) => (
          <InsightCard
            key={item.key}
            icon={item.icon}
            iconColor={item.tone}
            title={t(item.titleKey)}
            description={t(item.bodyKey, {
              ...item.params,
              ...(item.categoryLabelKey ? { label: t(item.categoryLabelKey) } : {}),
            })}
            actionLabel={t(item.actionLabelKey)}
            onAction={() => {
              if (item.day) onDayDrill(item.day);
              else if (item.tab) onNavigateTab(item.tab);
            }}
          />
        ))}
      </div>
    </OpPanel>
  );
}
