import toast from "react-hot-toast";
import { useTranslation } from "react-i18next";

import payrollService from "@/services/payrollService";
import { adaptList } from "@/services/apiAdapter";
import { longDayLabel, salonDayKey } from "@/lib/format/salonTime";
import { buildA4Sheet, printA4Document } from "@/lib/print/a4";
import { PAYROLL_STATUS, statusLabelKey } from "@/features/payroll/payrollStatus";
import type { PayrollRecord, Period } from "@/types/payroll";
import { PRINT_PAGE_SIZE } from "./payrollMath";
import { buildPayrollPrintBody, PAYROLL_PRINT_CSS, type PayrollPrintLabels } from "./payrollPrint";

export function usePayrollPrint({
  period,
  periodLabel,
  employeeIdFilter,
  debouncedSearch,
  statusFilter,
  sortParam,
  rawRows,
}: {
  period: Period;
  periodLabel: string;
  employeeIdFilter: string | null;
  debouncedSearch: string;
  statusFilter: string;
  sortParam: string;
  rawRows: PayrollRecord[];
}) {
  const { t, i18n } = useTranslation("owner");
  /**
   * Prints the payroll sheet as a standalone A4 document.
   *
   * `window.print()` printed the live page: the app chrome, the filters, and
   * — because the hero hides itself in print — no month and no totals at all.
   * The document is built from the same rows the table shows (the filters are
   * applied) and printed from a hidden iframe.
   */
  const handlePrint = async () => {
    let rows = rawRows;

    try {
      const response = await payrollService.list({
        month: period.month,
        year: period.year,
        employee_id: employeeIdFilter || undefined,
        q: debouncedSearch || undefined,
        status: statusFilter === "all" ? undefined : statusFilter,
        sort: sortParam,
        page: 1,
        page_size: PRINT_PAGE_SIZE,
      });
      const printed = adaptList<PayrollRecord>(response);
      if (printed.length > 0) rows = printed;
    } catch {
      /* the page's rows are a good enough fallback */
    }

    const filterParts = [
      employeeIdFilter
        ? t("payroll.employeeWithId", { id: employeeIdFilter })
        : t("payroll.printDoc.allEmployees"),
      statusFilter === "all" ? t("payroll.statusAll") : t(`payroll.${statusLabelKey(statusFilter)}`),
      debouncedSearch ? debouncedSearch : null,
    ].filter((part): part is string => Boolean(part));

    const labels: PayrollPrintLabels = {
      title: t("payroll.printDoc.title"),
      period: periodLabel,
      generatedAt: t("payroll.printDoc.generatedAt", { date: longDayLabel(salonDayKey(new Date())) }),
      filters: t("payroll.printDoc.filters", { filters: filterParts.join(" • ") }),
      records: t("payroll.printDoc.records", { count: rows.length }),
      employee: t("payroll.tblEmployee"),
      base: t("payroll.baseLabel"),
      commission: t("payroll.commissionHeader"),
      extras: t("payroll.extrasHeader"),
      deductions: t("payroll.deductionsHeader"),
      advances: t("payroll.advancesTitle"),
      net: t("payroll.netLabel"),
      status: t("payroll.statusHeader"),
      total: t("payroll.printDoc.total"),
      paid: t("payroll.paid"),
      remaining: t("payroll.remaining"),
      statusLabels: Object.fromEntries(
        Object.keys(PAYROLL_STATUS).map((status) => [status, t(`payroll.${statusLabelKey(status)}`)]),
      ),
    };

    // The sheet speaks the interface's language and reads in its direction:
    // a printed run in Arabic for an English screen was the old behaviour.
    const lang = (i18n.resolvedLanguage || i18n.language || "ar").startsWith("en") ? "en" : "ar";
    const html = buildA4Sheet({
      title: labels.title,
      meta: `${labels.period} · ${labels.generatedAt} · ${labels.filters}`,
      body: buildPayrollPrintBody(rows, labels),
      locale: lang,
      direction: lang === "ar" ? "rtl" : "ltr",
      extraCss: PAYROLL_PRINT_CSS,
    });

    try {
      printA4Document(html);
    } catch {
      toast.error(t("payroll.printDoc.failed"));
    }
  };
  return { handlePrint };
}
