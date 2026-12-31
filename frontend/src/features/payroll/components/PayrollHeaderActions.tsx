import { useTranslation } from "react-i18next";
import {
  Archive,
  Download,
  FileSpreadsheet,
  Landmark,
  MinusCircle,
  Printer,
  RefreshCw,
  Send,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";
import exportService from "@/services/exportService";
import { SavedViewsMenu } from "@/features/operational-reports";
import { PayrollDensityControl } from "@/features/payroll/components/PayrollDensityControl";
import type { Period } from "@/types/payroll";

export interface PayrollHeaderActionsProps {
  period: Period;
  setPeriod: React.Dispatch<React.SetStateAction<Period>>;
  employeeIdFilter: string | null;
  searchTerm: string;
  setSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  statusFilter: string;
  setStatusFilter: React.Dispatch<React.SetStateAction<string>>;
  viewMode: "table" | "grid";
  setViewMode: React.Dispatch<React.SetStateAction<"table" | "grid">>;
  handlePrint: () => void;
  navigate: (to: string) => void;
  onShowDischarge: () => void;
  onNewAdvance: () => void;
  onRecalculate: () => void;
  canEditPayroll?: boolean;
  loading: boolean;
  refreshing: boolean;
}

/**
 * The ReportShell header action cluster: export/print/transfers/archive +
 * density, saved views, discharge, new advance and recalculate. Pure
 * presentational wiring - every value arrives as a prop from the page (the
 * usePayroll facade owns all state); the exportParams object is render-local
 * here because it is built only from props. PYR-005 split; payroll convention:
 * internal useTranslation.
 */
export function PayrollHeaderActions({
  period,
  setPeriod,
  employeeIdFilter,
  searchTerm,
  setSearchTerm,
  statusFilter,
  setStatusFilter,
  viewMode,
  setViewMode,
  handlePrint,
  navigate,
  onShowDischarge,
  onNewAdvance,
  onRecalculate,
  canEditPayroll = true,
  loading,
  refreshing,
}: PayrollHeaderActionsProps) {
  const { t } = useTranslation("owner");

  /**
   * The export follows the screen: the same employee, status and search
   * filters the table shows, so the file and the page cannot disagree.
   */
  const exportParams = {
    month: period.month,
    year: period.year,
    employee_id: employeeIdFilter || undefined,
    status: statusFilter === "all" ? undefined : statusFilter,
    q: searchTerm.trim() || undefined,
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => exportService.downloadCsv("/exports/payroll/csv", "payroll_report", exportParams)}
          className="h-9 rounded-xl px-3 text-[11px] font-black"
        >
          <Download size={14} className="me-1.5" aria-hidden />
          CSV
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => exportService.downloadExcel("/exports/payroll/excel", "payroll_report", exportParams)}
          className="h-9 rounded-xl px-3 text-[11px] font-black"
        >
          <FileSpreadsheet size={14} className="me-1.5 text-success" aria-hidden />
          Excel
        </Button>
        <Button variant="outline" size="sm" onClick={handlePrint} className="h-9 rounded-xl px-3 text-[11px] font-black">
          <Printer size={14} className="me-1.5" aria-hidden />
          {t("payroll.print")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            exportService.downloadCsv("/exports/payroll/transfers", "payroll_transfers", {
              month: period.month,
              year: period.year,
            })
          }
          className="h-9 rounded-xl px-3 text-[11px] font-black"
          title={t("payroll.transfers")}
        >
          <Send size={14} className="me-1.5" aria-hidden />
          {t("payroll.transfers")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate("/owner/payroll/archive")}
          className="h-9 rounded-xl px-3 text-[11px] font-black"
        >
          <Archive size={14} className="me-1.5" aria-hidden />
          {t("payroll.archive")}
        </Button>
        <PayrollDensityControl />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SavedViewsMenu
          kind="payroll"
          current={{
            period: { month: period.month, year: period.year },
            q: searchTerm,
            status: statusFilter,
            view: viewMode,
          }}
          onApply={(payload) => {
            const p = payload as {
              period?: { month: number; year: number };
              q?: string;
              status?: string;
              view?: string;
            };
            if (p.period) setPeriod(p.period);
            setSearchTerm(p.q ?? "");
            setStatusFilter(p.status ?? "all");
            setViewMode(p.view === "grid" ? "grid" : "table");
          }}
        />
        <Button
          variant="outline"
          size="sm"
          onClick={onShowDischarge}
          className="h-9 rounded-xl border-line-accent bg-accent-soft/40 px-3 text-[11px] font-black text-content-accent hover:bg-accent-soft"
        >
          <Landmark size={14} className="me-1.5" aria-hidden />
          {t("payroll.dischargeSectionTitle")}
        </Button>
        {canEditPayroll ? (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={onNewAdvance}
              className="h-9 rounded-xl border-danger-line bg-danger-bg px-3 text-[11px] font-black text-danger-content transition-colors hover:border-danger hover:bg-danger hover:text-white dark:hover:text-zinc-950"
            >
              <MinusCircle size={14} className="me-1.5" aria-hidden />
              {t("payroll.advance")}
            </Button>
            <Button
              onClick={onRecalculate}
              disabled={loading || refreshing}
              className="h-9 rounded-xl bg-accent px-5 font-black text-white shadow-accent hover:bg-accent-strong focus-visible:ring-2 focus-visible:ring-accent-500/60"
            >
              <RefreshCw size={14} className={cn("me-1.5", refreshing && "animate-spin motion-reduce:animate-none")} aria-hidden />
              {t("payroll.recalculate")}
            </Button>
          </>
        ) : null}
      </div>
    </>
  );
}

export default PayrollHeaderActions;