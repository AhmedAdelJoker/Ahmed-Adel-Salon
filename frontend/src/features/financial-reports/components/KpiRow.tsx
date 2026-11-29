import { Gauge, ListChecks, Receipt, Target } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatCurrency, formatNumber } from "@/lib/core/utils";
import { formatSignedPct } from "@/features/financial-reports/hooks/useFinancialReports";
import type { FinancialsState } from "@/types/reports";

export interface KpiRowProps {
  financials: FinancialsState;
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
  tone = "accent",
}: {
  icon: typeof Target;
  label: string;
  value: string;
  hint: string;
  tone?: "accent" | "success" | "danger" | "neutral";
}) {
  const tones = {
    accent: "bg-accent/10 text-accent",
    success: "bg-success-bg text-success-content",
    danger: "bg-danger-bg text-danger-content",
    neutral: "bg-sunken text-content-secondary",
  } as const;

  return (
    <div className="group rounded-2xl border border-line bg-raised p-4 shadow-soft transition-all duration-base hover:border-line-strong hover:shadow-elev2 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-label-sm font-medium text-content-secondary">{label}</p>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums tracking-tight text-content sm:text-[1.7rem]" dir="ltr">
            {value}
          </p>
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
          <Icon size={18} aria-hidden />
        </span>
      </div>
      <p className="mt-3 text-label-sm font-medium leading-relaxed text-content-secondary">{hint}</p>
    </div>
  );
}

export function KpiRow({ financials }: KpiRowProps) {
  const { t } = useTranslation("owner");
  const marginHint =
    financials.growth.marginDelta === null
      ? financials.netProfit >= 0
        ? t("finFeat.kpi.positiveGain")
        : t("finFeat.kpi.needsReview")
      : t("finFeat.kpi.deltaHint", {
          delta: `⁦${formatSignedPct(financials.growth.marginDelta)}⁩`,
        });

  const marginTone = financials.margin >= 0 ? "success" : "danger";
  const expenseTone = financials.expenseRatio > 100 ? "danger" : "accent";

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard icon={Target} label={t("finFeat.kpi.margin")} value={`${financials.margin.toFixed(1)}%`} hint={marginHint} tone={marginTone} />
      <KpiCard icon={Receipt} label={t("finFeat.kpi.avgTicket")} value={formatCurrency(financials.avgTicket)} hint={t("finFeat.kpi.avgTicketHint")} />
      <KpiCard icon={Gauge} label={t("finFeat.kpi.expenseRatio")} value={`${financials.expenseRatio.toFixed(1)}%`} hint={t("finFeat.kpi.expenseRatioHint")} tone={expenseTone} />
      <KpiCard icon={ListChecks} label={t("finFeat.kpi.expenseItems")} value={formatNumber(financials.expenseCount)} hint={t("finFeat.kpi.expenseItemsHint")} tone="neutral" />
    </div>
  );
}
