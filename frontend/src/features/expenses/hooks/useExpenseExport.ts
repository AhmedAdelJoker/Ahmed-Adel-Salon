import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import exportService from "@/services/exportService";
import type { ExpenseExportColumn, ExpenseRecord } from "@/types/expenses";
import { printExpenseStatement } from "@/features/expenses";
import { getIntlLocale, isRTL } from "@/lib/format/locale";
import { salonDayKey } from "@/lib/format/salonTime";

const EXPORT_PAGE_SIZE = 200;
const EXPORT_MAX_ROWS = 5000;

export type ExportColumnsStatus = "idle" | "loading" | "ready" | "error";

/** The salon calendar day the browser is looking at (Africa/Cairo). */
function salonToday(): string {
  return salonDayKey(new Date());
}

/**
 * The export/print slice of the expenses page: CSV/Excel/PDF download (with
 * every active filter applied), the per-column export builder, and the A4
 * printed statement.
 *
 * Extracted verbatim from useExpensesData (same behaviour). `buildFilterParams`
 * is the parent's filter vocabulary, so the exported file and the printed
 * statement always match the rows on screen.
 */
export function useExpenseExport({
  buildFilterParams,
  dateFrom,
  dateTo,
  categoryFilter,
  paymentFilter,
  statusFilter,
  createdByFilter,
  debouncedSearch,
}: {
  buildFilterParams: (base?: Record<string, unknown>) => Record<string, unknown>;
  dateFrom: string;
  dateTo: string;
  categoryFilter: string;
  paymentFilter: string;
  statusFilter: string;
  createdByFilter: string;
  debouncedSearch: string;
}) {
  const { t, i18n } = useTranslation("owner");
  // The base language tag — the app ships "ar" and "en", but the detector may
  // hand over a regional tag ("ar-EG"), which the locale table does not know.
  const docLang = (i18n.resolvedLanguage || i18n.language || "ar").split("-")[0].toLowerCase();
  const locale = getIntlLocale(docLang);
  const docDir = isRTL(docLang) ? "rtl" : "ltr";
  const [exportColumns, setExportColumns] = useState<ExpenseExportColumn[]>([]);
  const [exportColumnsStatus, setExportColumnsStatus] = useState<ExportColumnsStatus>("idle");

  // Shared full-fetch for exports — the CSV button and the print statement
  // both walk every filtered row, not just the current page. The total the
  // API reports for the same filters comes back with it, so a capped export
  // can say how many rows it left out instead of pretending it was complete.
  const collectAllFiltered = useCallback(async () => {
    const collected: ExpenseRecord[] = [];
    let total = 0;
    for (let skip = 0; skip < EXPORT_MAX_ROWS; skip += EXPORT_PAGE_SIZE) {
      const res = await api.get("/expenses", {
        params: buildFilterParams({ limit: EXPORT_PAGE_SIZE, skip }),
      });
      const headers = (res as { headers?: Record<string, unknown> }).headers ?? {};
      const headerTotal = Number(headers["x-total-count"] ?? headers["X-Total-Count"]);
      if (Number.isFinite(headerTotal) && headerTotal >= 0) total = headerTotal;
      const data = res.data;
      const items: ExpenseRecord[] = Array.isArray(data) ? data : data.items || data.data || [];
      collected.push(...items);
      if (items.length < EXPORT_PAGE_SIZE) break;
    }
    return { rows: collected, total };
  }, [buildFilterParams]);

  const fetchExportColumns = useCallback(async () => {
    if (exportColumns.length > 0) return;
    setExportColumnsStatus("loading");
    try {
      const res = await api.get("/exports/expenses/columns");
      setExportColumns(Array.isArray(res.data) ? res.data : []);
      setExportColumnsStatus("ready");
    } catch {
      setExportColumns([]);
      setExportColumnsStatus("error");
    }
  }, [exportColumns.length]);

  const exportToCSV = useCallback(async (
    format: "csv" | "excel" | "pdf" = "csv",
    options: { columns?: string[] } = {},
  ) => {
    const params: Record<string, unknown> = {};
    if (dateFrom) params.start_date = dateFrom;
    if (dateTo) params.end_date = dateTo;
    if (categoryFilter !== "all") params.category = categoryFilter;
    if (paymentFilter !== "all") params.payment_method = paymentFilter;
    if (statusFilter !== "all") params.status = statusFilter;
    if (createdByFilter !== "all") params.created_by = Number(createdByFilter);
    if (debouncedSearch) params.search = debouncedSearch;
    if (options.columns?.length) params.columns = options.columns.join(",");
    const filename = `expenses-${dateFrom || "all"}-${dateTo || salonToday()}`;
    if (format === "excel") return exportService.downloadExcel("/exports/expenses/excel", filename, params);
    if (format === "pdf") return exportService.downloadPdf("/exports/expenses/pdf", filename, params);
    return exportService.downloadCsv("/exports/expenses/csv", filename, params);
  }, [dateFrom, dateTo, categoryFilter, paymentFilter, statusFilter, createdByFilter, debouncedSearch]);

  // Print the filtered statement as an A4 document — an internal review copy.
  // The document itself lives in ./print: the hook only carries the data.
  // `printing` covers the whole fetch+print path, and the fetch itself sits
  // inside the try: a failed /expenses call used to escape as an unhandled
  // rejection with no feedback.
  const [printing, setPrinting] = useState(false);
  const printStatement = useCallback(async () => {
    setPrinting(true);
    try {
      const { rows, total } = await collectAllFiltered();
      if (!rows.length) {
        toast.error(t("expenses.noDataExport"));
        return;
      }
      const rangeLine = [dateFrom ? `${t("expenses.from")} ${dateFrom}` : null, dateTo ? `${t("expenses.to")} ${dateTo}` : null].filter(Boolean).join(" · ") || t("expenses.chipAllTime");
      const truncated = total > rows.length ? { exported: rows.length, total } : undefined;
      if (truncated) {
        toast(t("expenses.exportPartial", { count: rows.length, missing: total - rows.length }), { id: "print-partial", icon: "⚠️" });
      }
      printExpenseStatement(t, { rows, rangeLine, locale: docLang, direction: docDir, dateLocale: locale, truncated });
    } catch {
      toast.error(t("expenses.printFailed"));
    } finally {
      setPrinting(false);
    }
  }, [collectAllFiltered, dateFrom, dateTo, locale, docLang, docDir, t]);

  return { exportToCSV, printStatement, printing, exportColumns, exportColumnsStatus, fetchExportColumns };
}
