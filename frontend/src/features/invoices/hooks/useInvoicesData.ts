/**
 * Invoices feature: list/filter/sort/pagination data.
 *
 * All filtering and sorting happens on the server so the numbers describe the
 * whole selected period, not just the 20 rows currently on screen. Every
 * request is sequence-guarded: a slow response for an old filter can never
 * overwrite the result of a newer one.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import { adaptList } from "@/services/apiAdapter";
import { invoiceService } from "@/services/invoiceService";
import { getApiErrorMessage } from "@/lib/core/utils";
import i18n from "@/i18n";
import {
  formatDate,
  invoiceBarber,
  invoiceCustomer,
  invoiceId,
  invoiceNo,
  invoicePaymentLabel,
  invoiceStatusLabel,
  invoiceTotal,
  isInvoiceEditable,
  invoiceSubtotal,
  invoiceDiscount,
  invoiceTaxAmount,
  invoiceIsClosed,
  moneyToCents,
  formatCurrency,
  type InvoiceRecord,
} from "@/features/invoices/utils/invoice";
import {
  returnQuantitiesToLines,
  validatePartialReturn,
  type InvoiceReturnSummary,
} from "@/features/invoices/utils/partialReturn";
import { printSelectedInvoicesA4 } from "@/features/invoices/printSelected";
import type { AdjustmentDialogState } from "@/features/invoices/components/InvoicesDialogs";

export type TimePreset = "today" | "week" | "last30" | "month" | "last_month" | "custom";

export interface DateRange {
  from: string;
  to: string;
}

function fmtLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function presetRange(preset: Exclude<TimePreset, "custom">): DateRange {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (preset) {
    case "today":
      return { from: fmtLocal(today), to: fmtLocal(today) };
    case "last30": {
      const start = new Date(today);
      start.setDate(start.getDate() - 29);
      return { from: fmtLocal(start), to: fmtLocal(today) };
    }
    case "week": {
      const start = new Date(today);
      // Egyptian weeks start on Saturday.
      start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
      return { from: fmtLocal(start), to: fmtLocal(today) };
    }
    case "last_month": {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      return { from: fmtLocal(start), to: fmtLocal(end) };
    }
    case "month":
    default:
      return {
        from: fmtLocal(new Date(now.getFullYear(), now.getMonth(), 1)),
        to: fmtLocal(today),
      };
  }
}

export function detectPreset(range: DateRange): TimePreset {
  const presets: Exclude<TimePreset, "custom">[] = [
    "today",
    "week",
    "last30",
    "month",
    "last_month",
  ];
  for (const preset of presets) {
    const candidate = presetRange(preset);
    if (candidate.from === range.from && candidate.to === range.to) {
      return preset;
    }
  }
  return "custom";
}

export function monthRange(yearMonth: string): DateRange | null {
  const [y, m] = yearMonth.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return null;
  return {
    from: fmtLocal(new Date(y, m - 1, 1)),
    to: fmtLocal(new Date(y, m, 0)),
  };
}

const SORT_PARAM: Record<string, string> = {
  invoiceNo: "invoice_no",
  date: "created_at",
  amount: "total_amount",
};

const ALLOWED_ADJUSTMENT_PAYMENTS = ["cash", "card", "bank_transfer", "wallet"];

const DEFAULT_SUMMARY = { count: 0, total: "0.00", average: "0.00", closed: 0 };

const COLUMNS_STORAGE_KEY = "salonpro.invoices.columns";

export const DEFAULT_VISIBLE_COLUMNS: Record<string, boolean> = {
  invoiceNo: true,
  customer: true,
  date: true,
  payment: true,
  status: true,
  amount: true,
  actions: true,
};

function browserStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null; // Storage can throw in privacy mode / sandboxed frames.
  }
}

/** Column layout survives reloads; only known boolean keys are accepted. */
export function loadVisibleColumns(
  storage: Pick<Storage, "getItem"> | null = browserStorage(),
): Record<string, boolean> {
  const fallback = { ...DEFAULT_VISIBLE_COLUMNS };
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(COLUMNS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const key of Object.keys(fallback)) {
      if (typeof parsed?.[key] === "boolean") fallback[key] = parsed[key] as boolean;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveVisibleColumns(
  columns: Record<string, boolean>,
  storage: Pick<Storage, "setItem"> | null = browserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(columns));
  } catch {
    // Quota/private mode: losing the preference is harmless.
  }
}

