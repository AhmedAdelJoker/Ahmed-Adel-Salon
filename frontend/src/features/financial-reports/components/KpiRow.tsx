import { Gauge, ListChecks, Receipt } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import type { FinancialsState } from "@/types/reports";

export interface KpiRowProps {
  financials: FinancialsState;
}

export function KpiRow({ financials }: KpiRowProps) {
  const { t } = useTranslation("owner");
  const metrics = [
    {
      icon: Receipt,
      label: t("finRep.quick.invoices"),
      value: formatNumber(financials.invoiceCount),
      hint: t("finFeat.kpi.revenueHint", {
        count: financials.invoiceCount,
        avg: formatCurrency(financials.avgTicket),
      }),
    },
    { icon: Receipt, label: t("finFeat.kpi.avgTicket"), value: formatCurrency(financials.avgTicket), hint: t("finFeat.kpi.avgTicketHint") },
    { icon: Gauge, label: t("finFeat.kpi.expenseRatio"), value: `${financials.expenseRatio.toFixed(1)}%`, hint: t("finFeat.kpi.expenseRatioHint"), alert: financials.expenseRatio > 100 },
    { icon: ListChecks, label: t("finFeat.kpi.expenseItems"), value: formatNumber(financials.expenseCount), hint: t("finFeat.kpi.expenseItemsHint") },
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft" aria-label={t("finRep.quickPanelTitle")}>
      <h2 className="sr-only">{t("finRep.quickPanelTitle")}</h2>
      <dl className="grid grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric, index) => (
          <div
            key={metric.label}
            className={cn(
              "flex h-full min-h-12 min-w-0 items-center gap-3 px-4 py-2",
              index % 2 === 1 && "border-s border-line",
              index >= 2 && "border-t border-line lg:border-t-0",
              index > 0 && "lg:border-s lg:border-line",
            )}
          >
            <dt className="min-w-0" title={metric.hint}>
              <span className="mb-1 hidden h-7 w-7 items-center justify-center rounded-lg bg-sunken text-content-secondary sm:flex" aria-hidden>
                <metric.icon size={14} />
              </span>
              <span className="block truncate text-label-sm font-medium text-content-secondary">{metric.label}</span>
            </dt>
            <dd className={`break-words font-display text-base font-bold tabular-nums ${metric.alert ? "text-danger" : "text-content"}`} dir="ltr">
              {metric.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
