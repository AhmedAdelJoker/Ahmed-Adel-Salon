import { AlertTriangle, ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import type { DayAnomaly } from "@/lib/money/financialAnalytics";

export interface AnomalyAlertsProps {
  anomalies: DayAnomaly[];
  onInspectDay: (date: string) => void;
}

export function AnomalyAlerts({ anomalies, onInspectDay }: AnomalyAlertsProps) {
  const { t } = useTranslation("owner");
  if (anomalies.length === 0) return null;

  return (
    <section className="rounded-2xl border border-warning-line bg-warning-bg p-4 sm:p-5 shadow-soft">
      <div className="flex items-start gap-3 mb-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning-bg text-warning">
          <AlertTriangle size={18} aria-hidden />
        </div>
        <div>
          <h3 className="text-sm font-bold text-content">{t("finFeat.anomaly.title")}</h3>
          <p className="text-label-sm font-medium text-content-secondary mt-0.5">{t("finFeat.anomaly.subtitle")}</p>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {anomalies.slice(0, 4).map((a) => (
          <div
            key={`${a.date}-${a.kind}`}
            className="flex items-start gap-3 rounded-xl border border-line/70 bg-raised p-3.5"
          >
            <AlertTriangle
              size={15}
              className={cn("mt-0.5 shrink-0", a.severity === "high" ? "text-danger" : "text-warning")}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <p className="text-label-sm font-bold text-content leading-relaxed">{a.message}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="text-label-sm font-bold">
                  {a.kind === "rev_spike" ? t("finFeat.anomaly.rev") : a.kind === "exp_spike" ? t("finFeat.anomaly.exp") : t("finFeat.anomaly.drop")}
                </Badge>
                {a.severity === "high" && (
                  <Badge className="bg-danger-bg text-danger text-label-sm font-bold border-0">{t("finFeat.anomaly.severityHigh")}</Badge>
                )}
                <button
                  type="button"
                  onClick={() => onInspectDay(a.date)}
                  className="inline-flex items-center gap-1 text-label-sm font-bold text-accent hover:underline ms-auto"
                >
                  {t("finFeat.anomaly.inspect")}
                  <ArrowUpRight size={12} aria-hidden />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}