function escapeCsv(value: unknown): string {
  const s = String(value ?? "");
  const safe = typeof value === "string" && /^[\s\uFEFF]*[=+\-@|]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * One CSV builder for both exports (current filter and selected rows).
 * They were near-identical copies, so a column added to one silently
 * diverged from the other.
 */
export function buildInvoicesCsv(records: InvoiceRecord[]): string {
  const headers = [
    i18n.t("invoices:csv.invoiceNo"),
    i18n.t("invoices:csv.customer"),
    i18n.t("invoices:csv.barber"),
    i18n.t("invoices:csv.date"),
    i18n.t("invoices:csv.payment"),
    i18n.t("invoices:csv.status"),
    i18n.t("invoices:csv.total"),
    i18n.t("invoices:csv.discount"),
    i18n.t("invoices:csv.tax"),
  ];
  const rows = records.map((invoice) => [
    invoiceNo(invoice),
    invoiceCustomer(invoice),
    invoiceBarber(invoice),
    formatDate(invoice.created_at || invoice.createdAt),
    invoicePaymentLabel(invoice),
    invoiceStatusLabel(invoice),
    invoiceTotal(invoice),
    invoiceDiscount(invoice),
    invoiceTaxAmount(invoice),
  ]);
  return (
    "\uFEFF" +
    [headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n")
  );
}

export function useInvoicesData() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [initial] = useState<DateRange>(() => {
    const dayRe = /^\d{4}-\d{2}-\d{2}$/;
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if (from && to && dayRe.test(from) && dayRe.test(to)) {
      return { from, to };
    }
    const month = searchParams.get("month");
    const range = month ? monthRange(month) : null;
    // Default landing period: the last 30 days (rolling), not the current
    // calendar month — a fresh month otherwise opens on an empty ledger
    // while the real activity sits in the previous weeks.
    return range && range.from !== range.to ? range : presetRange("last30");
  });
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(true);
  const [adjustmentsError, setAdjustmentsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [debouncedQuery, setDebouncedQuery] = useState(
    () => searchParams.get("q") ?? "",
  );
  const [paymentFilter, setPaymentFilter] = useState(
    () => searchParams.get("payment") ?? "all",
  );
  const [statusFilter, setStatusFilter] = useState(
    () => searchParams.get("status") ?? "all",
  );
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [currentPage, setCurrentPage] = useState(() => {
    const page = Number(searchParams.get("page"));
    return Number.isInteger(page) && page > 0 ? page : 1;
  });
  const [sortConfig, setSortConfig] = useState(() => {
    const keyByParam: Record<string, string> = {
      invoice_no: "invoiceNo",
      created_at: "date",
      total_amount: "amount",
    };
    return {
      key: keyByParam[searchParams.get("sort") ?? ""] ?? "date",
      direction: searchParams.get("order") === "asc" ? "asc" : "desc",
    };
  });
  const [showColumnPicker, setShowColumnPicker] = useState(false);
  const pageSize = 20;
  const [totalCount, setTotalCount] = useState(0);
  const [summary, setSummary] = useState(DEFAULT_SUMMARY);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>(
    () => loadVisibleColumns(),
  );
  useEffect(() => {
    saveVisibleColumns(visibleColumns);
  }, [visibleColumns]);

  const [adjustmentDialog, setAdjustmentDialog] = useState<AdjustmentDialogState>({
    open: false,
    invoice: null,
    type: "discount",
    reason: "",
    new_value: "",
    notes: "",
    return_quantities: {},
  });
  const [adjustmentSubmitting, setAdjustmentSubmitting] = useState(false);
  const [returnSummary, setReturnSummary] = useState<InvoiceReturnSummary | null>(
    null,
  );
  const [returnSummaryLoading, setReturnSummaryLoading] = useState(false);
  const [returnSummaryError, setReturnSummaryError] = useState<string | null>(
    null,
  );
  const returnSummarySeq = useRef(0);
  const [pendingAdjustments, setPendingAdjustments] = useState(0);
  const [busyPdfId, setBusyPdfId] = useState<number | string | null>(null);
  const [busyWhatsappId, setBusyWhatsappId] = useState<number | string | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRecord | null>(null);
  // Bulk selection (records kept so print/export work across pages).
  const [selectedRecords, setSelectedRecords] = useState<
    Map<number | string, InvoiceRecord>
  >(new Map());
  const selectedIds = useMemo(
    () => new Set(selectedRecords.keys()),
    [selectedRecords],
  );
  const clearSelection = useCallback(() => setSelectedRecords(new Map()), []);
  const toggleInvoiceSelected = useCallback(
    (invoice: InvoiceRecord, checked: boolean) => {
      const id = invoiceId(invoice);
      if (id == null) return;
      setSelectedRecords((prev) => {
        const next = new Map(prev);
        if (checked) next.set(id, invoice);
        else next.delete(id);
        return next;
      });
    },
    [],
  );
  const toggleSelectPage = useCallback(
    (pageInvoices: InvoiceRecord[], checked: boolean) => {
      setSelectedRecords((prev) => {
        const next = new Map(prev);
        for (const invoice of pageInvoices) {
          const id = invoiceId(invoice);
          if (id == null) continue;
          if (checked) next.set(id, invoice);
          else next.delete(id);
        }
        return next;
      });
    },
    [],
  );
  // A new filter/sort context makes the old selection meaningless.
  useEffect(() => {
    setSelectedRecords(new Map());
  }, [debouncedQuery, paymentFilter, statusFilter, fromDate, toDate, sortConfig]);

  const printSelectedInvoices = useCallback(() => {
    const records = [...selectedRecords.values()];
    if (!records.length) return;
    printSelectedInvoicesA4(
      records,
      {
        title: i18n.t("invoices:bulkPrint.title", { count: records.length }),
        customer: i18n.t("invoices:csv.customer"),
        barber: i18n.t("invoices:csv.barber"),
        date: i18n.t("invoices:csv.date"),
        payment: i18n.t("invoices:csv.payment"),
        item: i18n.t("invoices:bulkPrint.item"),
        qty: i18n.t("invoices:bulkPrint.qty"),
        unitPrice: i18n.t("invoices:bulkPrint.unitPrice"),
        amount: i18n.t("invoices:bulkPrint.amount"),
        subtotal: i18n.t("invoices:bulkPrint.subtotal"),
        discount: i18n.t("invoices:csv.discount"),
        tax: i18n.t("invoices:csv.tax"),
        total: i18n.t("invoices:csv.total"),
        grandTotal: i18n.t("invoices:bulkPrint.grandTotal"),
      },
      {
        locale: i18n.language,
        direction: i18n.dir() === "rtl" ? "rtl" : "ltr",
      },
    );
  }, [selectedRecords]);

  const exportSelectedCSV = useCallback(() => {
    const records = [...selectedRecords.values()];
    if (!records.length) return;
    const csv = buildInvoicesCsv(records);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `invoices_selected_${fmtLocal(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(i18n.t("invoices:csv.exported", { count: records.length }));
  }, [selectedRecords]);
  const [exporting, setExporting] = useState(false);

  const requestSeq = useRef(0);

  const timePreset = useMemo(
    () => detectPreset({ from: fromDate, to: toDate }),
    [fromDate, toDate],
  );

  const clearMonthParam = useCallback(() => {
    if (!searchParams.has("month")) return;
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("month");
        return next;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);

  const applyPreset = useCallback(
    (preset: Exclude<TimePreset, "custom">) => {
      const range = presetRange(preset);
      setFromDate(range.from);
      setToDate(range.to);
      setCurrentPage(1);
      clearMonthParam();
    },
    [clearMonthParam],
  );

  const applyRange = useCallback(
    (range: DateRange) => {
      setFromDate(range.from);
      setToDate(range.to);
      setCurrentPage(1);
      clearMonthParam();
    },
    [clearMonthParam],
  );

  const shiftMonth = useCallback(
    (delta: number) => {
      const anchor = fromDate ? new Date(`${fromDate}T00:00:00`) : new Date();
      if (Number.isNaN(anchor.getTime())) return;
      const start = new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1);
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
      applyRange({ from: fmtLocal(start), to: fmtLocal(end) });
    },
    [fromDate, applyRange],
  );

  // Debounce the search box, but only reset to page 1 when the term actually
  // changed. The old effect ran on mount too, so a deep link like
  // `?page=3&q=…` was thrown back to page 1 after 350ms.
  const appliedQuery = useRef(debouncedQuery);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = query.trim();
      if (trimmed === appliedQuery.current) return;
      appliedQuery.current = trimmed;
      setDebouncedQuery(trimmed);
      setCurrentPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Persist the whole list view in the URL so a refresh or a shared link
  // restores the exact period/filters/sort/page instead of resetting.
  useEffect(() => {
    const next = new URLSearchParams();
    if (fromDate) next.set("from", fromDate);
    if (toDate) next.set("to", toDate);
    if (debouncedQuery) next.set("q", debouncedQuery);
    if (paymentFilter !== "all") next.set("payment", paymentFilter);
    if (statusFilter !== "all") next.set("status", statusFilter);
    const sortParam = SORT_PARAM[sortConfig.key];
    if (sortParam) next.set("sort", sortParam);
    if (sortConfig.direction === "asc") next.set("order", "asc");
    if (currentPage > 1) next.set("page", String(currentPage));
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [
    fromDate,
    toDate,
    debouncedQuery,
    paymentFilter,
    statusFilter,
    sortConfig,
    currentPage,
    searchParams,
    setSearchParams,
  ]);

  const toggleColumn = useCallback((key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleSort = useCallback((key: string) => {
    if (!SORT_PARAM[key]) return;
    setSortConfig((prev) => ({
      key,
      direction:
        prev.key === key && prev.direction === "asc" ? "desc" : "asc",
    }));
    setCurrentPage(1);
  }, []);

  const buildParams = useCallback(
    (overrides: Record<string, unknown> = {}) => {
      const params: Record<string, unknown> = {
        skip: (currentPage - 1) * pageSize,
        limit: pageSize,
      };
      if (fromDate) params.from_date = fromDate;
      if (toDate) params.to_date = toDate;
      if (paymentFilter !== "all") params.payment_method = paymentFilter;
      if (statusFilter !== "all") params.status = statusFilter;
      if (debouncedQuery) params.q = debouncedQuery;
      params.sort = SORT_PARAM[sortConfig.key] || "created_at";
      params.order = sortConfig.direction;
      return { ...params, ...overrides };
    },
    [
      currentPage,
      fromDate,
      toDate,
      paymentFilter,
      statusFilter,
      debouncedQuery,
      sortConfig,
      pageSize,
    ],
  );

  const fetchInvoices = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      setInvoicesLoading(true);
      const res = await invoiceService.list(buildParams());
      if (seq !== requestSeq.current) return;
      const raw = res.data || {};
      const items = Array.isArray(raw) ? raw : raw.items || adaptList(res);
      setInvoices(items);
      setTotalCount(
        typeof raw.total === "number" ? raw.total : items.length,
      );
      setSummary(raw.summary || { ...DEFAULT_SUMMARY, count: items.length });
      setLastUpdated(new Date());
      setError(null);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      const apiErr = err as { response?: { data?: unknown } };
      console.error("Invoices load error:", apiErr?.response?.data || err);
      const message = getApiErrorMessage(
        apiErr,
        i18n.t("invoices:toasts.loadFailed"),
      );
      setError(message);
      toast.error(message);
    } finally {
      if (seq === requestSeq.current) setInvoicesLoading(false);
    }
  }, [buildParams]);

  const adjustmentsSeq = useRef(0);

  const fetchAdjustments = useCallback(async () => {
    const seq = ++adjustmentsSeq.current;
    try {
      setAdjustmentsError(null);
      // The list endpoint already filters by role (cashiers get their own
      // only), so ask for exactly one row and read the total from the header
      // instead of downloading rows just to count them.
      const res = await invoiceService.listAdjustments({
        status: "pending",
        limit: 1,
      });
      if (seq !== adjustmentsSeq.current) return;
      const fromHeader = Number(res?.headers?.["x-total-count"]);
      setPendingAdjustments(
        Number.isFinite(fromHeader)
          ? fromHeader
          : Array.isArray(res.data)
            ? res.data.length
            : 0,
      );
    } catch (err) {
      // A slow request for an old filter must not overwrite a newer result.
      if (seq !== adjustmentsSeq.current) return;
      console.error("Adjustments load error:", err);
      setPendingAdjustments(0);
      setAdjustmentsError(
        getApiErrorMessage(
          err,
          i18n.t("invoices:toasts.loadAdjustmentsFailed"),
        ),
      );
    }
  }, []);

  useEffect(() => {
    void fetchInvoices();
  }, [fetchInvoices]);

  useEffect(() => {
    void fetchAdjustments();
  }, [fetchAdjustments]);

  const refreshAll = useCallback(() => {
    void fetchInvoices();
    void fetchAdjustments();
  }, [fetchInvoices, fetchAdjustments]);

  // Load the server's return eligibility when the partial-return tab opens.
  // Invoice item rows keep their original quantities after a return (only the
  // money fields shrink), so the remaining quantity per line can only come
  // from the approved adjustment history.
  useEffect(() => {
    const invoice = adjustmentDialog.invoice;
    if (
      !adjustmentDialog.open ||
      adjustmentDialog.type !== "partial_return" ||
      !invoice
    ) {
      returnSummarySeq.current += 1;
      setReturnSummary(null);
      setReturnSummaryError(null);
      setReturnSummaryLoading(false);
      return;
    }
    const id = invoiceId(invoice);
    if (id == null) return;
    const seq = ++returnSummarySeq.current;
    setReturnSummaryLoading(true);
    setReturnSummaryError(null);
    invoiceService
      .getReturnSummary(id)
      .then((res) => {
        if (seq !== returnSummarySeq.current) return;
        setReturnSummary((res?.data ?? null) as InvoiceReturnSummary | null);
      })
      .catch((err) => {
        if (seq !== returnSummarySeq.current) return;
        setReturnSummary(null);
        setReturnSummaryError(
          getApiErrorMessage(
            err,
            i18n.t("invoices:adjustment.returnSummaryError"),
          ),
        );
      })
      .finally(() => {
        if (seq === returnSummarySeq.current) setReturnSummaryLoading(false);
      });
  }, [adjustmentDialog.open, adjustmentDialog.type, adjustmentDialog.invoice]);

  const filteredInvoices = invoices;
  const searchPending = query.trim() !== debouncedQuery;

  const totalPages = Math.max(1, Math.ceil((totalCount || 0) / pageSize));

  const exportToCSV = useCallback(async () => {
    try {
      setExporting(true);
      // The server caps a page at 1000 rows, so a period with more invoices
      // than that used to export only the first thousand — silently, with a
      // toast that said "exported N invoices". The export now walks the
      // whole result set page by page and reports what it really wrote.
      const PAGE_SIZE = 500;
      const collected: InvoiceRecord[] = [];
      let skip = 0;
      let total = Number.POSITIVE_INFINITY;

      while (collected.length < total) {
        const res = await invoiceService.list(
          buildParams({ skip, limit: PAGE_SIZE }),
        );
        const raw = res.data || {};
        const page = Array.isArray(raw) ? raw : raw.items || [];
        if (!page.length) break;
        collected.push(...page);
        total = typeof raw.total === "number" ? raw.total : collected.length;
        skip += page.length;
        if (page.length < PAGE_SIZE) break;
      }

      const items = collected;
      if (!items.length) {
        toast.error(i18n.t("invoices:csv.noMatching"));
        return;
      }
      const csv = buildInvoicesCsv(items);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `invoices_${fromDate}_${toDate}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(i18n.t("invoices:csv.exported", { count: items.length }));
    } catch (err) {
      toast.error(
        getApiErrorMessage(err, i18n.t("invoices:csv.exportFailed")),
      );
    } finally {
      setExporting(false);
    }
  }, [buildParams, fromDate, toDate]);

  const openInvoicePdf = useCallback(async (invoice: InvoiceRecord) => {
    const id = invoiceId(invoice);
    if (!id) return toast.error(i18n.t("invoices:toasts.notDetermined"));
    // Popup blockers only allow window.open during the click itself, so the
    // tab is opened before the awaited request and pointed at the PDF after.
    // Opening it after the await is the common case browsers silently block.
    const viewer = window.open("about:blank", "_blank");
    if (viewer) viewer.opener = null;
    try {
      setBusyPdfId(id);
      const response = await invoiceService.downloadPdf(id, true);
      const file = new Blob([response.data], {
        type:
          (response?.headers?.["content-type"] as string | undefined) ||
          "application/pdf",
      });
      const fileUrl = URL.createObjectURL(file);
      if (viewer && !viewer.closed) {
        // `window.open(blob, …, "noopener")` opens a blank tab: the blob
        // belongs to the opener's registry. Navigating the pre-opened tab
        // keeps the tabnabbing protection and shows the PDF.
        viewer.location.href = fileUrl;
      } else {
        // Popup blocked anyway: fall back to a download so the action still
        // delivers the document instead of failing.
        const link = document.createElement("a");
        link.href = fileUrl;
        link.download = `${invoiceNo(invoice)}.pdf`;
        link.click();
        toast.success(i18n.t("invoices:toasts.pdfFallbackDownload"));
      }
      setTimeout(() => URL.revokeObjectURL(fileUrl), 60000);
    } catch {
      if (viewer && !viewer.closed) viewer.close();
      toast.error(i18n.t("invoices:toasts.pdfFailed"));
    } finally {
      setBusyPdfId(null);
    }
  }, []);

  const sendInvoicePdfWhatsapp = useCallback(async (invoice: InvoiceRecord) => {
    const id = invoiceId(invoice);
    if (!id) return toast.error(i18n.t("invoices:toasts.notDetermined"));
    try {
      setBusyWhatsappId(id);
      await invoiceService.sendWhatsappPdf(id);
      toast.success(i18n.t("invoices:toasts.whatsappSent"));
    } catch (err) {
      toast.error(
        getApiErrorMessage(err, i18n.t("invoices:toasts.whatsappFailed")),
      );
    } finally {
      setBusyWhatsappId(null);
    }
  }, []);

  const openAdjustmentDialog = useCallback((invoice: InvoiceRecord) => {
    setAdjustmentDialog({
      open: true,
      invoice,
      type: "discount",
      reason: "",
      new_value: "",
      notes: "",
      return_quantities: {},
    });
  }, []);

  const submitAdjustmentRequest = useCallback(async () => {
    const reason = String(adjustmentDialog.reason || "").trim();
    if (!reason) return toast.error(i18n.t("invoices:toasts.reasonRequired"));

    const type = adjustmentDialog.type;
    const newValue = String(adjustmentDialog.new_value || "").trim();

    if (type === "discount") {
      const parsedCents = moneyToCents(newValue);
      if (!newValue || parsedCents === null || parsedCents < 0) {
        return toast.error(i18n.t("invoices:toasts.invalidDiscount"));
      }
      if (parsedCents > (moneyToCents(invoiceSubtotal(adjustmentDialog.invoice)) ?? 0)) {
        return toast.error(i18n.t("invoices:toasts.discountTooLarge"));
      }
    }

    if (type === "payment_method" && !ALLOWED_ADJUSTMENT_PAYMENTS.includes(newValue)) {
      return toast.error(i18n.t("invoices:toasts.invalidPaymentMethod"));
    }

    const returnLines = returnQuantitiesToLines(adjustmentDialog.return_quantities);
    if (type === "partial_return" && adjustmentDialog.invoice) {
      const check = validatePartialReturn(
        adjustmentDialog.invoice,
        returnLines,
        returnSummary,
      );
      if (check.issue === "noLines" || check.issue === "lineQuantity" || check.issue === "nothingToReturn") {
        return toast.error(i18n.t("invoices:toasts.partialReturnInvalid"));
      }
      if (check.issue === "exceedsReturnable") {
        return toast.error(
          i18n.t("invoices:toasts.partialReturnExceeds", {
            refund: formatCurrency(check.refundTotal),
            max: formatCurrency(check.returnable),
          }),
        );
      }
    }

    if (
      !adjustmentDialog.invoice ||
      invoiceIsClosed(adjustmentDialog.invoice) ||
      !isInvoiceEditable(adjustmentDialog.invoice)
    ) {
      toast.error(i18n.t("invoices:toasts.expiredEditSave"));
      setAdjustmentDialog((prev) => ({ ...prev, open: false }));
      return;
    }

    try {
      setAdjustmentSubmitting(true);
      const id = invoiceId(adjustmentDialog.invoice);
      // `old_values` used to be sent here, but the server schema never
      // accepted it (it derives the old values itself), so it was dead
      // payload that suggested an effect it did not have.
      const payload = {
        request_type: type,
        reason,
        notes: String(adjustmentDialog.notes || "").trim(),
        requested_values:
          type === "void"
            ? { status: "cancelled" }
            : type === "partial_return"
              ? { lines: returnLines }
              : { new_value: newValue },
      };
      await invoiceService.createAdjustmentRequest(id as number | string, payload);
      toast.success(i18n.t("invoices:toasts.sentSuccess"));
      setAdjustmentDialog({
        open: false,
        invoice: null,
        type: "discount",
        reason: "",
        new_value: "",
        notes: "",
        return_quantities: {},
      });
      // No query cache on this page: refetching the ledger, its summary and
      // the pending-adjustments badge is the invalidation step.
      refreshAll();
    } catch (err) {
      toast.error(
        getApiErrorMessage(err, i18n.t("invoices:toasts.submitFailed")),
      );
    } finally {
      setAdjustmentSubmitting(false);
    }
  }, [adjustmentDialog, refreshAll, returnSummary]);

  return {
    invoices,
    invoicesLoading,
    adjustmentsError,
    error,
    loading: invoicesLoading,
    query,
    setQuery,
    searchPending,
    paymentFilter,
    setPaymentFilter,
    statusFilter,
    setStatusFilter,
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    currentPage,
    setCurrentPage,
    timePreset,
    applyPreset,
    applyRange,
    shiftMonth,
    sortConfig,
    setSortConfig,
    showColumnPicker,
    setShowColumnPicker,
    pageSize,
    totalCount,
    visibleColumns,
    toggleColumn,
    handleSort,
    fetchInvoices,
    refreshAll,
    filteredInvoices,
    summary,
    exportToCSV,
    exporting,
    adjustmentDialog,
    setAdjustmentDialog,
    adjustmentSubmitting,
    returnSummary,
    returnSummaryLoading,
    returnSummaryError,
    busyPdfId,
    busyWhatsappId,
    selectedInvoice,
    setSelectedInvoice,
    totalPages,
    pendingAdjustments,
    lastUpdated,
    openInvoicePdf,
    sendInvoicePdfWhatsapp,
    openAdjustmentDialog,
    submitAdjustmentRequest,
    selectedIds,
    selectedCount: selectedRecords.size,
    toggleInvoiceSelected,
    toggleSelectPage,
    clearSelection,
    printSelectedInvoices,
    exportSelectedCSV,
  };
}
