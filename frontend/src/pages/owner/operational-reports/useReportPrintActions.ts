import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { SALON_TIMEZONE } from "@/lib/format/salonTime";
import { printOperationalReport } from "@/features/operational-reports";
import type { useOperationalReports } from "@/features/operational-reports";

type ReportsModel = ReturnType<typeof useOperationalReports>;

/**
 * The print sheet and the command-palette bridge.
 *
 * The global palette (Ctrl/Cmd+K) cannot rebuild the print sheet or the staff
 * CSV from the URL alone, so it dispatches `owner-reports-action` and these
 * ref-backed handlers run the page's own actions.
 */
export function useReportPrintActions({
  model,
  compareLabel,
  numberLocale,
  locale,
  dir,
}: {
  model: ReportsModel;
  compareLabel: string;
  numberLocale: string;
  locale: string;
  dir: "rtl" | "ltr";
}): { handlePrint: () => void } {
  const { t } = useTranslation("owner");
  const { rangeLabel, cash, invoices, appointments, failures, exportPerformanceCsv } = model;

  const handlePrint = () => {
    printOperationalReport(t, {
      rangeLabel,
      compareLabel,
      generatedAt: new Date().toLocaleString(numberLocale, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: SALON_TIMEZONE,
      }),
      cash,
      invoices,
      appointments,
      failures,
      locale,
      direction: dir,
    });
  };

  const printRef = useRef(handlePrint);
  printRef.current = handlePrint;
  const exportCsvRef = useRef(exportPerformanceCsv);
  exportCsvRef.current = exportPerformanceCsv;
  useEffect(() => {
    const handler = (event: Event) => {
      const action = (event as CustomEvent<{ action?: string }>).detail?.action;
      if (action === "print") printRef.current();
      else if (action === "export-csv") exportCsvRef.current();
    };
    window.addEventListener("owner-reports-action", handler);
    return () => window.removeEventListener("owner-reports-action", handler);
  }, []);

  return { handlePrint };
}
