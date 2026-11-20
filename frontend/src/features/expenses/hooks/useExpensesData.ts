import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import type { ExpenseFormData, ExpenseRecord, ExpenseSummary, ExpenseTrendPoint } from "@/types/expenses";
import {
  categoryColor,
  categoryLabel,
  paymentMethodLabel,
  type ExpenseQuickRange,
  type ExpenseSort,
} from "@/features/expenses";
import { formatCurrency } from "@/lib/core/utils";
import { getIntlLocale, isRTL } from "@/lib/format/locale";
import {
  parseDayKey,
  salonDayKey,
  shiftDayKey,
  toDayKey,
} from "@/lib/format/salonTime";

const PAGE_SIZE = 20;
const EXPORT_PAGE_SIZE = 200;
const EXPORT_MAX_ROWS = 5000;

/** An approval-gated expense edit, as returned by /expense-edit-requests. */
export interface ExpenseEditRequest {
  id: number;
  expense_id: number;
  expense_title: string | null;
  reason: string;
  notes: string | null;
  old_values: Record<string, unknown>;
  requested_values: Record<string, unknown>;
  status: "pending" | "approved" | "rejected" | "processing";
  requested_by_user_id: number;
  requested_by_name: string | null;
  approved_by_name: string | null;
  decision_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface LockedExpenseMonth {
  year: number;
  month: number;
  key: string;
}

/** The salon calendar day the browser is looking at (Africa/Cairo). */
function salonToday(): string {
  return salonDayKey(new Date());
}

/** The first day of the salon month the given day belongs to. */
function monthStartOf(dayKey: string): string {
  return `${dayKey.slice(0, 7)}-01`;
}

/** A `YYYY-MM-DD` key rendered in the active locale, without a timezone shift. */
function formatDayKey(locale: string, dayKey: string): string {
  if (!dayKey) return "—";
  const date = parseDayKey(dayKey);
  if (Number.isNaN(date.getTime())) return dayKey;
  return date.toLocaleDateString(locale, { year: "numeric", month: "2-digit", day: "2-digit" });
}

export function useExpensesData(isOwner: boolean) {
  const { t, i18n } = useTranslation("owner");
  // The base language tag — the app ships "ar" and "en", but the detector may
  // hand over a regional tag ("ar-EG"), which the locale table does not know.
  const docLang = (i18n.resolvedLanguage || i18n.language || "ar").split("-")[0].toLowerCase();
  const locale = getIntlLocale(docLang);
  const docDir = isRTL(docLang) ? "rtl" : "ltr";
  const invoiceInputRef = useRef<HTMLInputElement | null>(null);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const [trend, setTrend] = useState<ExpenseTrendPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [currentId, setCurrentId] = useState<number | string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [viewItem, setViewItem] = useState<ExpenseRecord | null>(null);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  // Every category the database holds, learned from the summary slices.
  // The summary is filtered, so it only reports the categories of the rows it
  // matched — the catalog accumulates them across requests instead of
  // collapsing to the one category that is currently selected.
  const [categoryCatalog, setCategoryCatalog] = useState<Record<string, string>>({});
  // The page opens on the CURRENT SALON MONTH — everything older lives in
  // /expenses/archive (the ledger tab stays focused on the live month).
  const [dateFrom, setDateFrom] = useState(() => monthStartOf(salonToday()));
  const [dateTo, setDateTo] = useState(() => salonToday());
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sort, setSort] = useState<ExpenseSort>("-expense_date");
  const [quickRange, setQuickRange] = useState<ExpenseQuickRange>("thisMonth");
  const [formData, setFormData] = useState<ExpenseFormData>({
    title: "", description: "", amount: "", category: "أخرى",
    payment_method: "cash", expense_date: salonToday(),
    status: "recorded", invoice_image_url: "",
    recipient_name: "", reference_type: "", reference_id: "", internal_notes: "",
  });
  // Reason recorded on an edit request — mandatory before an edit is submitted.
  const [editReason, setEditReason] = useState("");
  // Approval-gated edit requests + months whose expenses are immutable.
  const [editRequests, setEditRequests] = useState<ExpenseEditRequest[]>([]);
  const [lockedMonths, setLockedMonths] = useState<LockedExpenseMonth[]>([]);
  const [reviewBusy, setReviewBusy] = useState<number | string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => { setDebouncedSearch(searchTerm); setCurrentPage(1); }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const buildFilterParams = useCallback((base: Record<string, unknown> = {}) => {
    const params: Record<string, unknown> = { ...base };
    if (categoryFilter !== "all") params.category = categoryFilter;
    if (paymentFilter !== "all") params.payment_method = paymentFilter;
    if (statusFilter !== "all") params.status = statusFilter;
    if (dateFrom) params.date_from = dateFrom;
    if (dateTo) params.date_to = dateTo;
    if (debouncedSearch) params.q = debouncedSearch;
    if (sort) params.sort = sort;
    return params;
  }, [categoryFilter, paymentFilter, statusFilter, dateFrom, dateTo, debouncedSearch, sort]);

