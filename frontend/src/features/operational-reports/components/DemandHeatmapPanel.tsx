import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { cn } from "@/lib/core/utils";

import { OpPanel } from "@/features/operational-reports/components/OpPrimitives";
import type { DemandHeatmapPayload } from "@/features/operational-reports/apiTypes";

type HeatmapMetric = "invoices" | "appointments";

/**
 * Demand heatmap (weekday × hour) from /reports/demand-heatmap.
 *
 * Two matrices come back: real invoices and booked appointments. The
 * staffing question ("which hours actually carry demand?") needs both, so a
 * small segmented control switches them instead of quietly rendering only
 * the invoice matrix. An error renders inside its own panel chrome (never
 * blanks the operations tab), and a failed background refetch keeps the
 * last good matrix.
 */
export function DemandHeatmapPanel({ from, to, locale }: { from: string; to: string; locale: string }) {
  const { t } = useTranslation("owner");
  const [metric, setMetric] = useState<HeatmapMetric>("invoices");

  const { data, isError } = useQuery({
    queryKey: ["reports-demand-heatmap", from, to],
    queryFn: async () =>
      (await api.get("/reports/demand-heatmap", { params: { from_date: from, to_date: to } }))
        .data as DemandHeatmapPayload,
    staleTime: 60_000,
    retry: false,
  });

  const matrix = data?.[metric] ?? null;

  const max = useMemo(
    () => (matrix ? Math.max(1, ...matrix.flat()) : 1),
    [matrix],
  );
  const weekdayLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale.startsWith("en") ? "en-GB" : "ar-EG", {
      weekday: "short",
    });
    // 2024-01-01 was a Monday — offsets 0..6 walk Mon..Sun.
    return Array.from({ length: 7 }, (_, i) =>
      formatter.format(new Date(2024, 0, 1 + i)),
    );
  }, [locale]);

  // An error says so instead of blanking the whole panel (a diagnostics
  // widget must never look like "no demand") - but only when nothing is
  // cached: a failed background refetch keeps the last good matrix.
  if (isError && !data) {
    return (
      <OpPanel title={t("opRep.heatmap.title")} subtitle={t("opRep.heatmap.hint")} icon={Clock}>
        <p role="alert" className="rounded-xl border border-line bg-sunken/40 p-4 text-xs font-bold text-content-secondary">
          {t("opRep.heatmap.unavailable")}
        </p>
      </OpPanel>
    );
  }

  if (!matrix) return null;

  const metricLabel = t(
    metric === "invoices" ? "opRep.heatmap.metricInvoices" : "opRep.heatmap.metricAppointments",
  );

  return (
    <OpPanel
      title={t("opRep.heatmap.title")}
      subtitle={t("opRep.heatmap.hint")}
      icon={Clock}
      actions={
        <div className="flex items-center gap-1 rounded-xl border border-line bg-sunken/40 p-1">
          {(["invoices", "appointments"] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={metric === id}
              onClick={() => setMetric(id)}
              className={cn(
                "h-7 rounded-lg px-2.5 text-[11px] font-black transition-colors",
                metric === id
                  ? "bg-raised text-content shadow-sm"
                  : "text-content-secondary hover:text-content",
              )}
            >
              {t(id === "invoices" ? "opRep.heatmap.metricInvoices" : "opRep.heatmap.metricAppointments")}
            </button>
          ))}
        </div>
      }
    >
      <div dir="ltr" className="overflow-x-auto">
        <div
          className="grid min-w-[620px] items-center gap-1"
          style={{ gridTemplateColumns: "3.25rem repeat(24, minmax(0, 1fr))" }}
          role="img"
          aria-label={t("opRep.heatmap.title")}
        >
          <span aria-hidden="true" />
          {Array.from({ length: 24 }, (_, hour) => (
            <span
              key={hour}
              className="text-center text-[11px] font-bold tabular-nums text-content-tertiary"
            >
              {hour % 3 === 0 ? hour : ""}
            </span>
          ))}
          {matrix.map((row, weekday) => (
            <Fragment key={weekday}>
              <span className="truncate text-[11px] font-bold text-content-secondary">
                {weekdayLabels[weekday]}
              </span>
              {row.map((value, hour) => (
                <span
                  key={`${weekday}-${hour}`}
                  title={`${weekdayLabels[weekday]} ${hour}:00 — ${value} ${metricLabel}`}
                  className="h-6 rounded-[4px] bg-accent"
                  style={{ opacity: 0.05 + 0.95 * (value / max) }}
                />
              ))}
            </Fragment>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 text-[11px] font-bold text-content-tertiary">
        <span>{t("opRep.heatmap.legendLow")}</span>
        <span
          className="h-2 w-24 rounded-full bg-gradient-to-r from-accent/5 to-accent"
          aria-hidden="true"
        />
        <span>{t("opRep.heatmap.legendHigh")}</span>
      </div>
      <table className="sr-only">
        <caption>
          {t("opRep.heatmap.title")} — {metricLabel}
        </caption>
        <tbody>
          {matrix.map((row, weekday) => (
            <tr key={weekday}>
              <th scope="row">{weekdayLabels[weekday]}</th>
              {row.map((value, hour) => (
                <td key={hour}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </OpPanel>
  );
}
