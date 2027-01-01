import { BellRing, Download, Info, LayoutGrid } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { cn } from "@/lib/core/utils";
import { REPORT_EXPORTS } from "@/features/financial-reports/constants";

export interface ReportsTabPanelProps {
  canEditTarget: boolean;
  exporting: string | null;
  hasData: boolean;
  fromDate: string;
  toDate: string;
  onExportBundle: () => void;
  onExport: (endpoint: string, file: string, type: "pdf" | "excel") => void;
}

/**
 * The "Reports & schedules" tab: a schedule-moved CTA (editors only) plus the
 * export gallery (the server zip bundle and the five individual reports).
 * Presentational - the page owns the export handlers and the exporting /
 * hasData / range state, and passes them in (CBX-wave financial-reports split).
 */
export function ReportsTabPanel({
  canEditTarget,
  exporting,
  hasData,
  fromDate,
  toDate,
  onExportBundle,
  onExport,
}: ReportsTabPanelProps) {
  const { t } = useTranslation("owner");
  return (
    <>
      {canEditTarget && (
        <ContentPanel
          title={<span className="flex items-center gap-2"><BellRing size={16} className="text-info" /> {t("finRep.sched.title")}</span>}
          subtitle={t("finRep.sched.subtitle")}
          className="print:hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-xs font-bold leading-relaxed text-content-secondary">
              {t("finRep.sched.movedDesc")}
            </p>
            <Button asChild className="h-11 gap-2 rounded-xl text-xs font-semibold">
              <Link to="/owner/reports#report-schedules">
                <BellRing size={15} /> {t("finRep.sched.movedCta")}
              </Link>
            </Button>
          </div>
        </ContentPanel>
      )}

      <ContentPanel
        title={<span className="flex items-center gap-2"><LayoutGrid size={16} className="text-accent" /> {t("finRep.exports.title")}</span>}
        subtitle={t("finRep.exports.subtitle", { from: fromDate, to: toDate })}
        className="print:hidden"
      >
        {!hasData && (
          <p className="mb-4 rounded-xl border border-dashed border-line bg-sunken/60 px-3 py-2 text-label-sm font-medium text-content-secondary">{t("finRep.exports.emptyNote")}</p>
        )}

        <div className="mb-5 flex flex-col items-start justify-between gap-3 rounded-2xl border border-accent/25 bg-accent-soft/40 p-4 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <p className="text-sm font-bold text-content">{t("finRep.exports.bundleTitle")}</p>
            <p className="mt-1 text-xs font-medium leading-relaxed text-content-secondary">{t("finRep.exports.bundleDesc")}</p>
          </div>
          <Button
            onClick={onExportBundle}
            loading={exporting === "/exports/reports/bundle/zip"}
            disabled={exporting !== null || !hasData}
            title={!hasData ? t("finRep.exports.noDataTitle") : t("finRep.exports.bundleCta")}
            className="min-h-11 shrink-0 gap-2 rounded-xl px-4 text-xs font-bold"
          >
            <Download size={16} /> {t("finRep.exports.bundleCta")}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {REPORT_EXPORTS.map((item) => (
            <div key={item.endpoint} className="group flex flex-col gap-4 rounded-2xl border border-line bg-raised p-5 shadow-soft transition-all duration-base hover:shadow-elev2">
              <div className="flex items-start justify-between gap-3">
                <span className={cn("flex h-12 w-12 items-center justify-center rounded-2xl transition-transform duration-base", item.color)}>
                  <item.icon size={24} />
                </span>
                <Badge variant="outline" className="text-label-sm font-semibold">{t(item.format)}</Badge>
              </div>
              <div>
                <h3 className="mb-1.5 text-base font-semibold text-content">{t(item.title)}</h3>
                <p className="mb-2.5 text-xs font-medium leading-relaxed text-content-secondary">{t(item.desc)}</p>
                <div className="flex items-start gap-2 rounded-xl border border-dashed border-line bg-sunken/60 p-2.5">
                  <Info size={14} className="mt-0.5 shrink-0 text-accent" />
                  <p className="text-label-sm font-medium leading-relaxed text-content-secondary">{t(item.details)}</p>
                </div>
              </div>
              <Button
                onClick={() => onExport(item.endpoint, item.file, item.type)}
                loading={exporting === item.endpoint}
                disabled={exporting !== null || !hasData}
                title={!hasData ? t("finRep.exports.noDataTitle") : t("finRep.exports.exportNow")}
                className="mt-auto h-11 w-full gap-2 rounded-xl text-xs font-semibold"
              >
                <Download size={16} /> {t("finRep.exports.exportNow")}
              </Button>
            </div>
          ))}
        </div>
      </ContentPanel>
    </>
  );
}

export default ReportsTabPanel;