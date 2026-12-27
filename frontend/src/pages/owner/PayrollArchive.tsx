import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import payrollService from "@/services/payrollService";
import { adaptApiResponse } from "@/services/apiAdapter";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import {
  Archive,
  ArrowUpRight,
  FileSpreadsheet,
  Printer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { TableCard } from "@/components/shared/TableCard";
import { ReportShell } from "@/components/shared/ReportShell";
import { SkeletonCard } from "@/components/shared/PremiumUI";
import { usePayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";
import { getToday } from "@/lib/format/date";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";
import {
  ArchiveBulkBar,
  ArchiveDeleteDialogs,
  ArchiveDetailDialog,
  ArchiveKpiStrip,
  ArchiveFilterPanel,
  ArchiveMobileCards,
  ArchiveDesktopTable,
  ArchivePager,
  ArchiveStatusChips,
  PayrollExportBuilder,
  usePayrollArchiveFilters,
  type ArchiveFilters,
  type SortDir,
  type SortKey,
} from "@/features/payroll";
import { archiveMethodLabel, archiveMonthLabel, archiveStatusLabel, toNum } from "@/features/payroll/archiveFormat";
import "@/features/payroll/styles/payroll.css";

// Sort vocabulary shared with the desktop table (single definition).


type ArchiveRow = Record<string, unknown>;

interface ArchiveSummary {
  netTotal: number;
  paidTotal: number;
  paidCount: number;
  activeCount: number;
  averageNet: number;
}

interface ArchiveBundle {
  items: ArchiveRow[];
  total: number;
  filteredSummary: ArchiveSummary;
  /** Opaque keyset cursor for the next window (null when exhausted). */
  nextCursor: string | null;
}

const EMPTY_ARCHIVE_SUMMARY: ArchiveSummary = {
  netTotal: 0,
  paidTotal: 0,
  paidCount: 0,
  activeCount: 0,
  averageNet: 0,
};

const SORT_FIELD_BY_KEY: Record<SortKey, string> = {
  period: "period",
  net: "net_salary",
  name: "employee_name_snapshot",
  status: "status",
};

function buildCleanParams(filters: ArchiveFilters, cursor?: string | null, sort?: string) {
  const out: Record<string, unknown> = {
    limit: filters.limit,
  };
  // Keyset paging: the cursor replaces the old skip/offset arithmetic.
  if (cursor) out.cursor = cursor;
  if (sort) out.sort = sort;
  if (filters.start_year !== "all") {
    out.start_year = Number(filters.start_year);
  }
  if (filters.end_year !== "all") {
    out.end_year = Number(filters.end_year);
  }
  if (filters.period_month !== "all") {
    // Single-month dimension across the selected year range.
    out.month = Number(filters.period_month);
  }
  if (filters.status && filters.status !== "all") out.status = filters.status;
  if (filters.q && String(filters.q).trim()) out.q = String(filters.q).trim();
  return out;
}

/** Accumulated archive rows beyond this count render through a virtualizer
 * (bounded DOM); print always renders the full loaded set. */
const VIRTUALIZE_THRESHOLD = 150;

const PayrollArchive = () => {
  const { t, i18n } = useTranslation("owner");
  const money = usePayrollMoney();
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const { user } = useAuth();
  const isOwner = useMemo(
    () => ["OWNER", "ADMIN"].includes(String(user?.role || "").toUpperCase()),
    [user?.role],
  );

  const queryClient = useQueryClient();
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<ArchiveRow | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("period");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  // Filters live in the URL (initialised from it, written back on change) —
  // a shared archive link now lands on the same filtered view.
  const { filters, setFilters, qDraft, setQDraft, hasActiveFilters } = usePayrollArchiveFilters();

  // Short aliases over the shared archive formatters (which take the
  // translator so they can live outside the page).
  const monthLabel = (v: unknown) => archiveMonthLabel(t, v);
  const methodLabel = (v: unknown) => archiveMethodLabel(t, v);
  const statusLabel = (s: string) => archiveStatusLabel(t, s);

  // Server-side sort: the API owns ordering (and the cursor minted for it),
  // so accumulated windows stay globally sorted instead of page-local.
  const archiveSort = `${sortDir === "desc" ? "-" : ""}${SORT_FIELD_BY_KEY[sortKey]}`;

  // Server data on React Query (same migration the payroll screen already
  // made): the query key owns staleness, placeholder data keeps the previous
  // page on screen while filters change, and the delete mutation invalidates
  // instead of hand-refetching. `i18n.language` belongs to the key because
  // the payload adaptation is language-aware.
  const archiveQuery = useInfiniteQuery({
    queryKey: ["payroll-archive", filters, archiveSort, i18n.language],
    placeholderData: keepPreviousData,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<ArchiveBundle> => {
      const res = await payrollService.archive(buildCleanParams(filters, pageParam, archiveSort));
      const adapted = adaptApiResponse(res as unknown as Record<string, unknown>);
      const items = (adapted.items as ArchiveRow[]) || [];
      const agg = adapted as unknown as Record<string, unknown>;
      const aggNum = (...keys: string[]) => {
        for (const key of keys) {
          const v = Number(agg[key]);
          if (Number.isFinite(v)) return v;
        }
        return 0;
      };
      return {
        items,
        total: Number((adapted as unknown as { total?: number }).total ?? items.length ?? 0),
        // Whole-filter aggregates from the server (the KPI strip must never
        // again present the current page's subtotal as the archive total).
        filteredSummary: {
          netTotal: aggNum("filtered_net_total", "filteredNetTotal"),
          paidTotal: aggNum("filtered_paid_total", "filteredPaidTotal"),
          paidCount: aggNum("filtered_paid_count", "filteredPaidCount"),
          activeCount: aggNum("filtered_active_count", "filteredActiveCount"),
          averageNet: aggNum("filtered_average_net", "filteredAverageNet"),
        },
        nextCursor: (agg.next_cursor as string | null | undefined) ?? (agg.nextCursor as string | null | undefined) ?? null,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const { errorUpdatedAt } = archiveQuery;
  useEffect(() => {
    if (errorUpdatedAt > 0 && archiveQuery.error) {
      toast.error(t("payrollArch.loadFailed"));
    }
  }, [errorUpdatedAt]);

  // Loaded windows accumulate; the first page carries the whole-filter
  // total/aggregates every later window repeats.
  const archivePages = archiveQuery.data?.pages ?? [];
  const items = useMemo(() => archivePages.flatMap((page) => page.items), [archivePages]);
  const total = archivePages[0]?.total ?? 0;
  const filteredSummary = archivePages[0]?.filteredSummary ?? EMPTY_ARCHIVE_SUMMARY;
  const loading = archiveQuery.isLoading;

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

  // Server-sorted: accumulated windows arrive in the requested order.
  const sortedItems = items;

  // Virtualization: once accumulated windows pass the threshold the lists
  // render a measured window instead of every row (bounded DOM). Printing
  // always renders the full loaded set.
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("print");
    const onChange = () => setPrinting(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const virtualized = sortedItems.length > VIRTUALIZE_THRESHOLD && !printing;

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
      limit: 20,
    });
  };

  const handlePrint = () => window.print();

  const deleteMutation = useMutation({
    mutationFn: (id: string) => payrollService.remove(id),
    onSuccess: () => {
      toast.success(t("payrollArch.deleteSuccess"));
      setDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ["payroll-archive"] });
    },
    onError: (err: unknown) => {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      // The API rejects paid records in Arabic ("لا يمكن رفض راتب مدفوع");
      // the old check looked for an English phrase that never arrives.
      if (msg && (String(msg).includes("مدفوع") || String(msg).includes("Cannot delete paid")))
        toast.error(t("payrollArch.cannotDeletePaid"));
      else toast.error(t("payrollArch.deleteFailed"));
    },
  });
  const deleting = deleteMutation.isPending;
  const handleDelete = () => {
    if (deleteId) deleteMutation.mutate(deleteId);
  };

  // Compliance locks for the visible periods (badges + delete gating).
  const locksQuery = useQuery({
    queryKey: ["payroll-period-locks"],
    queryFn: () => payrollService.periodLocks(),
  });
  const lockedPeriods = useMemo(() => {
    const locks = (locksQuery.data as { locks?: Array<Record<string, unknown>> } | undefined)?.locks ?? [];
    return new Set(locks.map((lock) => `${Number(lock.period_year)}-${Number(lock.period_month)}`));
  }, [locksQuery.data]);
  const isRowLocked = (row: ArchiveRow) =>
    lockedPeriods.has(`${Number(row.period_year)}-${Number(row.period_month)}`);

  // Row selection for bulk actions; a filter/sort change starts fresh.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [exportBuilderOpen, setExportBuilderOpen] = useState(false);
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filters, sortKey, sortDir]);

  const toggleSelect = (id: string | number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const key = String(id);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const allLoadedSelected = items.length > 0 && items.every((row) => selectedIds.has(String(row.id)));
  const toggleSelectAllLoaded = () => {
    setSelectedIds(allLoadedSelected ? new Set() : new Set(items.map((row) => String(row.id))));
  };
  const selectedPaidCount = useMemo(
    () => items.filter((row) => selectedIds.has(String(row.id)) && String(row.status) === "paid").length,
    [items, selectedIds],
  );

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) => payrollService.bulkDeleteArchive(ids),
    onSuccess: () => {
      toast.success(t("payrollArch.bulkDeleteSuccess"));
      setBulkDeleteOpen(false);
      setSelectedIds(new Set());
      void queryClient.invalidateQueries({ queryKey: ["payroll-archive"] });
    },
    onError: () => toast.error(t("payrollArch.bulkDeleteFailed")),
  });

  // Exports carry the filters only — never the pagination window: an export
  // that silently contained just the visible page would be a wrong payroll file.
  const exportParams = buildCleanParams(filters, null, archiveSort) as Record<string, unknown>;
  delete exportParams.limit;

  return (
    <ReportShell
      title={t("payrollArch.title")}
      subtitle={t("payrollArch.subtitle")}
      icon={Archive}
      className="payroll-shell"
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
            onClick={() => setExportBuilderOpen(true)}
            className="h-9 rounded-xl px-3 text-[11px] font-bold"
          >
            <FileSpreadsheet size={14} className="me-1.5 text-success" aria-hidden />
            {t("payrollArch.exportBuilder")}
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
      <ArchiveDeleteDialogs
        single={{
          open: !!deleteId,
          onOpenChange: (o) => !o && setDeleteId(null),
          onConfirm: handleDelete,
          loading: deleting,
        }}
        bulk={{
          open: bulkDeleteOpen,
          onOpenChange: (o) => !o && setBulkDeleteOpen(false),
          onConfirm: () => bulkDeleteMutation.mutate([...selectedIds]),
          loading: bulkDeleteMutation.isPending,
          count: selectedIds.size,
        }}
      />

      <PayrollExportBuilder
        open={exportBuilderOpen}
        onOpenChange={setExportBuilderOpen}
        baseParams={exportParams}
        selectedIds={[...selectedIds]}
      />

      {/* KPI strip */}
      <ArchiveKpiStrip kpis={kpis} />

      {/* Status breakdown (current page) */}
      {items.length > 0 ? (
        <ArchiveStatusChips
          breakdown={statusBreakdown}
          activeStatus={filters.status}
          onStatusChange={(status) => setFilters((p) => ({ ...p, status }))}
        />
      ) : null}

      <ArchiveFilterPanel
        filters={filters}
        setFilters={setFilters}
        qDraft={qDraft}
        setQDraft={setQDraft}
        hasActiveFilters={hasActiveFilters}
        yearOptions={yearOptions}
        onReset={handleReset}
        loadedCount={items.length}
        total={total}
      />

      {/* Bulk actions bar (visible once rows are selected) */}
      {selectedIds.size > 0 ? (
        <ArchiveBulkBar
          selectedCount={selectedIds.size}
          selectedPaidCount={selectedPaidCount}
          canDelete={isOwner}
          onExport={() => setExportBuilderOpen(true)}
          onDelete={() => setBulkDeleteOpen(true)}
          onClear={() => setSelectedIds(new Set())}
        />
      ) : null}

      {/* Table / Cards */}
      <TableCard
        title={t("payrollArch.thEmployee")}
        count={total}
      >
        {loading ? (
          <div className="space-y-3 p-4 sm:p-6" role="status" aria-busy="true" aria-live="polite">
            <span className="sr-only">{t("payrollArch.loading")}</span>
            <SkeletonCard variant="stats" />
            <SkeletonCard variant="stats" />
            <SkeletonCard variant="stats" />
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <ArchiveDesktopTable
              items={sortedItems}
              virtualized={virtualized}
              selectedIds={selectedIds}
              allLoadedSelected={allLoadedSelected}
              hasActiveFilters={hasActiveFilters}
              isOwner={isOwner}
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={toggleSort}
              onToggleSelect={toggleSelect}
              onToggleSelectAll={toggleSelectAllLoaded}
              isRowLocked={isRowLocked}
              onOpenDetail={(item) => { setDetailItem(item); setDetailOpen(true); }}
              onDelete={setDeleteId}
              onReset={handleReset}
            />

            {/* Mobile cards */}
            <ArchiveMobileCards
              items={sortedItems}
              virtualized={virtualized}
              selectedIds={selectedIds}
              onToggleSelect={toggleSelect}
              isRowLocked={isRowLocked}
              onOpenDetail={(item) => { setDetailItem(item); setDetailOpen(true); }}
              onDelete={setDeleteId}
              isOwner={isOwner}
            />

            {/* Keyset paging: windows accumulate behind one button instead of
                numbered pages — no offset scans, no drifting rows. */}
            <ArchivePager
              loaded={items.length}
              total={total}
              hasNextPage={Boolean(archiveQuery.hasNextPage)}
              isFetchingNextPage={archiveQuery.isFetchingNextPage}
              onLoadMore={() => void archiveQuery.fetchNextPage()}
            />
          </>
        )}
      </TableCard>

      {/* Detail Dialog */}
      <ArchiveDetailDialog open={detailOpen} onOpenChange={setDetailOpen} item={detailItem} />
    </ReportShell>
  );
};

export default PayrollArchive;
