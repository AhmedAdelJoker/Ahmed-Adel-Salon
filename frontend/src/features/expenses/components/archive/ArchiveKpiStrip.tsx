import { FileSpreadsheet, History, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";

interface ArchiveKpiStripProps {
  loading: boolean;
  hasLoaded: boolean;
  totalAmount: number;
  total: number;
  average: number;
  pageCount: number;
}

/**
 * The archive's three settled-money KPIs. One fallback policy for the whole
 * feature: "…" while a fetch is in flight, "—" when nothing has loaded yet,
 * and a real "0" only for a confirmed empty result.
 */
export function ArchiveKpiStrip({
  loading,
  hasLoaded,
  totalAmount,
  total,
  average,
  pageCount,
}: ArchiveKpiStripProps) {
  const { t } = useTranslation("owner");
  const pending = loading ? "…" : "—";

  const kpiCards = [
    {
      label: t("expensesArch.statTotal"),
      value: loading
        ? pending
        : hasLoaded
          ? formatCurrency(totalAmount)
          : pending,
      hint: t("expensesArch.statTotalHint", { count: total }),
      icon: Wallet,
      tone: "border-accent/20 bg-accent-soft text-content-accent",
    },
    {
      label: t("expensesArch.statPage"),
      value: loading
        ? pending
        : hasLoaded
          ? formatNumber(total)
          : pending,
      hint: t("expensesArch.statPageHint", { count: pageCount }),
      icon: History,
      tone: "border-info-line bg-info-soft text-info-content",
    },
    {
      label: t("expensesArch.statAvg"),
      value: loading
        ? pending
        : hasLoaded
          ? formatCurrency(average)
          : pending,
      hint: t("expensesArch.statAvgHint", { count: total }),
      icon: FileSpreadsheet,
      tone: "border-success-line bg-success-soft text-success-content",
    },
  ];

  return (
    <section
      className="grid grid-cols-1 gap-3 sm:grid-cols-3"
      aria-label={t("expensesArch.summaryLabel")}
      aria-busy={loading}
    >
      {kpiCards.map((card) => (
        <div
          key={card.label}
          className="min-w-0 rounded-2xl border border-line bg-raised p-4 shadow-soft sm:p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-black text-content-secondary">
                {card.label}
              </p>
              <p
                className="mt-2 break-words font-display text-lg font-bold tabular-nums text-content sm:text-xl"
                dir="ltr"
              >
                {card.value}
              </p>
            </div>
            <span
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                card.tone,
              )}
            >
              <card.icon size={17} aria-hidden="true" />
            </span>
          </div>
          <p className="mt-3 truncate text-[11px] font-bold text-content-tertiary">
            {card.hint}
          </p>
        </div>
      ))}
    </section>
  );
}
