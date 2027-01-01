import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Calendar, Clock, Receipt } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatNumber } from "@/lib/core/utils";
import {
  CashflowChart,
  DemandByHour,
  DemandHeatmapPanel,
  OpPanel,
  RankList,
  appointmentStatusKey,
} from "@/features/operational-reports";
import type { useOperationalReports } from "@/features/operational-reports";

type ReportsModel = ReturnType<typeof useOperationalReports>;

/** Operations tab of the reports hub: hourly demand, heatmap and status mix. */
export function OperationsTab({ model }: { model: ReportsModel }) {
  const { t, i18n } = useTranslation("owner");
  const locale = i18n.resolvedLanguage || i18n.language || "ar";
  const { failures, appointments, invoices, previousInvoices, previousFailures, range, setFrom, setTo } = model;

  const peakHour = useMemo(() => {
    let bestHour: string | null = null;
    let bestCount = -1;
    appointments.byHour.forEach((row) => {
      if (row.count > bestCount) {
        bestCount = row.count;
        bestHour = row.hour;
      }
    });
    return bestCount > 0 ? bestHour : null;
  }, [appointments.byHour]);

  const handleDayDrill = (date: string) => {
    setTo(date);
    setFrom(date);
  };

  return (
    <div role="tabpanel" id="oprep-panel-operations" aria-labelledby="oprep-tab-operations" tabIndex={0} className="space-y-5">
      <OpPanel
        title={t("opRep.hourly.title")}
        subtitle={t("opRep.hourly.subtitle")}
        icon={Clock}
        unavailable={failures.appointments}
        actions={
          peakHour ? (
            <Badge variant="outline" size="sm" className="gap-1.5 tracking-normal text-[11px]">
              <span className="h-2 w-2 rounded-full bg-chart-4" />
              {t("opRep.hourly.peak", { hour: peakHour })}
            </Badge>
          ) : undefined
        }
      >
        <DemandByHour data={appointments.byHour} peakHour={peakHour} unavailable={failures.appointments} />
      </OpPanel>

      <DemandHeatmapPanel from={range.from} to={range.to} locale={locale} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <OpPanel
          title={t("opRep.revenueTrend.title")}
          subtitle={t("opRep.revenueTrend.subtitle")}
          icon={BarChart3}
          unavailable={failures.invoices}
        >
          <CashflowChart
            current={invoices.timeline.map((day) => ({
              date: day.date,
              label: day.label,
              income: day.revenue,
              expenses: 0,
              net: day.revenue,
            }))}
            previous={previousInvoices.timeline.map((day) => ({
              date: day.date,
              label: day.label,
              income: day.revenue,
              expenses: 0,
              net: day.revenue,
            }))}
            unavailable={failures.invoices}
            previousUnavailable={previousFailures.invoices}
            showExpenses={false}
            onDayClick={handleDayDrill}
            incomeLabel={t("opRep.revenueTrend.series")}
            previousLabel={t("opRep.revenueTrend.previousSeries")}
            ariaLabel={t("opRep.charts.revenueAria")}
          />
        </OpPanel>

        <OpPanel
          title={t("opRep.revenueTrend.invoiceMix")}
          subtitle={t("opRep.revenueTrend.invoiceMixHint")}
          icon={Receipt}
          unavailable={failures.invoices}
        >
          <RankList
            rows={invoices.paymentMethods.map((method) => ({
              name: t(method.labelKey),
              value: method.value,
              trailing: formatCurrency(method.value),
            }))}
            unavailable={failures.invoices}
            emptyTitle={t("opRep.methods.emptyTitle")}
          />
        </OpPanel>
      </div>

      <OpPanel
        title={t("opRep.status.title")}
        subtitle={t("opRep.status.subtitle")}
        icon={Calendar}
        unavailable={failures.appointments}
      >
        <RankList
          rows={appointments.byStatus.map((row) => ({
            name:
              appointmentStatusKey(row.status) === "opRep.status.other"
                ? `${t("opRep.status.other")} (${row.status})`
                : t(appointmentStatusKey(row.status)),
            value: row.count,
            trailing: formatNumber(row.count),
          }))}
          unavailable={failures.appointments}
          emptyTitle={t("opRep.hourly.emptyTitle")}
        />
      </OpPanel>
    </div>
  );
}
