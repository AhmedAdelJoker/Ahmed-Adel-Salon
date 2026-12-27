import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Activity, Calendar, Clock, Receipt, Scissors, TrendingUp, Users, Wallet } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/core/utils";
import {
  CashflowChart,
  DayInvoicesDialog,
  MixDonut,
  OpEmpty,
  OpKpiCell,
  OpPanel,
} from "@/features/operational-reports";
import type { useOperationalReports } from "@/features/operational-reports";

type ReportsModel = ReturnType<typeof useOperationalReports>;

/** Overview tab of the reports hub: the four extra KPIs plus the chart band. */
export function OverviewTab({ model }: { model: ReportsModel }) {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();
  const [dayDrill, setDayDrill] = useState<string | null>(null);
  const {
    setActiveTab, failures, cash, deltas, invoices, previousCash,
    previousFailures, appointments, setFrom, setTo,
  } = model;

  // The chart click answers "show me this day" with the day's invoices;
  // narrowing the whole report to that day is the dialog's explicit action.
  const viewDayRange = (date: string) => {
    setTo(date);
    setFrom(date);
    setDayDrill(null);
  };

  return (
    <div role="tabpanel" id="oprep-panel-overview" aria-labelledby="oprep-tab-overview" tabIndex={0} className="space-y-5">
      {/* The executive strip above already carries income, net profit,
          revenue, accrual profit and completion. Repeating them here
          pushed the charts two screens down, so this row only adds the
          four figures the strip does not show. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <OpKpiCell
          label={t("opRep.stats.expenses")}
          onClick={() => setActiveTab("ledger")}
          value={failures.cash ? null : cash.expenses}
          delta={deltas.expenses}
          icon={Receipt}
          money
          invertDelta
          accent="danger"
          hint={failures.cash ? undefined : t("opRep.kpi.cashBasis")}
          definition={t("opRep.definitions.expenses")}
        />
        <OpKpiCell
          label={t("opRep.stats.invoices")}
          onClick={() => setActiveTab("performance")}
          value={failures.invoices ? null : invoices.count}
          delta={deltas.count}
          icon={Receipt}
          hint={failures.invoices ? undefined : t("opRep.kpi.invoicesHint", { avg: formatCurrency(invoices.avgTicket) })}
        />
        <OpKpiCell
          label={t("opRep.stats.customers")}
          onClick={() => setActiveTab("performance")}
          value={failures.invoices ? null : invoices.customers}
          delta={deltas.customers}
          icon={Users}
          hint={t("opRep.kpi.customersHint")}
        />
        <OpKpiCell
          label={t("opRep.stats.services")}
          onClick={() => setActiveTab("performance")}
          value={failures.invoices ? null : invoices.services}
          delta={deltas.services}
          icon={Scissors}
          hint={t("opRep.kpi.servicesHint")}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <OpPanel
          className="xl:col-span-2"
          title={t("opRep.cashflow.title")}
          subtitle={t("opRep.cashflow.subtitle")}
          icon={TrendingUp}
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" size="sm" className="gap-1.5 tracking-normal text-[11px]">
                <span className="h-2 w-2 rounded-full bg-chart-3" />
                {t("opRep.cashflow.income")}
              </Badge>
              <Badge variant="outline" size="sm" className="gap-1.5 tracking-normal text-[11px]">
                <span className="h-2 w-2 rounded-full bg-chart-7" />
                {t("opRep.cashflow.expenses")}
              </Badge>
              {!previousFailures.cash && (
                <Badge variant="outline" size="sm" className="gap-1.5 tracking-normal text-[11px]">
                  <span className="h-2 w-2 rounded-full bg-chart-6" />
                  {t("opRep.cashflow.previousIncome")}
                </Badge>
              )}
            </div>
          }
          unavailable={failures.cash}
        >
          <CashflowChart
            current={cash.timeline}
            previous={previousCash.timeline}
            unavailable={failures.cash}
            previousUnavailable={previousFailures.cash}
            onDayClick={setDayDrill}
          />
        </OpPanel>

        <OpPanel
          title={t("opRep.expenseChart.title")}
          subtitle={t("opRep.expenseChart.subtitle")}
          icon={Receipt}
          unavailable={failures.cash}
        >
          <MixDonut
            onSliceClick={() => setActiveTab("ledger")}
            items={cash.categories.filter((category) => category.value > 0)}
            total={cash.expenses}
            centerLabel={t("opRep.expenseChart.total")}
            emptyTitle={t("opRep.expenseChart.emptyTitle")}
            unavailable={failures.cash}
            otherLabel={t("opRep.types.other")}
            ariaLabel={t("opRep.charts.expenseAria")}
          />
        </OpPanel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <OpPanel
          title={t("opRep.operations.title")}
          subtitle={t("opRep.operations.subtitle")}
          icon={Activity}
          unavailable={failures.appointments}
          actions={
            !failures.appointments ? (
              <Badge variant="outline" size="sm" className="tracking-normal text-[11px]">
                {t("opRep.operations.completion", { pct: appointments.completionPct.toFixed(1) })}
              </Badge>
            ) : undefined
          }
        >
          {failures.appointments ? (
            <OpEmpty title={t("opRep.panel.unavailable")} />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <OpKpiCell
                label={t("opRep.operations.booked")}
                value={appointments.booked}
                icon={Calendar}
                hint={t("opRep.operations.bookedHint")}
              />
              <OpKpiCell
                label={t("opRep.operations.completed")}
                value={appointments.completed}
                icon={Activity}
                accent="success"
                hint={t("opRep.operations.completedHint", { pct: appointments.completionPct.toFixed(1) })}
              />
              <OpKpiCell
                label={t("opRep.operations.cancelled")}
                value={appointments.cancelled}
                icon={Clock}
                accent="danger"
                hint={t("opRep.operations.cancelledHint", { pct: appointments.cancelledPct.toFixed(1) })}
              />
              <OpKpiCell
                label={t("opRep.operations.noShow")}
                value={appointments.noShow}
                icon={Users}
                accent="warning"
                hint={t("opRep.operations.noShowHint", { pct: appointments.noShowPct.toFixed(1) })}
              />
            </div>
          )}
        </OpPanel>

        <OpPanel
          title={t("opRep.methods.title")}
          subtitle={t("opRep.methods.subtitle")}
          icon={Wallet}
          unavailable={failures.cash}
        >
          <MixDonut
            onSliceClick={() => setActiveTab("ledger")}
            items={cash.methods}
            total={failures.cash ? 0 : cash.income}
            centerLabel={t("opRep.methods.total")}
            emptyTitle={t("opRep.methods.emptyTitle")}
            unavailable={failures.cash}
            otherLabel={t("opRep.methods.other")}
            ariaLabel={t("opRep.charts.methodsAria")}
          />
        </OpPanel>
      </div>

      <DayInvoicesDialog
        date={dayDrill}
        onClose={() => setDayDrill(null)}
        onOpenInvoice={(invoiceNo) => navigate(`/invoices?q=${encodeURIComponent(invoiceNo)}`)}
        onViewDay={viewDayRange}
      />
    </div>
  );
}
