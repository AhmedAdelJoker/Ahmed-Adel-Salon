import { AlertTriangle, ArrowUpRight, CheckCircle2, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import type { DayAnomaly } from "@/lib/money/financialAnalytics";

export interface AnomalyAlertsProps {
  anomalies: DayAnomaly[];
  onInspectDay: (date: string) => void;
  /** False when the window has too few trading days to judge (see anomalySample). */
  sampleSufficient?: boolean;
  sampleLabel?: string;
}

export function AnomalyAlerts({ anomalies, onInspectDay, sampleSufficient = true, sampleLabel }: AnomalyAlertsProps) {
  const { t } = useTranslation("owner");

  if (anomalies.length === 0 && !sampleSufficient) {
    return (
      <section className="flex items-start gap-3 rounded-2xl border border-line bg-sunken/50 p-4 shadow-soft sm:p-5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sunken text-content-secondary" aria-hidden>
          <Info size={18} />
        </span>
        <div>
          <h2 className="text-sm font-bold text-content">{t("finFeat.anomaly.insufficientTitle")}</h2>
          <p className="mt-1 text-label-sm font-medium leading-relaxed text-content-secondary">
            {t("finFeat.anomaly.insufficientHint")}
            {sampleLabel ? ` ${sampleLabel}` : ""}
          </p>
        </div>
      </section>
    );
  }

  if (anomalies.length === 0) {
    return (
      <section className="flex items-start gap-3 rounded-2xl border border-success-line bg-success-bg/40 p-4 shadow-soft sm:p-5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-bg text-success-content" aria-hidden>
          <CheckCircle2 size={18} />
        </span>
        <div>
          <h2 className="text-sm font-bold text-content">{t("finFeat.anomaly.allClearTitle")}</h2>
          <p className="mt-1 text-label-sm font-medium leading-relaxed text-content-secondary">{t("finFeat.anomaly.allClearHint")}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-warning-line bg-warning-bg p-4 shadow-soft sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning-bg text-warning" aria-hidden>
          <AlertTriangle size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-content">{t("finFeat.anomaly.title")}</h2>
          <p className="mt-1 line-clamp-2 text-label-sm font-medium leading-relaxed text-content-secondary">{t("finFeat.anomaly.subtitle")}</p>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {anomalies.slice(0, 3).map((anomaly) => (
          <div key={`${anomaly.date}-${anomaly.kind}`} className="rounded-xl border border-line/70 bg-raised p-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle size={15} className={cn("mt-0.5 shrink-0", anomaly.severity === "high" ? "text-danger" : "text-warning")} aria-hidden />
              <p className="min-w-0 flex-1 text-label-sm font-bold leading-relaxed text-content">{anomaly.message}</p>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="text-label-sm font-bold">
                {anomaly.kind === "rev_spike" ? t("finFeat.anomaly.rev") : anomaly.kind === "exp_spike" ? t("finFeat.anomaly.exp") : t("finFeat.anomaly.drop")}
              </Badge>
              {anomaly.severity === "high" && <Badge className="border-0 bg-danger-bg text-label-sm font-bold text-danger">{t("finFeat.anomaly.severityHigh")}</Badge>}
              <button
                type="button"
                onClick={() => onInspectDay(anomaly.date)}
                className="focus-ring ms-auto inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-label-sm font-bold text-accent hover:bg-accent/5"
              >
                {t("finFeat.anomaly.inspect")}
                <ArrowUpRight size={12} aria-hidden />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
