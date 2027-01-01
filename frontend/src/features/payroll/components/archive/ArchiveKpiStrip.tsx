import { useTranslation } from "react-i18next";
import { BadgeCheck, TrendingUp, Users, Wallet } from "lucide-react";

import { MetricCard } from "@/components/shared/MetricCard";
import { usePayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";

/** Whole-filter aggregates the archive's KPI strip reports. */
export interface ArchiveKpis {
  sum: number;
  count: number;
  total: number;
  paid: number;
  paidSum: number;
  avg: number;
  cancelled: number;
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: typeof Wallet;
  label: string;
  value: string;
  hint: string;
  tone: "accent" | "success" | "info" | "neutral";
}) {
  return (
    <MetricCard label={label} value={value} icon={Icon} tone={tone} hint={hint} size="lg" />
  );
}

/**
 * KPI strip of the payroll archive: totals over the WHOLE filtered set as the
 * server aggregates them (never the loaded page's subtotal), converted to the
 * display currency like every other payroll figure.
 */
export function ArchiveKpiStrip({ kpis }: { kpis: ArchiveKpis }) {
  const { t } = useTranslation("owner");
  const money = usePayrollMoney();

  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        icon={Wallet}
        label={t("payrollArch.statTotal")}
        value={money.format(kpis.sum)}
        hint={t("payrollArch.statTotalHint", { count: kpis.count, total: kpis.total })}
        tone="accent"
      />
      <KpiCard
        icon={BadgeCheck}
        label={t("payrollArch.statPaid")}
        value={t("payrollArch.paidCount", { count: kpis.paid })}
        hint={`${t("payrollArch.paidOf", { count: kpis.count })} · ${money.format(kpis.paidSum)}`}
        tone="success"
      />
      <KpiCard
        icon={TrendingUp}
        label={t("payrollArch.statAvg")}
        value={money.format(kpis.avg)}
        hint={t("payrollArch.statAvgHint")}
        tone="info"
      />
      <KpiCard
        icon={Users}
        label={t("payrollArch.recordCount", { count: kpis.total })}
        value={String(kpis.total)}
        hint={
          kpis.cancelled > 0
            ? `${t("payrollArch.statusCancelled")}: ${kpis.cancelled}`
            : t("payrollArch.filterSubtitle")
        }
        tone="neutral"
      />
    </section>
  );
}