  const onQuickRange = useCallback((range: ExpenseQuickRange) => {
    setQuickRange(range);
    setCurrentPage(1);
    // "custom" is the state a hand-typed range puts the chips in: the dates
    // stay exactly as typed, no chip stays lit.
    if (range === "custom") return;
    const today = salonToday();
    if (range === "all") { setDateFrom(""); setDateTo(""); return; }
    const thisMonthStart = monthStartOf(today);
    if (range === "thisMonth") { setDateFrom(thisMonthStart); setDateTo(today); return; }
    if (range === "lastMonth") {
      const previous = parseDayKey(thisMonthStart);
      previous.setMonth(previous.getMonth() - 1);
      setDateFrom(toDayKey(previous));
      setDateTo(shiftDayKey(thisMonthStart, -1));
      return;
    }
    // thisYear
    setDateFrom(`${today.slice(0, 4)}-01-01`);
    setDateTo(today);
  }, []);

  /** Learns the categories the API knows about (raw value -> canonical label). */
  const mergeCategories = useCallback((slices: unknown) => {
    if (!Array.isArray(slices) || !slices.length) return;
    setCategoryCatalog((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const slice of slices as Array<{ name?: string; label_ar?: string | null }>) {
        const name = String(slice?.name ?? "").trim();
        if (!name) continue;
        const labelAr = String(slice?.label_ar ?? "").trim();
        if (next[name] !== labelAr) { next[name] = labelAr; changed = true; }
      }
      return changed ? next : prev;
    });
  }, []);

  // One unfiltered read so the category filter can offer every category the
  // database actually holds — the filtered summary only reports the
  // categories of the rows it matched.
  useEffect(() => {
    let cancelled = false;
    api.get("/expenses/summary")
      .then((res) => { if (!cancelled) mergeCategories(res.data?.categories); })
      .catch(() => { /* the filter still offers the built-in categories */ });
    return () => { cancelled = true; };
  }, [mergeCategories]);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(false);
      const skip = (currentPage - 1) * PAGE_SIZE;
      const params = buildFilterParams({ limit: PAGE_SIZE, skip });
      // Charts must aggregate the same rows the table shows, not the current
      // page — otherwise every page flip redraws them differently. The summary
      // endpoint takes the same vocabulary as the list endpoint (q, category,
      // payment_method, status) plus its own window bounds (from_date /
      // to_date), so the KPI cards can never contradict the ledger beside
      // them.
      const summaryParams: Record<string, unknown> = {};
      if (dateFrom) summaryParams.from_date = dateFrom;
      if (dateTo) summaryParams.to_date = dateTo;
      if (categoryFilter !== "all") summaryParams.category = categoryFilter;
      if (paymentFilter !== "all") summaryParams.payment_method = paymentFilter;
      if (statusFilter !== "all") summaryParams.status = statusFilter;
      if (debouncedSearch) summaryParams.q = debouncedSearch;
      // The trend series is independent (last 12 months) and may not exist on
      // older backends — a missing endpoint must not break the page.
      const [listRes, summaryRes] = await Promise.all([
        api.get("/expenses", { params }),
        api.get("/expenses/summary", { params: summaryParams }),
      ]);
      api.get("/expenses/trend", { params: { months: 12 } })
        .then((res) => { if (Array.isArray(res.data?.months)) setTrend(res.data.months); })
        .catch(() => { /* trend unavailable — chart hides itself */ });
      const data = listRes.data;
      const items: ExpenseRecord[] = Array.isArray(data) ? data : data.items || data.data || [];
      setExpenses(items);

      // Phase 2: prefer X-Total-Count header (set by /expenses endpoint)
      const headers = (listRes as { headers?: Record<string, unknown> }).headers ?? {};
      const headerTotal = headers["x-total-count"] ?? headers["X-Total-Count"];
      const headerNum = Number(headerTotal);
      if (Number.isFinite(headerNum) && headerNum >= 0) {
        setTotalCount(headerNum);
      } else {
        // Fallback for old responses: best-effort estimate
        setTotalCount(Array.isArray(data)
          ? (items.length < PAGE_SIZE && currentPage === 1 ? items.length : items.length + (currentPage - 1) * PAGE_SIZE)
          : (data as { total?: number })?.total ?? items.length);
      }
      setSummary(summaryRes.data || null);
      mergeCategories(summaryRes.data?.categories);
    } catch (_err) {
      toast.error(t("expenses.loadFailed"));
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [currentPage, buildFilterParams, dateFrom, dateTo, categoryFilter, paymentFilter, statusFilter, debouncedSearch, mergeCategories, t]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const resetForm = useCallback(() => {
    setFormData({ title: "", description: "", amount: "", category: "أخرى", payment_method: "cash", expense_date: salonToday(), status: "recorded", invoice_image_url: "", recipient_name: "", reference_type: "", reference_id: "", internal_notes: "" });
    setIsEditing(false);
    setCurrentId(null);
    setEditReason("");
  }, []);

  const fetchEditRequests = useCallback(async () => {
    try {
      const res = await api.get("/expense-edit-requests", { params: { status: "pending", limit: 100 } });
      setEditRequests(Array.isArray(res.data) ? res.data : []);
    } catch { setEditRequests([]); }
  }, []);

  const fetchLockedMonths = useCallback(async () => {
    try {
      const res = await api.get("/expenses/months/locked");
      setLockedMonths(Array.isArray(res.data) ? res.data : []);
    } catch { setLockedMonths([]); }
  }, []);

  const decideEditRequest = useCallback(async (id: number | string, approve: boolean, note?: string) => {
    setReviewBusy(id);
    try {
      await api.post(`/expense-edit-requests/${id}/${approve ? "approve" : "reject"}`, { manager_note: note || null });
      toast.success(approve ? t("expenses.editApproved") : t("expenses.editRejected"));
      await Promise.all([fetchEditRequests(), fetchData()]);
    } catch (_err) {
      const apiErr = _err as { response?: { data?: { detail?: unknown } } };
      const msg = apiErr?.response?.data?.detail;
      toast.error(typeof msg === "string" ? msg : t("expenses.reviewFailed"));
    } finally { setReviewBusy(null); }
  }, [fetchEditRequests, fetchData, t]);

  const approveMonth = useCallback(async (year: number, month: number) => {
    setReviewBusy(`${year}-${month}`);
    try {
      await api.post(`/expenses/months/${year}/${month}/approve`);
      toast.success(t("expenses.monthApproved"));
      await Promise.all([fetchLockedMonths(), fetchData()]);
    } catch (_err) {
      const apiErr = _err as { response?: { data?: { detail?: unknown } } };
      const msg = apiErr?.response?.data?.detail;
      toast.error(typeof msg === "string" ? msg : t("expenses.monthApproveFailed"));
    } finally { setReviewBusy(null); }
  }, [fetchLockedMonths, fetchData, t]);

  const reopenMonth = useCallback(async (year: number, month: number) => {
    setReviewBusy(`${year}-${month}`);
    try {
      await api.delete(`/expenses/months/${year}/${month}`);
      toast.success(t("expenses.monthReopened"));
      await Promise.all([fetchLockedMonths(), fetchData()]);
    } catch { toast.error(t("expenses.monthReopenFailed")); }
    finally { setReviewBusy(null); }
  }, [fetchLockedMonths, fetchData, t]);

  useEffect(() => { void fetchEditRequests(); void fetchLockedMonths(); }, [fetchEditRequests, fetchLockedMonths]);

  const handleSubmit = useCallback(async () => {
    if (!formData.title?.trim() || !formData.amount || !formData.category) { toast.error(t("expenses.completeBasicData")); return; }
    const parsedAmount = Number(formData.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) { toast.error(t("expenses.invalidAmount")); return; }
    if (["إيجار", "مشتريات"].includes(formData.category) && !formData.recipient_name?.trim()) { toast.error(t("expenses.recipientRequired")); return; }
    if (isEditing && editReason.trim().length < 3) { toast.error(t("expenses.editReasonRequired")); return; }
    try {
      setIsSubmitting(true);
      const payload: Record<string, unknown> = {
        ...formData,
        amount: Number(formData.amount),
        // A naive UTC stamp of the chosen salon day — the same shape the
        // server stores, so a save never moves the record to another day.
        expense_date: `${formData.expense_date || salonToday()}T00:00:00`,
        recipient_name: formData.recipient_name?.trim() || null,
        reference_type: formData.reference_type || null,
        reference_id: formData.reference_id ? Number(formData.reference_id) : null,
        internal_notes: formData.internal_notes?.trim() || null,
      };
      if (isEditing) {
        // Edits are approval-gated: record who requested, the reason, and the
        // proposed values. Nothing changes until a reviewer approves.
        const requested_values = { ...payload };
        delete requested_values.status;
        await api.post(`/expenses/${currentId}/edit-requests`, {
          reason: editReason.trim(),
          requested_values,
        });
        toast.success(t("expenses.editRequestSent"));
      } else {
        await api.post("/expenses", payload);
        toast.success(t("expenses.createSuccess"));
      }
      setIsModalOpen(false); resetForm(); fetchData(); fetchEditRequests();
    } catch (_err) {
      const apiErr = _err as { response?: { data?: { detail?: unknown } } };
      const msg = apiErr?.response?.data?.detail;
      toast.error(typeof msg === "string" ? msg : t("expenses.saveFailed"));
    } finally { setIsSubmitting(false); }
  }, [formData, editReason, currentId, isEditing, fetchData, fetchEditRequests, resetForm, t]);

  const handleEdit = useCallback((exp: ExpenseRecord) => {
    setViewItem(null);
    setFormData({
      title: exp.title || "",
      description: exp.description || "",
      amount: exp.amount?.toString() || "",
      category: exp.category || "أخرى",
      payment_method: exp.payment_method || "cash",
      // The server stores naive UTC stamps — `salonDayKey` reads the salon
      // calendar day out of them instead of letting the browser's own offset
      // slide the record one day back.
      expense_date: exp.expense_date ? salonDayKey(exp.expense_date) : "",
      status: exp.status || "recorded",
      invoice_image_url: (exp.invoice_image_url as string) || "",
      recipient_name: (exp.recipient_name as string) || "",
      reference_type: (exp.reference_type as string) || "",
      reference_id: exp.reference_id != null ? String(exp.reference_id) : "",
      internal_notes: (exp.internal_notes as string) || "",
    });
    setCurrentId(exp.id != null ? exp.id : null);
    setEditReason("");
    setIsEditing(true); setIsModalOpen(true);
  }, []);

  const handleView = useCallback((exp: ExpenseRecord) => { setViewItem(exp); setIsViewOpen(true); }, []);

  const duplicateExpense = useCallback((exp: ExpenseRecord) => {
    // Same title/category/amount/method — fresh date, fresh status flow,
    // invoice kept so the user can clear it with one click if not wanted.
    setFormData({
      title: exp.title || "",
      description: exp.description || "",
      amount: exp.amount != null ? String(exp.amount) : "",
      category: exp.category || "أخرى",
      payment_method: exp.payment_method || "cash",
      expense_date: salonToday(),
      status: "recorded",
      invoice_image_url: (exp.invoice_image_url as string) || "",
      recipient_name: (exp.recipient_name as string) || "",
      reference_type: (exp.reference_type as string) || "",
      reference_id: exp.reference_id != null ? String(exp.reference_id) : "",
      internal_notes: "",
    });
    setIsEditing(false);
    setCurrentId(null);
    setIsModalOpen(true);
  }, []);

  const handleApprove = useCallback(async (id: number | string) => {
    try { await api.post(`/expenses/${id}/approve`); toast.success(t("expenses.approveSuccess")); fetchData(); }
    catch (_err) { toast.error(t("expenses.approveFailed")); }
  }, [fetchData, t]);

  const handleReject = useCallback(async (id: number | string) => {
    try { await api.post(`/expenses/${id}/reject`); toast.success(t("expenses.rejectSuccess")); fetchData(); }
    catch (_err) {
      const apiErr = _err as { response?: { data?: { detail?: unknown } } };
      const msg = apiErr?.response?.data?.detail;
      toast.error(typeof msg === "string" ? msg : t("expenses.rejectFailed"));
    }
  }, [fetchData, t]);

  const handleInvoiceUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    try {
      setUploading(true);
      const fd = new FormData(); fd.append("file", file);
      const res = await api.post("/expenses/upload-invoice", fd, { headers: { "Content-Type": "multipart/form-data" } });
      setFormData((p) => ({ ...p, invoice_image_url: res.data?.url || "" })); toast.success(t("expenses.uploadSuccess"));
    } catch (err) { toast.error(t("expenses.uploadFailed")); }
    finally { setUploading(false); if (invoiceInputRef.current) invoiceInputRef.current.value = ""; }
  }, [t]);

  // Shared full-fetch for exports — the CSV button and the print statement
  // both walk every filtered row, not just the current page.
  const collectAllFiltered = useCallback(async () => {
    const collected: ExpenseRecord[] = [];
    for (let skip = 0; skip < EXPORT_MAX_ROWS; skip += EXPORT_PAGE_SIZE) {
      const res = await api.get("/expenses", {
        params: buildFilterParams({ limit: EXPORT_PAGE_SIZE, skip }),
      });
      const data = res.data;
      const items: ExpenseRecord[] = Array.isArray(data) ? data : data.items || data.data || [];
      collected.push(...items);
      if (items.length < EXPORT_PAGE_SIZE) break;
    }
    return collected;
  }, [buildFilterParams]);

  const exportToCSV = useCallback(async () => {
    // CSV cell: always quoted, and neutralize spreadsheet formula injection
    // for cells that start with = + - @ (Excel/LibreOffice evaluate them).
    const csvCell = (v: unknown) => {
      let s = String(v ?? "");
      if (/^[=+\-@]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const collected = await collectAllFiltered();
    if (!collected.length) return toast.error(t("expenses.noDataExport"));
    const headers = [t("expenses.csvColTitle"), t("expenses.csvColCategory"), t("expenses.csvColAmount"), t("expenses.csvColPaymentMethod"), t("expenses.csvColDate"), t("expenses.csvColStatus"), t("expenses.csvColDescription")];
    const statusLabels: Record<string, string> = {
      approved: t("expenses.statusApproved"),
      pending_audit: t("expenses.statusPending"),
      rejected: t("expenses.statusRejected"),
    };
    const rows = collected.map((exp) => [
      exp.title, categoryLabel(t, exp.category), exp.amount,
      paymentMethodLabel(t, exp.payment_method),
      formatDayKey(locale, salonDayKey(exp.expense_date)),
      statusLabels[String(exp.status)] || exp.status,
      exp.description || "",
    ]);
    const csvContent = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n");
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob);
    link.download = `expenses-${salonToday()}.csv`; link.click(); URL.revokeObjectURL(link.href);
    toast.success(t("expenses.exportSuccess", { count: collected.length }));
  }, [collectAllFiltered, locale, t]);

  // Print the filtered statement as an A4 document — an internal review copy,
  // same iframe print idiom as the attendance exporter (no popups).
  const printStatement = useCallback(async () => {
    const rows = await collectAllFiltered();
    if (!rows.length) return toast.error(t("expenses.noDataExport"));
    const escapeHtml = (v: unknown) =>
      String(v ?? "—").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const statusLabels: Record<string, string> = {
      approved: t("expenses.statusApproved"),
      pending_audit: t("expenses.statusPending"),
      rejected: t("expenses.statusRejected"),
    };
    // Only approved money ever moved. A statement that totals pending and
    // rejected rows as well claims cash the cash-box never received, so the
    // pending and rejected figures are listed on their own lines instead.
    const sumOf = (status: string) =>
      rows.filter((r) => String(r.status) === status).reduce((s, e) => s + Number(e.amount || 0), 0);
    const approvedTotal = sumOf("approved");
    const pendingTotal = sumOf("pending_audit");
    const rejectedTotal = sumOf("rejected") + sumOf("cancelled");
    const pendingCount = rows.filter((r) => String(r.status) === "pending_audit").length;
    const rejectedCount = rows.filter((r) => r.status === "rejected" || r.status === "cancelled").length;
    const approvedCount = rows.filter((r) => r.status === "approved").length;
    const rangeLine = [dateFrom ? `${t("expenses.from")} ${dateFrom}` : null, dateTo ? `${t("expenses.to")} ${dateTo}` : null].filter(Boolean).join(" · ") || t("expenses.chipAllTime");
    const tbody = rows
      .map((exp) => {
        const d = formatDayKey(locale, salonDayKey(exp.expense_date));
        return `<tr><td>${escapeHtml(d)}</td><td>${escapeHtml(exp.title)}</td><td>${escapeHtml(categoryLabel(t, exp.category))}</td><td>${escapeHtml(paymentMethodLabel(t, exp.payment_method))}</td><td>${escapeHtml(statusLabels[String(exp.status)] || exp.status)}</td><td class="num">${escapeHtml(formatCurrency(exp.amount))}</td></tr>`;
      })
      .join("");
    const html = `<!DOCTYPE html><html lang="${escapeHtml(docLang)}" dir="${escapeHtml(docDir)}"><head><meta charset="utf-8"><title>${escapeHtml(t("expenses.statementTitle"))}</title>
<style>
@page{size:A4 portrait;margin:12mm}
body{font-family:"Cairo","Segoe UI",Tahoma,Arial,sans-serif;color:#18181b;font-size:11px}
h1{font-size:19px;margin:0}
.brand{font-size:10px;letter-spacing:.3em;font-weight:900;color:#71717a}
.range{color:#52525b;font-size:11px;margin:6px 0 12px;border-bottom:2px solid #18181b;padding-bottom:8px}
table{width:100%;border-collapse:collapse}
th,td{border-bottom:1px solid #e4e4e7;padding:6px 8px;text-align:start}
th{background:#f4f4f5;font-size:9px;text-transform:uppercase;letter-spacing:.12em;color:#52525b}
tr:nth-child(even){background:#fafafa}
.num{direction:ltr;text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}
tfoot td{border-top:2px solid #18181b;font-weight:900}
tfoot tr.sub td{border-top:1px solid #e4e4e7;font-weight:700;color:#52525b}
.foot{margin-top:14px;font-size:9px;color:#a16207;border-top:1px dashed #d4d4d8;padding-top:8px}
@media print{body{padding:0}}
</style></head><body>
<div class="brand">SALONPRO — EXPENSES</div>
<h1>${escapeHtml(t("expenses.statementTitle"))}</h1>
<div class="range">${escapeHtml(rangeLine)} · ${escapeHtml(t("expenses.statementCount", { count: rows.length }))} · ${escapeHtml(t("expenses.statementApprovedShare", { count: approvedCount }))}</div>
<table><thead><tr><th>${escapeHtml(t("expenses.fieldExpenseDate"))}</th><th>${escapeHtml(t("expenses.csvColTitle"))}</th><th>${escapeHtml(t("expenses.csvColCategory"))}</th><th>${escapeHtml(t("expenses.csvColPaymentMethod"))}</th><th>${escapeHtml(t("expenses.csvColStatus"))}</th><th class="num">${escapeHtml(t("expenses.csvColAmount"))}</th></tr></thead><tbody>${tbody}</tbody>
<tfoot>
<tr><td colspan="5">${escapeHtml(t("expenses.statementTotalApproved"))}</td><td class="num">${escapeHtml(formatCurrency(approvedTotal))}</td></tr>
${pendingCount > 0 ? `<tr class="sub"><td colspan="5">${escapeHtml(t("expenses.statementPendingLine", { count: pendingCount }))}</td><td class="num">${escapeHtml(formatCurrency(pendingTotal))}</td></tr>` : ""}
${rejectedCount > 0 ? `<tr class="sub"><td colspan="5">${escapeHtml(t("expenses.statementRejectedLine", { count: rejectedCount }))}</td><td class="num">${escapeHtml(formatCurrency(rejectedTotal))}</td></tr>` : ""}
</tfoot></table>
<div class="foot">${escapeHtml(t("expenses.statementFooter"))}</div>
</body></html>`;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.left = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "none";
    document.body.appendChild(iframe);
    try {
      const d = iframe.contentWindow?.document;
      if (!d) throw new Error("iframe unavailable");
      d.open();
      d.write(html);
      d.close();
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => iframe.remove(), 2000);
    } catch {
      iframe.remove();
      toast.error(t("expenses.printFailed"));
    }
  }, [collectAllFiltered, dateFrom, dateTo, locale, docLang, docDir, t]);

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const expenseRows = Array.isArray(expenses) ? expenses : [];
  const categoryData = useMemo(() => {
    // Server-side aggregation for the active filter set — the page-derived
    // version changed on every page flip.
    if (!summary?.categories?.length) return [];
    return summary.categories.map((c) => ({
      name: categoryLabel(t, c.name, c.label_ar),
      value: Number(c.value || 0),
      color: categoryColor(c.name, c.label_ar),
    }));
  }, [summary, t]);
  const paymentData = useMemo(() => {
    if (!summary?.payment_breakdown?.length) return [];
    return summary.payment_breakdown.map((p) => ({
      name: paymentMethodLabel(t, p.method),
      value: Number(p.amount || 0),
    }));
  }, [summary, t]);
  /** The sum of the rows on THIS page — it changes with every page turn. */
  const pageTotal = expenseRows.reduce((s, e) => s + Number(e.amount || 0), 0);
  /** The total of the whole filtered set, as the summary endpoint reports it. */
  const filteredTotal = Number(summary?.total_amount ?? 0);
  const pendingTotal = Number(summary?.pending_total ?? 0);
  const pendingCount = Number(summary?.pending_count ?? 0);
  // Default view = current salon month; treat exactly the default window as
  // "no filters set", everything else as an active filter.
  const todayKey = salonToday();
  const datesAreDefault = dateFrom === monthStartOf(todayKey) && dateTo === todayKey;
  const hasActiveFilters = categoryFilter !== "all" || paymentFilter !== "all" || statusFilter !== "all" || !!debouncedSearch || !datesAreDefault;

  return {
    expenses, summary, loading, loadError, currentPage, setCurrentPage, totalCount, totalPages, expenseRows, categoryData, paymentData, pageTotal, filteredTotal, pendingTotal, pendingCount, hasActiveFilters,
    categoryCatalog,
    isModalOpen, setIsModalOpen, isEditing, isSubmitting, uploading, viewItem, isViewOpen, setIsViewOpen,
    searchTerm, setSearchTerm, categoryFilter, setCategoryFilter, dateFrom, setDateFrom, dateTo, setDateTo, paymentFilter, setPaymentFilter, statusFilter, setStatusFilter, sort, setSort, quickRange, onQuickRange,
    formData, setFormData, invoiceInputRef, fetchData, handleSubmit, handleEdit, handleView, handleApprove, handleReject, duplicateExpense, handleInvoiceUpload, resetForm, exportToCSV, printStatement, trend,
    editReason, setEditReason,
    editRequests, lockedMonths, reviewBusy,
    fetchEditRequests, fetchLockedMonths, decideEditRequest, approveMonth, reopenMonth,
  };
}
