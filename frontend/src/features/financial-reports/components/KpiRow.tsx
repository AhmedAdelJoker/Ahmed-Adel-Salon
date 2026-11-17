import { Gauge, ListChecks, Receipt, Target } from "lucide-react";
import { StatCard as StatCardDisplay } from "@/components/shared/DisplayComponents";
import { formatCurrency, formatNumber } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { formatSignedPct } from "@/features/financial-reports/hooks/useFinancialReports";
import type { FinancialsState } from "@/types/reports";

export interface KpiRowProps {
  financials: FinancialsState;
}

/** Secondary detail strip — deepens the hero rather than repeating it:
 *  margin, average ticket, expense ratio, expense items. */
export function KpiRow({ financials }: KpiRowProps) {
  const { t } = useTranslation("owner");
  const marginHint =
    financials.growth.marginDelta === null
      ? financials.netProfit >= 0
        ? t("finFeat.kpi.positiveGain")
        : t("finFeat.kpi.needsReview")
      : t("finFeat.kpi.deltaHint", { delta: formatSignedPct(financials.growth.marginDelta) });

  return (
    <div data-stats-grid="true">
      <StatCardDisplay
        label={t("finFeat.kpi.margin")}
        value={`${financials.margin.toFixed(1)}%`}
        icon={Target}
        variant="warning"
        hint={marginHint}
      />
      <StatCardDisplay
        label={t("finFeat.kpi.avgTicket")}
        value={formatCurrency(financials.avgTicket)}
        icon={Receipt}
        variant="info"
        hint={t("finFeat.kpi.avgTicketHint")}
      />
      <StatCardDisplay
        label={t("finFeat.kpi.expenseRatio")}
        value={`${financials.expenseRatio.toFixed(1)}%`}
        icon={Gauge}
        variant="danger"
        hint={t("finFeat.kpi.expenseRatioHint")}
      />
      <StatCardDisplay
        label={t("finFeat.kpi.expenseItems")}
        value={formatNumber(financials.expenseCount)}
        icon={ListChecks}
        variant="secondary"
        hint={t("finFeat.kpi.expenseItemsHint")}
      />
    </div>
  );
}
