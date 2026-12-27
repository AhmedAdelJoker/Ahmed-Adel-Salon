import { ChevronDown, Download, FileSpreadsheet, FileText } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import exportService from "@/services/exportService";

import type { OpRange } from "@/features/operational-reports/types";

/**
 * The three exports behind one menu button.
 *
 * The header used to carry three full buttons (staff CSV, Excel, PDF) that
 * wrapped onto a second row on smaller screens before any data appeared.
 * They now live in one menu; Excel/PDF stay server-side downloads over the
 * current range, and the staff CSV is the page's own export (it needs the
 * loaded ranking), so it arrives as a callback.
 */
export function ReportsExportMenu({
  range,
  csvDisabled = false,
  csvDisabledHint,
  onExportCsv,
}: {
  range: OpRange;
  csvDisabled?: boolean;
  csvDisabledHint?: string;
  onExportCsv: () => void;
}) {
  const { t } = useTranslation("owner");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="h-10 gap-2 rounded-xl border-line px-4 text-[11px] font-black"
        >
          <Download size={14} aria-hidden="true" />
          {t("opRep.exportMenu.button")}
          <ChevronDown size={14} aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          disabled={csvDisabled}
          title={csvDisabled ? csvDisabledHint : undefined}
          onSelect={() => onExportCsv()}
        >
          <Download size={15} aria-hidden="true" />
          {t("opRep.hero.exportCsv")}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            void exportService.downloadExcel("/exports/reports/operational/excel", "operational_report", {
              from_date: range.from,
              to_date: range.to,
            });
          }}
        >
          <FileSpreadsheet size={15} aria-hidden="true" />
          {t("opRep.exportExcel")}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            void exportService.downloadPdf("/exports/reports/operational/pdf", "operational_report", {
              from_date: range.from,
              to_date: range.to,
            });
          }}
        >
          <FileText size={15} aria-hidden="true" />
          {t("opRep.exportPdf")}
        </DropdownMenuItem>
        {/* Scope, stated where the choice is made: these files never follow
            the active tab or its local filters. */}
        <p className="max-w-64 border-t border-line px-2 py-1.5 text-[11px] font-bold leading-relaxed text-content-tertiary">
          {t("opRep.exportMenu.scopeHint")}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
