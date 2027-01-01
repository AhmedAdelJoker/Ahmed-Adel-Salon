import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { cn, formatCurrency } from "@/lib/core/utils";
import { SALON_TIMEZONE } from "@/lib/format/salonTime";
import {
  DataQualityStrip,
  OpHeader,
  OpOnboarding,
  OpSummaryBar,
  ReportsExportMenu,
  longDayLabel,
} from "@/features/operational-reports";
import type { OpSummaryMetric, useOperationalReports } from "@/features/operational-reports";

type ReportsModel = ReturnType<typeof useOperationalReports>;

/**
 * The overview header band: range/print header, the monthly-target strip,
 * the executive summary and the data-quality strip. Extracted verbatim from
 * the page; the range and freshness labels are derived here from the model.
 */
export function OverviewHeaderBlock({
  model,
  metrics,
  onPrint,
}: {
  model: ReportsModel;
  metrics: OpSummaryMetric[];
  onPrint: () => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const {
    preset, applyPreset, range, setFrom, setTo, autoRefresh, setAutoRefresh,
    refresh, failures, invoices, exportPerformanceCsv, activeTab, setActiveTab,
    lastUpdated, compareRange, target, rangeLabel,
  } = model;

  const locale = i18n.resolvedLanguage || i18n.language || "ar";
  const numberLocale = locale.startsWith("ar") ? "ar-EG-u-nu-latn" : locale;

  const lastUpdatedLabel = useMemo(
    () =>
      t("opRep.filters.lastUpdated", {
        time: lastUpdated.toLocaleString(numberLocale, {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
          // The rest of the app buckets days in salon time; a device-clock
          // label on a travelling owner's machine disagreed with the data.
          timeZone: SALON_TIMEZONE,
        }),
      }),
    [lastUpdated, numberLocale, t],
  );

  const compareLabel = useMemo(
    () => `${longDayLabel(compareRange.from)} — ${longDayLabel(compareRange.to)}`,
    [compareRange.from, compareRange.to],
  );

  return (
    <>
      {/* Print always runs: failed sections render as em dashes on paper
          (per-section degradation), never a confident zero. */}
      <OpHeader
        rangeLabel={rangeLabel}
        compareLabel={compareLabel}
        lastUpdatedLabel={lastUpdatedLabel}
        preset={preset}
        applyPreset={applyPreset}
        range={range}
        setFrom={setFrom}
        setTo={setTo}
        autoRefresh={autoRefresh}
        setAutoRefresh={setAutoRefresh}
        refresh={refresh}
        onPrint={onPrint}
        canPrint={activeTab === "overview"}
        disabledHint={t("opRep.filters.printOverviewOnly")}
        failures={failures}
      >
        <ReportsExportMenu
          range={range}
          csvDisabled={failures.invoices || !invoices.staffRanking.length}
          csvDisabledHint={failures.invoices ? t("opRep.sources.exportDisabled") : undefined}
          onExportCsv={() => exportPerformanceCsv()}
        />
      </OpHeader>

      {target?.inSingleMonth && target.pct !== null && (
        <section
          className="rounded-2xl border border-line bg-raised p-4 shadow-soft print:hidden"
          aria-label={t("opRep.target.title")}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13px] font-black text-content">{t("opRep.target.title")}</h2>
            <span className="text-[11px] font-bold tabular-nums text-content-secondary">
              {t("opRep.target.progress", {
                pct: target.pct.toFixed(1),
                target: formatCurrency(target.monthlyTarget),
              })}
            </span>
          </div>
          <div
            className="relative mt-3 h-2 overflow-hidden rounded-full bg-sunken"
            role="progressbar"
            aria-valuenow={Math.round(Math.min(100, Math.max(0, target.pct)))}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t("opRep.target.title")}
          >
            <div
              className={cn(
                "h-full rounded-full transition-all",
                target.paceDeltaPct !== null && target.paceDeltaPct < -10
                  ? "bg-warning"
                  : "bg-accent",
              )}
              style={{ width: `${Math.min(100, Math.max(0, target.pct))}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] font-bold text-content-secondary">
            {target.expectedPct !== null &&
              `${t("opRep.target.expected", { pct: target.expectedPct.toFixed(1) })} • `}
            {target.paceDeltaPct === null
              ? ""
              : target.paceDeltaPct < -10
                ? t("opRep.target.behind", { delta: Math.abs(target.paceDeltaPct).toFixed(1) })
                : target.paceDeltaPct > 10
                  ? t("opRep.target.ahead", { delta: target.paceDeltaPct.toFixed(1) })
                  : t("opRep.target.onTrack")}
          </p>
        </section>
      )}

      <OpOnboarding metrics={metrics} />
      <OpSummaryBar
        title={t("opRep.summary.title")}
        subtitle={t("opRep.summary.subtitle")}
        metrics={metrics}
        onMetricClick={(metric) => {
          if (metric.tab) setActiveTab(metric.tab);
        }}
      />

      <DataQualityStrip />
    </>
  );
}
