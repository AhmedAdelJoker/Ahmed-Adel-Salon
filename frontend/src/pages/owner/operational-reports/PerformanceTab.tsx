import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Receipt, Scissors, TrendingUp, Users, Wallet } from "lucide-react";

import { formatCurrency } from "@/lib/core/utils";
import {
  OpKpiCell,
  OpPanel,
  OpTruncationNotice,
  RankList,
  RevenueBridge,
  ServiceRanking,
  StaffPerformanceTable,
} from "@/features/operational-reports";
import type { useOperationalReports } from "@/features/operational-reports";

type ReportsModel = ReturnType<typeof useOperationalReports>;

/** Performance tab of the reports hub: sales KPIs, bridge, staff and services. */
export function PerformanceTab({
  model,
  onOpenEmployees,
}: {
  model: ReportsModel;
  /** Drill-down into the unified employee-performance view. */
  onOpenEmployees: () => void;
}) {
  const { t } = useTranslation("owner");
  const { failures, invoices, deltas, exportPerformanceCsv } = model;

  const staffRevenue = useMemo(
    () => invoices.staffRanking.reduce((sum, staff) => sum + staff.revenue, 0),
    [invoices.staffRanking],
  );

  const mostExecuted = useMemo(
    () => [...invoices.serviceRanking].sort((a, b) => b.count - a.count).slice(0, 8),
    [invoices.serviceRanking],
  );
  const highestRevenue = useMemo(
    () => [...invoices.serviceRanking].sort((a, b) => b.revenue - a.revenue).slice(0, 8),
    [invoices.serviceRanking],
  );

  return (
    <div role="tabpanel" id="oprep-panel-performance" aria-labelledby="oprep-tab-performance" tabIndex={0} className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <OpKpiCell
          label={t("opRep.performance.totalSales")}
          value={failures.invoices ? null : invoices.revenue}
          delta={deltas.revenue}
          icon={TrendingUp}
          money
          accent="accent"
          hint={failures.invoices ? undefined : t("opRep.performance.totalSalesHint", { gross: formatCurrency(invoices.grossRevenue) })}
          definition={t("opRep.definitions.netSales")}
        />
        <OpKpiCell
          label={t("opRep.performance.totalServices")}
          value={failures.invoices ? null : invoices.services}
          delta={deltas.services}
          icon={Scissors}
          hint={t("opRep.performance.totalServicesHint")}
        />
        <OpKpiCell
          label={t("opRep.performance.products")}
          value={failures.invoices ? null : invoices.productCount}
          icon={Wallet}
          hint={failures.invoices ? undefined : t("opRep.performance.productsHint", { value: formatCurrency(invoices.productRevenue) })}
        />
        <OpKpiCell
          label={t("opRep.performance.staffCount")}
          value={failures.invoices ? null : invoices.staffRanking.length}
          icon={Users}
          hint={t("opRep.performance.staffCountHint")}
        />
        <OpKpiCell
          label={t("opRep.performance.avgTicket")}
          value={failures.invoices ? null : invoices.avgTicket}
          delta={deltas.avgTicket}
          icon={Receipt}
          money
        />
      </div>

      <RevenueBridge
        gross={invoices.grossRevenue}
        discount={invoices.discount}
        tax={invoices.tax}
        net={invoices.revenue}
        products={invoices.productRevenue}
        staff={staffRevenue}
        unattributed={invoices.unattributedRevenue}
        difference={invoices.bridgeDifference}
        unavailable={failures.invoices}
      />

      <OpPanel
        title={t("opRep.team.title")}
        subtitle={t("opRep.team.subtitle")}
        icon={Users}
        unavailable={failures.invoices}
      >
        <StaffPerformanceTable
          rows={invoices.staffRanking}
          unavailable={failures.invoices}
          onExport={exportPerformanceCsv}
          onRowClick={onOpenEmployees}
        />
        <OpTruncationNotice rows={invoices.fetched} total={invoices.total} />
      </OpPanel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <OpPanel
          title={t("opRep.services.title")}
          subtitle={t("opRep.services.subtitle")}
          icon={Scissors}
          unavailable={failures.invoices}
        >
          <ServiceRanking rows={mostExecuted} metric="count" unavailable={failures.invoices} emptyTitle={t("opRep.services.emptyTitle")} />
        </OpPanel>

        <OpPanel
          title={t("opRep.services.byRevenue")}
          subtitle={t("opRep.services.byRevenueHint")}
          icon={BarChart3}
          unavailable={failures.invoices}
        >
          <RankList
            rows={highestRevenue.map((service) => ({
              name: service.name,
              value: service.revenue,
              trailing: formatCurrency(service.revenue),
            }))}
            unavailable={failures.invoices}
            emptyTitle={t("opRep.services.emptyTitle")}
          />
        </OpPanel>
      </div>
    </div>
  );
}
