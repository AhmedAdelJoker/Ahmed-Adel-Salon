import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Clock, TrendingUp, Wallet } from "lucide-react";

import type { OpSummaryMetric, useOperationalReports } from "@/features/operational-reports";

type ReportsModel = ReturnType<typeof useOperationalReports>;

function lastDays<Row>(rows: Row[], pick: (row: Row) => number) {
  return rows.slice(-7).map(pick);
}

/**
 * The executive summary metrics of the operational cockpit.
 *
 * A failed source renders as `null` (an em dash), never a confident zero -
 * the panels read the same failure flags. Extracted verbatim from the page.
 */
export function useReportMetrics(model: ReportsModel): OpSummaryMetric[] {
  const { t } = useTranslation("owner");
  const { failures, cash, invoices, appointments, deltas, accrualProfit } = model;

  const accrualSeries = useMemo(
    () => invoices.timeline.map((day, index) => day.revenue - (cash.timeline[index]?.expenses ?? 0)),
    [invoices.timeline, cash.timeline],
  );

  return useMemo<OpSummaryMetric[]>(
    () => [
      {
        icon: Wallet,
        label: t("opRep.stats.income"),
        value: failures.cash ? null : cash.income,
        delta: deltas.income,
        accent: "success",
        definition: t("opRep.definitions.cashIn"),
        series: lastDays(cash.timeline, (day) => day.income),
        tab: "ledger",
      },
      {
        icon: TrendingUp,
        label: t("opRep.stats.netProfit"),
        value: failures.cash ? null : cash.net,
        delta: deltas.net,
        accent: "accent",
        definition: t("opRep.definitions.cashNet"),
        series: lastDays(cash.timeline, (day) => day.net),
        tab: "ledger",
      },
      {
        icon: BarChart3,
        label: t("opRep.stats.revenue"),
        value: failures.invoices ? null : invoices.revenue,
        delta: deltas.revenue,
        accent: "accent",
        definition: t("opRep.definitions.netSales"),
        series: lastDays(invoices.timeline, (day) => day.revenue),
        tab: "performance",
      },
      {
        icon: TrendingUp,
        label: t("opRep.stats.accrualProfit"),
        value: accrualProfit,
        delta: deltas.accrualProfit,
        accent: "accent",
        definition: t("opRep.definitions.accrualProfit"),
        series: accrualSeries,
      },
      {
        icon: Clock,
        label: t("opRep.stats.completion"),
        value: failures.appointments ? null : appointments.completionPct,
        percent: true,
        accent: "success",
        definition: t("opRep.definitions.completion"),
        tab: "operations",
      },
    ],
    [
      failures,
      cash,
      invoices,
      appointments,
      deltas,
      accrualProfit,
      accrualSeries,
      t,
    ],
  );
}
