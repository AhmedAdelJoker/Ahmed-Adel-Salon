import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, Radar } from "lucide-react";

import { PremiumCard } from "@/components/shared/PremiumUI";
import { cn, formatCurrency } from "@/lib/core/utils";
import { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";
import payrollService from "@/services/payrollService";
import type { Period } from "@/types/payroll";

interface PayrollAnomaly {
  employee_id?: number | string;
  employeeId?: number | string;
  employee_name?: string | null;
  employeeName?: string | null;
  kind?: string;
  severity?: string;
  current_net?: number | string | null;
  currentNet?: number | string | null;
  baseline_net?: number | string | null;
  baselineNet?: number | string | null;
  change_pct?: number | string | null;
  changePct?: number | string | null;
  detail_amount?: number | string | null;
  detailAmount?: number | string | null;
  detail_count?: number | string | null;
  detailCount?: number | string | null;
}

/**
 * Smart-alert bulletin for the selected period (server rules, advisory
 * only): net/commission spikes vs the trailing 3-month baseline, zero-net
 * payslips with advances still pending, and advances aging past 90 days.
 * Nothing here blocks payroll — it tells the owner what to eyeball before
 * locking the period.
 */
export function PayrollAnomalies({ period }: { period: Period }) {
  const { t } = useTranslation("owner");

  const anomaliesQuery = useQuery({
    queryKey: ["payroll-anomalies", period.year, period.month],
    queryFn: () => payrollService.anomalies({ month: period.month, year: period.year }),
  });

  const anomalies = useMemo<PayrollAnomaly[]>(() => {
    const data = anomaliesQuery.data as PayrollAnomaly[] | { items?: PayrollAnomaly[] } | undefined;
    if (Array.isArray(data)) return data;
    return data?.items ?? [];
  }, [anomaliesQuery.data]);

  const messageFor = (anomaly: PayrollAnomaly): string => {
    const name = String(anomaly.employee_name ?? anomaly.employeeName ?? "—");
    const pct = Number(anomaly.change_pct ?? anomaly.changePct ?? 0);
    switch (anomaly.kind) {
      case "net_spike":
        return t("payroll.anomalyNetSpike", { name, pct: Math.abs(pct) });
      case "net_drop":
        return t("payroll.anomalyNetDrop", { name, pct: Math.abs(pct) });
      case "commission_spike":
        return t("payroll.anomalyCommissionSpike", {
          name,
          amount: formatCurrency(anomaly.detail_amount ?? anomaly.detailAmount ?? 0),
        });
      case "zero_net_with_advances":
        return t("payroll.anomalyZeroNet", {
          name,
          amount: formatCurrency(anomaly.detail_amount ?? anomaly.detailAmount ?? 0),
        });
      case "old_pending_advances":
        return t("payroll.anomalyOldAdvances", {
          name,
          count: Number(anomaly.detail_count ?? anomaly.detailCount ?? 0),
        });
      default:
        return name;
    }
  };

  return (
    <PremiumCard noPadding className={`${PAYROLL_CARD_SURFACE} overflow-hidden print:hidden`} animate={false}>
      <div className="flex items-center gap-3 border-b border-line bg-sunken/50 p-4 sm:p-5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-inset text-content-accent">
          <Radar size={16} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-base font-black text-content">{t("payroll.anomaliesTitle")}</h2>
          <p className="mt-0.5 text-xs font-bold text-content-tertiary">{t("payroll.anomaliesDesc")}</p>
        </div>
      </div>

      <div className="p-4 sm:p-5" role="status" aria-live="polite">
        {anomaliesQuery.isLoading ? (
          <div className="h-10 motion-safe:animate-pulse rounded-xl bg-sunken" aria-hidden />
        ) : anomalies.length === 0 ? (
          <p className="flex items-center gap-2 text-sm font-bold text-content-secondary">
            <CheckCircle2 size={15} className="shrink-0 text-success" aria-hidden />
            {t("payroll.noAnomalies")}
          </p>
        ) : (
          <ul className="space-y-2">
            {anomalies.map((anomaly, index) => {
              const danger = anomaly.severity === "danger";
              return (
                <li
                  key={`${String(anomaly.employee_id ?? anomaly.employeeId ?? index)}-${anomaly.kind ?? index}`}
                  className={cn(
                    "flex items-start gap-2.5 rounded-2xl border px-3 py-2.5 text-sm font-bold",
                    danger
                      ? "border-danger-line bg-danger-bg text-danger-content"
                      : "border-warning-line bg-warning-bg text-warning-content",
                  )}
                >
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
                  <span>{messageFor(anomaly)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </PremiumCard>
  );
}

export default PayrollAnomalies;
