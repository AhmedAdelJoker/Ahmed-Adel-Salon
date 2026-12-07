import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import payrollService from "@/services/payrollService";
import { adaptApiResponse } from "@/services/apiAdapter";
import toast from "react-hot-toast";
import exportService from "@/services/exportService";
import { useAuth } from "@/context/AuthContext";
import {
  Archive,
  ArrowUpRight,
  Banknote,
  Calendar,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Filter,
  Printer,
  Search,
  X,
  TrendingUp,
  Users,
  Wallet,
  Trash2,
  RotateCcw,
  BadgeCheck,
  FileText,
} from "lucide-react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TableCard } from "@/components/shared/TableCard";
import { MetricCard } from "@/components/shared/MetricCard";
import { ReportShell } from "@/components/shared/ReportShell";
import { Money } from "@/components/shared/Money";
import { PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import { formatCurrency } from "@/lib/core/utils";
import { getToday } from "@/lib/format/date";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import { cn } from "@/lib/core/utils";

const MONTH_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const LIMITS = [10, 20, 25, 30];
const STATUSES = ["all", "paid", "calculated", "audited", "cancelled"] as const;

type SortKey = "period" | "net" | "name" | "status";
type SortDir = "asc" | "desc";

type ArchiveFilters = {
  start_year: number | string;
  end_year: number | string;
  period_month: number | string;
  status: string;
  q: string;
  page: number;
  limit: number;
};

type ArchiveRow = Record<string, unknown>;

function buildCleanParams(filters: ArchiveFilters) {
  const skip = (Math.max(1, filters.page) - 1) * filters.limit;
  const out: Record<string, unknown> = {
    skip,
    limit: filters.limit,
  };
  if (filters.start_year !== "all" && filters.start_year !== "" && filters.start_year !== null) {
    out.start_year = Number(filters.start_year);
  }
  if (filters.end_year !== "all" && filters.end_year !== "" && filters.end_year !== null) {
    out.end_year = Number(filters.end_year);
  }
  if (filters.period_month !== "all" && filters.period_month !== "" && filters.period_month !== null) {
    // Single-month dimension across the selected year range.
    out.month = Number(filters.period_month);
  }
  if (filters.status && filters.status !== "all") out.status = filters.status;
  if (filters.q && String(filters.q).trim()) out.q = String(filters.q).trim();
  return out;
}

const toNum = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const PayrollArchive = () => {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const lang: "ar" | "en" = (i18n.resolvedLanguage || i18n.language || "ar").startsWith("en") ? "en" : "ar";
  const { user } = useAuth();
  const isOwner = useMemo(
    () => ["OWNER", "ADMIN"].includes(String(user?.role || "").toUpperCase()),
    [user?.role],
  );

  const [items, setItems] = useState<ArchiveRow[]>([]);
  const [total, setTotal] = useState(0);
  // Whole-filter aggregates from the server (the KPI strip must never again
  // present the current page's subtotal as the archive total).
  const [filteredSummary, setFilteredSummary] = useState({
    netTotal: 0,
    paidTotal: 0,
    paidCount: 0,
    activeCount: 0,
    averageNet: 0,
  });
  const [loading, setLoading] = useState(true);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<ArchiveRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("period");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const [filters, setFilters] = useState<ArchiveFilters>({
    start_year: Number(getToday().slice(0, 4)),
    end_year: "all",
    period_month: "all",
    status: "all",
    q: "",
    page: 1,
    limit: 20,
  });
  const [qDraft, setQDraft] = useState("");

  const monthLabel = (v: unknown): string => {
    const n = Number(v);
    return n >= 1 && n <= 12 ? t(`payroll.months.m${n}`) : String(v ?? "");
  };

  const methodLabel = (v: unknown): string => {
    const k = String(v || "").trim().toLowerCase();
    if (k === "cash") return t("payrollArch.methodCash");
    if (k === "card") return t("payrollArch.methodCard");
    if (k === "bank_transfer") return t("payrollArch.methodBankTransfer");
    if (k === "wallet") return t("payrollArch.methodWallet");
    return k ? k : "—";
  };

  const statusLabel = (s: string): string => {
    if (s === "paid") return t("payrollArch.statusPaid");
    if (s === "cancelled") return t("payrollArch.statusCancelled");
    if (s === "calculated") return t("payrollArch.statusCalculatedShort");
    if (s === "audited") return t("payrollArch.statusAudited");
    return s ? s : t("payrollArch.statusDraft");
  };

  // debounce search draft -> filters.q
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.q === qDraft.trim() ? prev : { ...prev, q: qDraft.trim(), page: 1 }));
    }, 400);
    return () => clearTimeout(timer);
  }, [qDraft]);

  const fetchArchive = useCallback(
    async (activeFilters: ArchiveFilters) => {
      try {
        setLoading(true);
        const res = await payrollService.archive(buildCleanParams(activeFilters));
        const adapted = adaptApiResponse(res as unknown as Record<string, unknown>);
        setItems((adapted.items as ArchiveRow[]) || []);
        setTotal(
          Number((adapted as unknown as { total?: number }).total ?? (adapted.items as ArchiveRow[])?.length ?? 0),
        );
        const agg = adapted as unknown as Record<string, unknown>;
        const aggNum = (...keys: string[]) => {
          for (const key of keys) {
            const v = Number(agg[key]);
            if (Number.isFinite(v)) return v;
          }
          return 0;
        };
        setFilteredSummary({
          netTotal: aggNum("filtered_net_total", "filteredNetTotal"),
          paidTotal: aggNum("filtered_paid_total", "filteredPaidTotal"),
          paidCount: aggNum("filtered_paid_count", "filteredPaidCount"),
          activeCount: aggNum("filtered_active_count", "filteredActiveCount"),
          averageNet: aggNum("filtered_average_net", "filteredAverageNet"),
        });
      } catch {
        toast.error(t("payrollArch.loadFailed"));
      } finally {
        setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void fetchArchive(filters);
  }, [fetchArchive, filters]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(total / filters.limit)), [total, filters.limit]);

  // The year options come from the records on screen plus the salon's current
  // year. A hardcoded list offered 2027 before 2027 existed and hid every year
  // the archive had already accumulated.
  const yearOptions = useMemo(() => {
    const years = new Set<number>([Number(getToday().slice(0, 4))]);
    items.forEach((row) => {
      const year = Number(row.period_year);
      if (Number.isFinite(year) && year > 2000) years.add(year);
    });
    return [...years].sort((a, b) => b - a);
  }, [items]);

  const hasActiveFilters = useMemo(
    () =>
      filters.start_year !== "all" ||
      filters.end_year !== "all" ||
      filters.period_month !== "all" ||
      filters.status !== "all" ||
      Boolean(filters.q),
    [filters],
  );

  const kpis = useMemo(() => {
    // Server aggregates over the whole filtered set; the page-local fallbacks
    // only cover a response from an older backend without the new fields.
    const hasServerSummary = total > 0 && (filteredSummary.netTotal > 0 || filteredSummary.activeCount > 0);
    const sum = hasServerSummary
      ? filteredSummary.netTotal
      : items.reduce((s, r) => s + toNum(r.net_salary), 0);
    const paidRows = items.filter((r) => String(r.status) === "paid");
    const paidSum = hasServerSummary
      ? filteredSummary.paidTotal
      : paidRows.reduce((s, r) => s + toNum(r.net_salary), 0);
    const paid = hasServerSummary ? filteredSummary.paidCount : paidRows.length;
    const cancelled = hasServerSummary
      ? Math.max(0, total - filteredSummary.activeCount)
      : items.filter((r) => String(r.status) === "cancelled").length;
    const avg = hasServerSummary
      ? filteredSummary.averageNet
      : items.length
        ? sum / items.length
        : 0;
    return { sum, count: total, total, paid, paidSum, cancelled, avg };
  }, [items, total, filteredSummary]);

  const statusBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of items) {
      const s = String(row.status || "draft");
      counts[s] = (counts[s] || 0) + 1;
    }
    return counts;
  }, [items]);

  const sortedItems = useMemo(() => {
    const copy = [...items];
    const dir = sortDir === "asc" ? 1 : -1;
    copy.sort((a, b) => {
      if (sortKey === "net") return (toNum(a.net_salary) - toNum(b.net_salary)) * dir;
      if (sortKey === "name") {
        return String(a.employee_name_snapshot || "").localeCompare(String(b.employee_name_snapshot || "")) * dir;
      }
      if (sortKey === "status") {
        return String(a.status || "").localeCompare(String(b.status || "")) * dir;
      }
      // period
      const ay = toNum(a.period_year);
      const by = toNum(b.period_year);
      if (ay !== by) return (ay - by) * dir;
      return (toNum(a.period_month) - toNum(b.period_month)) * dir;
    });
    return copy;
  }, [items, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  };

  const handleReset = () => {
    setQDraft("");
    setFilters({
      start_year: "all",
      end_year: "all",
      period_month: "all",
      status: "all",
      q: "",
      page: 1,
      limit: 20,
    });
  };

  const applyQuickYear = (mode: "current" | "all") => {
    const current = Number(getToday().slice(0, 4));
    if (mode === "current") {
      setFilters((p) => ({ ...p, start_year: current, end_year: current, page: 1 }));
    } else {
      setFilters((p) => ({ ...p, start_year: "all", end_year: "all", page: 1 }));
    }
  };

  const handlePrint = () => window.print();

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      setDeleting(true);
      await payrollService.remove(deleteId);
      toast.success(t("payrollArch.deleteSuccess"));
      setDeleteId(null);
      void fetchArchive(filters);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      if (msg && String(msg).includes("Cannot delete paid")) toast.error(t("payrollArch.cannotDeletePaid"));
      else toast.error(t("payrollArch.deleteFailed"));
    } finally {
      setDeleting(false);
    }
  };

  // Exports carry the filters only — never the pagination window: an export
  // that silently contained just the visible page would be a wrong payroll file.
  const exportParams = buildCleanParams(filters) as Record<string, unknown>;
  delete exportParams.skip;
  delete exportParams.limit;
  const paginator = createPaginationState({ page: filters.page, size: filters.limit, total });

  return (
    <ReportShell
      title={t("payrollArch.title")}
      subtitle={t("payrollArch.subtitle")}
      icon={Archive}
      printHideHeader
      badge={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line-accent bg-accent-soft px-2.5 py-1 text-[11px] font-bold tabular-nums text-content-accent">
          {t("payrollArch.recordCount", { count: total })}
        </span>
      }
      actions={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportService.downloadExcel("/exports/payroll/archive/excel", "payroll_archive", exportParams)
            }
            className="h-9 rounded-xl px-3 text-[11px] font-bold"
          >
            <FileSpreadsheet size={14} className="me-1.5 text-success" aria-hidden />
            Excel
          </Button>
          <Button variant="outline" size="sm" onClick={handlePrint} className="h-9 rounded-xl px-3 text-[11px] font-bold">
            <Printer size={14} className="me-1.5" aria-hidden />
            {t("payrollArch.print")}
          </Button>
          <Link to="/owner/payroll">
            <Button variant="outline" size="sm" className="h-9 rounded-xl px-3 text-[11px] font-bold">
              <ArrowUpRight size={14} className="me-1.5 rtl:rotate-180" aria-hidden />
              {t("payrollArch.backToPayroll")}
            </Button>
          </Link>
        </>
      }
    >
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title={t("payrollArch.deleteTitle")}
        description={t("payrollArch.deleteDesc")}
        onConfirm={handleDelete}
        loading={deleting}
      />

      {/* KPI strip */}
      <section aria-label={t("payrollArch.filterTitle")} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={Wallet}
          label={t("payrollArch.statTotal")}
          value={formatCurrency(kpis.sum)}
          hint={t("payrollArch.statTotalHint", { count: kpis.count, total: kpis.total })}
          tone="accent"
        />
        <KpiCard
          icon={BadgeCheck}
          label={t("payrollArch.statPaid")}
          value={t("payrollArch.paidCount", { count: kpis.paid })}
          hint={`${t("payrollArch.paidOf", { count: kpis.count })} · ${formatCurrency(kpis.paidSum)}`}
          tone="success"
        />
        <KpiCard
          icon={TrendingUp}
          label={t("payrollArch.statAvg")}
          value={formatCurrency(kpis.avg)}
          hint={t("payrollArch.statAvgHint")}
          tone="info"
        />
        <KpiCard
          icon={Users}
          label={t("payrollArch.recordCount", { count: kpis.total })}
          value={String(kpis.total)}
          hint={
            kpis.cancelled > 0
              ? `${t("payrollArch.statusCancelled")}: ${kpis.cancelled}`
              : t("payrollArch.filterSubtitle")
          }
          tone="neutral"
        />
      </section>

      {/* Status breakdown (current page) */}
      {items.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-black uppercase tracking-[0.16em] text-content-tertiary">
            {t("payrollArch.status")}
          </span>
          {Object.entries(statusBreakdown)
            .sort((a, b) => b[1] - a[1])
            .map(([s, count]) => (
              <button
                key={s}
                type="button"
                onClick={() => setFilters((p) => ({ ...p, status: s, page: 1 }))}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                  filters.status === s
                    ? "border-line-accent bg-accent-soft text-content-accent"
                    : "border-line bg-raised text-content-secondary hover:border-line-strong hover:text-content",
                )}
              >
                <StatusDot status={s} />
                <span>{statusLabel(s)}</span>
                <span className="tabular-nums text-content-tertiary">{count}</span>
              </button>
            ))}
        </div>
      ) : null}

      {/* Filters */}
      <PremiumCard noPadding className="overflow-hidden" animate={false}>
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-inset text-content-accent">
                <Filter size={15} aria-hidden />
              </span>
              <div>
                <h2 className="text-sm font-black text-content">{t("payrollArch.filterTitle")}</h2>
                <p className="text-[11px] font-bold text-content-tertiary">{t("payrollArch.filterSubtitle")}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-line bg-sunken p-1">
                <button
                  type="button"
                  onClick={() => applyQuickYear("current")}
                  className={cn(
                    "h-7 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                    String(filters.start_year) === getToday().slice(0, 4) && String(filters.end_year) === getToday().slice(0, 4)
                      ? "bg-raised text-content-accent shadow-soft"
                      : "text-content-tertiary hover:text-content",
                  )}
                >
                  {getToday().slice(0, 4)}
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickYear("all")}
                  className={cn(
                    "h-7 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                    filters.start_year === "all" && filters.end_year === "all"
                      ? "bg-raised text-content-accent shadow-soft"
                      : "text-content-tertiary hover:text-content",
                  )}
                >
                  {t("payrollArch.all")}
                </button>
              </div>
              {hasActiveFilters ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleReset}
                  className="h-8 rounded-xl text-[11px] font-black text-content-secondary hover:text-content"
                >
                  <RotateCcw size={12} className="me-1.5" aria-hidden />
                  {t("payrollArch.resetFilters")}
                </Button>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label={t("payrollArch.fromYear")}>
              <Select
                value={String(filters.start_year)}
                onValueChange={(v) =>
                  setFilters((p) => ({ ...p, start_year: v === "all" ? "all" : Number(v), page: 1 }))
                }
              >
                <SelectTrigger className="h-10 rounded-xl border-line bg-sunken font-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("payrollArch.all")}</SelectItem>
                  {yearOptions.map((y) => (
                    <SelectItem key={y} value={String(y)}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={t("payrollArch.toYear")}>
              <Select
                value={String(filters.end_year)}
                onValueChange={(v) =>
                  setFilters((p) => ({ ...p, end_year: v === "all" ? "all" : Number(v), page: 1 }))
                }
              >
                <SelectTrigger className="h-10 rounded-xl border-line bg-sunken font-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("payrollArch.all")}</SelectItem>
                  {yearOptions.map((y) => (
                    <SelectItem key={y} value={String(y)}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={t("payrollArch.month")}>
              <Select
                value={String(filters.period_month)}
                onValueChange={(v) =>
                  setFilters((p) => ({ ...p, period_month: v === "all" ? "all" : Number(v), page: 1 }))
                }
              >
                <SelectTrigger className="h-10 rounded-xl border-line bg-sunken font-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("payrollArch.allMonths")}</SelectItem>
                  {MONTH_VALUES.map((n) => (
                    <SelectItem key={String(n)} value={String(n)}>
                      {monthLabel(n)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={t("payrollArch.status")}>
              <Select value={filters.status} onValueChange={(v) => setFilters((p) => ({ ...p, status: v, page: 1 }))}>
                <SelectTrigger className="h-10 rounded-xl border-line bg-sunken font-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s === "all" ? t("payrollArch.all") : statusLabel(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={t("payrollArch.fieldLimit")}>
              <Select
                value={String(filters.limit)}
                onValueChange={(v) => setFilters((p) => ({ ...p, limit: Number(v), page: 1 }))}
              >
                <SelectTrigger className="h-10 rounded-xl border-line bg-sunken font-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LIMITS.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {t("payrollArch.perPage", { n })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Field label={t("payrollArch.searchField")}>
            <div className="relative">
              <Search
                size={15}
                aria-hidden
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-tertiary"
              />
              <Input
                value={qDraft}
                onChange={(e) => setQDraft(e.target.value)}
                placeholder={t("payrollArch.searchPlaceholder")}
                className="h-10 rounded-xl border-line bg-sunken pe-9 ps-9 font-bold"
              />
              {qDraft ? (
                <button
                  type="button"
                  onClick={() => setQDraft("")}
                  className="absolute end-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg border border-line bg-raised text-content-tertiary transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
                  aria-label={t("payrollArch.resetFilters")}
                >
                  <X size={12} aria-hidden />
                </button>
              ) : null}
            </div>
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-content-tertiary">
            <span>{t("payrollArch.autoUpdate")}</span>
            <span className="tabular-nums">{t("payrollArch.pageOf", { total, page: filters.page, totalPages })}</span>
          </div>
        </div>
      </PremiumCard>

      {/* Table / Cards */}
      <TableCard
        title={t("payrollArch.thEmployee")}
        count={total}
      >
        {loading ? (
          <div className="space-y-3 p-4 sm:p-6" role="status" aria-busy="true">
            <SkeletonCard variant="stats" />
            <SkeletonCard variant="stats" />
            <SkeletonCard variant="stats" />
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-auto lg:block">
              <table className="w-full min-w-[980px] text-start">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-line bg-sunken/80 backdrop-blur-sm">
                    <SortableTh
                      label={t("payrollArch.thEmployee")}
                      active={sortKey === "name"}
                      dir={sortDir}
                      onClick={() => toggleSort("name")}
                    />
                    <SortableTh
                      label={t("payrollArch.thPeriod")}
                      active={sortKey === "period"}
                      dir={sortDir}
                      onClick={() => toggleSort("period")}
                    />
                    <SortableTh
                      label={t("payrollArch.thNet")}
                      active={sortKey === "net"}
                      dir={sortDir}
                      onClick={() => toggleSort("net")}
                      align="end"
                    />
                    <th scope="col" className="px-5 py-3.5 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                      {t("payrollArch.thMethod")}
                    </th>
                    <th scope="col" className="px-5 py-3.5 text-start text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                      {t("payrollArch.thPaidDate")}
                    </th>
                    <SortableTh
                      label={t("payrollArch.thStatus")}
                      active={sortKey === "status"}
                      dir={sortDir}
                      onClick={() => toggleSort("status")}
                      align="center"
                    />
                    <th scope="col" className="px-5 py-3.5 text-center text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary print:hidden">
                      {t("payrollArch.thActions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {sortedItems.map((item) => {
                    const status = String(item.status || "");
                    const name = String(item.employee_name_snapshot || t("payrollArch.unspecified"));
                    return (
                      <tr key={String(item.id)} className="group transition-colors hover:bg-sunken/40">
                        <td className="px-5 py-4">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-xs font-black text-content-accent transition-colors group-hover:border-line-accent group-hover:bg-accent-soft/30">
                              {(name || "U").slice(0, 1).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-black text-content">{name}</div>
                              <div className="truncate text-[11px] font-bold text-content-tertiary">
                                {String(item.role_snapshot || "—")}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2 text-xs font-black tabular-nums text-content">
                            <Calendar size={13} className="text-content-tertiary" aria-hidden />
                            <span>
                              {monthLabel(item.period_month)} {String(item.period_year)}
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-end">
                          <Money value={Number(item.net_salary) || 0} signed className="rounded-lg bg-sunken px-2 py-1 text-sm font-black" />
                        </td>
                        <td className="px-5 py-4 text-xs font-bold text-content-secondary">{methodLabel(item.payment_method)}</td>
                        <td className="px-5 py-4 text-xs font-bold tabular-nums text-content-tertiary">
                          {item.payment_date ? new Date(String(item.payment_date)).toLocaleDateString(locale) : "—"}
                        </td>
                        <td className="px-5 py-4 text-center">
                          <StatusBadge status={status} label={statusLabel(status)} />
                        </td>
                        <td className="px-5 py-4 text-center print:hidden">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setDetailItem(item);
                                setDetailOpen(true);
                              }}
                              className="h-8 rounded-xl text-[11px] font-black"
                            >
                              <FileText size={12} className="me-1.5" aria-hidden />
                              {t("payrollArch.details")}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                exportService.downloadPdf(
                                  `/exports/payroll/${String(item.id)}/pdf`,
                                  `payslip_${String(item.employee_name_snapshot)}_${String(item.period_month)}_${String(item.period_year)}`,
                                )
                              }
                              className="h-8 rounded-xl border-success-line bg-success-bg text-[11px] font-black text-success-content hover:bg-success hover:text-white dark:hover:text-zinc-950"
                            >
                              PDF
                            </Button>
                            {isOwner ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setDeleteId(String(item.id))}
                                disabled={status === "paid"}
                                title={status === "paid" ? t("payrollArch.cannotDeletePaid") : t("payrollArch.deleteFromArchive")}
                                className="h-8 w-8 rounded-xl text-content-tertiary hover:bg-danger-bg hover:text-danger-content disabled:opacity-40"
                                aria-label={t("payrollArch.deleteFromArchive")}
                              >
                                <Trash2 size={14} aria-hidden />
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {sortedItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-16">
                        <div className="flex flex-col items-center gap-2 text-center">
                          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-sunken text-content-tertiary">
                            <Archive size={22} aria-hidden />
                          </span>
                          <p className="text-sm font-black text-content">{t("payrollArch.noResults")}</p>
                          <p className="text-[11px] font-bold text-content-tertiary">{t("payrollArch.noResultsSub")}</p>
                          {hasActiveFilters ? (
                            <Button variant="outline" size="sm" onClick={handleReset} className="mt-2 h-8 rounded-xl text-[11px] font-black">
                              {t("payrollArch.resetFilters")}
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="grid grid-cols-1 gap-3 p-4 lg:hidden">
              {sortedItems.map((item) => {
                const status = String(item.status || "");
                const name = String(item.employee_name_snapshot || "—");
                return (
                  <PremiumCard key={String(item.id)} className="space-y-3 p-4" animate={false} hoverable={false}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-sm font-black text-content-accent">
                          {(name || "U").slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-black text-content">{name}</div>
                          <div className="truncate text-[11px] font-bold text-content-tertiary">
                            {String(item.role_snapshot || "—")} · {monthLabel(item.period_month)} {String(item.period_year)}
                          </div>
                        </div>
                      </div>
                      <StatusBadge status={status} label={statusLabel(status)} />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl border border-line bg-sunken p-3">
                        <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.net")}</div>
                        <div className="mt-0.5"><Money value={Number(item.net_salary) || 0} signed className="font-black" /></div>
                      </div>
                      <div className="rounded-xl border border-line bg-sunken p-3">
                        <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.method")}</div>
                        <div className="mt-0.5 text-sm font-black text-content">{methodLabel(item.payment_method)}</div>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        onClick={() => {
                          setDetailItem(item);
                          setDetailOpen(true);
                        }}
                        className="h-9 flex-1 rounded-xl text-[11px] font-black"
                      >
                        {t("payrollArch.details")}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() =>
                          exportService.downloadPdf(
                            `/exports/payroll/${String(item.id)}/pdf`,
                            `payslip_${String(item.employee_name_snapshot)}`,
                          )
                        }
                        className="h-9 flex-1 rounded-xl border-success-line bg-success-bg text-[11px] font-black text-success-content"
                      >
                        PDF
                      </Button>
                      {isOwner ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeleteId(String(item.id))}
                          disabled={status === "paid"}
                          className="h-9 w-9 shrink-0 rounded-xl text-content-tertiary hover:bg-danger-bg hover:text-danger-content disabled:opacity-40"
                          aria-label={t("payrollArch.deleteFromArchive")}
                        >
                          <Trash2 size={14} aria-hidden />
                        </Button>
                      ) : null}
                    </div>
                  </PremiumCard>
                );
              })}
              {sortedItems.length === 0 ? (
                <div className="py-10 text-center text-sm font-bold text-content-tertiary">{t("payrollArch.noResultsShort")}</div>
              ) : null}
            </div>

            {/* Pagination */}
            {total > 0 ? (
              <div className="border-t border-line bg-sunken/30 px-2 py-3 print:hidden">
                <Pagination
                  paginator={paginator}
                  onPageChange={(p) => setFilters((prev) => ({ ...prev, page: p }))}
                  onSizeChange={(s) => setFilters((prev) => ({ ...prev, limit: s, page: 1 }))}
                  locale={lang}
                />
                <div className="flex items-center justify-center gap-2 px-3 pb-1 text-[11px] font-bold text-content-tertiary">
                  <span className="tabular-nums">{t("payrollArch.pageOnly", { page: filters.page, total: totalPages })}</span>
                  <span aria-hidden className="hidden h-1 w-1 rounded-full bg-line-strong sm:inline-block" />
                  <span className="tabular-nums">{t("payrollArch.recordCount", { count: total })}</span>
                </div>
              </div>
            ) : null}
          </>
        )}
      </TableCard>

      {/* Detail Dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-lg overflow-hidden rounded-3xl border-line bg-raised p-0 shadow-premium">
          <div className="relative overflow-hidden bg-[image:var(--gradient-accent)] p-5 text-white sm:p-6">
            <div aria-hidden className="pointer-events-none absolute -end-12 -top-10 h-36 w-36 rounded-full bg-white/10 blur-2xl" />
            <div className="relative flex items-start gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/10 backdrop-blur-sm">
                <Banknote size={20} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <DialogTitle className="font-display text-lg font-black text-white">
                  {t("payrollArch.payslipTitle")}
                </DialogTitle>
                <DialogDescription className="text-xs font-bold text-white/80">
                  {t("payrollArch.archiveReadOnly")}
                </DialogDescription>
                {detailItem ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold text-white/80">
                    <Calendar size={12} aria-hidden />
                    <span className="truncate">
                      {String(detailItem.employee_name_snapshot || "—")} · {monthLabel(detailItem.period_month)}{" "}
                      {String(detailItem.period_year)}
                    </span>
                  </div>
                ) : null}
              </div>
              {detailItem ? (
                <StatusBadge status={String(detailItem.status || "")} label={statusLabel(String(detailItem.status || ""))} light />
              ) : null}
            </div>
          </div>

          {detailItem ? (
            <div className="space-y-4 p-5 sm:p-6">
              <div className="grid grid-cols-2 gap-3">
                <DetailStat label={t("payrollArch.baseSalary")} value={formatCurrency(detailItem.base_salary)} tone="neutral" />
                <DetailStat label={t("payrollArch.commission")} value={formatCurrency(detailItem.commission_amount)} tone="info" />
                <DetailStat label={t("payrollArch.bonuses")} value={`+${formatCurrency(detailItem.bonus_amount)}`} tone="success" />
                <DetailStat
                  label={t("payrollArch.deductions")}
                  value={`-${formatCurrency(toNum(detailItem.deduction_amount) + toNum(detailItem.advance_amount))}`}
                  tone="danger"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-2xl bg-content p-4 text-canvas shadow-inner-top">
                <span className="text-[11px] font-black uppercase tracking-[0.16em] text-canvas/60">{t("payrollArch.net")}</span>
                <span className="text-xl font-black tabular-nums" dir="ltr">{formatCurrency(detailItem.net_salary)}</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-line bg-sunken p-3">
                  <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.method")}</div>
                  <div className="mt-1 text-sm font-black text-content">{methodLabel(detailItem.payment_method)}</div>
                </div>
                <div className="rounded-xl border border-line bg-sunken p-3">
                  <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.paidDate")}</div>
                  <div className="mt-1 text-sm font-black tabular-nums text-content">
                    {detailItem.payment_date ? new Date(String(detailItem.payment_date)).toLocaleDateString(locale) : "—"}
                  </div>
                </div>
              </div>

              {detailItem.notes != null && String(detailItem.notes).trim() ? (
                <div className="rounded-xl border border-line bg-sunken p-3">
                  <div className="text-[11px] font-black text-content-tertiary">{t("payrollArch.notes")}</div>
                  <p className="mt-1 whitespace-pre-wrap text-sm font-bold leading-relaxed text-content">
                    {String(detailItem.notes)}
                  </p>
                </div>
              ) : null}

              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setDetailOpen(false)} className="h-11 flex-1 rounded-xl font-black">
                  {t("payrollArch.close")}
                </Button>
                <Button
                  onClick={() =>
                    exportService.downloadPdf(
                      `/exports/payroll/${String(detailItem.id)}/pdf`,
                      `payslip_${String(detailItem.employee_name_snapshot)}_${String(detailItem.period_month)}_${String(detailItem.period_year)}`,
                    )
                  }
                  className="h-11 flex-1 rounded-xl bg-success font-black text-white hover:bg-success/85 dark:text-zinc-950"
                >
                  {t("payrollArch.downloadPdf")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-10 text-center text-sm font-bold text-content-secondary">{t("payrollArch.loading")}</div>
          )}
        </DialogContent>
      </Dialog>
    </ReportShell>
  );
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">{label}</span>
      {children}
    </label>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: typeof Wallet;
  label: string;
  value: string;
  hint: string;
  tone: "accent" | "success" | "info" | "neutral";
}) {
  return (
    <MetricCard label={label} value={value} icon={Icon} tone={tone} hint={hint} size="lg" />
  );
}

function StatusDot({ status }: { status: string }) {
  const cls =
    status === "paid"
      ? "bg-success"
      : status === "cancelled"
        ? "bg-danger"
        : status === "audited"
          ? "bg-info"
          : status === "calculated"
            ? "bg-warning"
            : "bg-neutral";
  return <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", cls)} />;
}

function StatusBadge({ status, label, light }: { status: string; label: string; light?: boolean }) {
  if (light) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-black text-white backdrop-blur-sm">
        <StatusDot status={status} />
        {label}
      </span>
    );
  }
  const tone =
    status === "paid"
      ? "border-success-line bg-success-bg text-success-content"
      : status === "cancelled"
        ? "border-danger-line bg-danger-bg text-danger-content"
        : status === "audited"
          ? "border-info-line bg-info-bg text-info-content"
          : status === "calculated"
            ? "border-warning-line bg-warning-bg text-warning-content"
            : "border-line bg-sunken text-content-secondary";
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-black", tone)}>
      <StatusDot status={status} />
      {label}
    </span>
  );
}

function SortableTh({
  label,
  active,
  dir,
  onClick,
  align = "start",
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
  align?: "start" | "center" | "end";
}) {
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
      className={cn(
        "px-5 py-3.5 text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary",
        align === "end" && "text-end",
        align === "center" && "text-center",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "inline-flex items-center gap-1 rounded transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
          active && "text-content",
          align === "end" && "flex-row-reverse",
        )}
      >
        {label}
        {active ? dir === "asc" ? <ChevronUp size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden /> : null}
      </button>
    </th>
  );
}

function DetailStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "neutral" | "info" | "success" | "danger";
}) {
  const toneCls =
    tone === "info"
      ? "border-info-line bg-info-bg text-info-content"
      : tone === "success"
        ? "border-success-line bg-success-bg text-success-content"
        : tone === "danger"
          ? "border-danger-line bg-danger-bg text-danger-content"
          : "border-line bg-sunken text-content";
  return (
    <div className={cn("rounded-2xl border p-3 sm:p-4", toneCls)}>
      <div className="text-[11px] font-black opacity-80">{label}</div>
      <div className="mt-1 font-black tabular-nums" dir="ltr">
        {value}
      </div>
    </div>
  );
}

export default PayrollArchive;
