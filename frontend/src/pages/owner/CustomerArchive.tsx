import { EmptyState } from "@/components/shared/EmptyState";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Search,
  UserX,
  RotateCcw,
  Trash2,
  Phone,
  Mail,
  Calendar,
  ShieldCheck,
  Download,
  FileText,
  User,
  X,
  Check,
  ChevronRight,
  Eye,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import type { Customer } from "@/features/customers/types";
import {
  CustomerDetailsDialog,
  CustomerPagination,
  CustomerScopeTabs,
  getTierInfo,
} from "@/features/customers";
import { SavedViewsMenu } from "@/features/operational-reports";
import { exportService } from "@/services/exportService";
import { cn, formatDateTime } from "@/lib/core/utils";
import { roleTranslationKey, hasRoleAccess } from "@/lib/access/roles";
import api from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { PageHeader, SkeletonCard } from "@/components/shared/PremiumUI";
import { PageShell } from "@/components/shared/PageShell";
import { StatCard } from "@/components/shared/DisplayComponents";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/AuthContext";

const ARCHIVE_PAGE_SIZE = 12;

/**
 * F-03: the column keys `/exports/customers/archive/excel` accepts in its
 * optional `columns` param (comma-separated), in the backend's default order.
 * Absent/empty `columns` = all 12 columns, so the one-click export keeps
 * sending no param at all; unknown keys are ignored server-side.
 */
const EXPORT_COLUMNS = [
  "id",
  "name",
  "phone",
  "second_phone",
  "email",
  "loyalty_tier",
  "loyalty_points",
  "visits_count",
  "total_spent",
  "archived_at",
  "archive_reason",
  "deleted_by",
] as const;

type ExportColumnKey = (typeof EXPORT_COLUMNS)[number];

const EXPORT_COLUMN_LABEL_KEYS: Record<ExportColumnKey, string> = {
  id: "custArch.exportCol.id",
  name: "custArch.exportCol.name",
  phone: "custArch.exportCol.phone",
  second_phone: "custArch.exportCol.secondPhone",
  email: "custArch.exportCol.email",
  loyalty_tier: "custArch.exportCol.loyaltyTier",
  loyalty_points: "custArch.exportCol.loyaltyPoints",
  visits_count: "custArch.exportCol.visitsCount",
  total_spent: "custArch.exportCol.totalSpent",
  archived_at: "custArch.exportCol.archivedAt",
  archive_reason: "custArch.exportCol.archiveReason",
  deleted_by: "custArch.exportCol.deletedBy",
};

const CustomerArchive = () => {
  const { t } = useTranslation("owner");
  const { t: tCustomers } = useTranslation("customers");
  // Role labels live in `common` (roleTranslationKey → role.owner etc.),
  // exactly like the Header/Sidebar chrome, so the deleted-by row reuses the
  // same translations instead of carrying its own role map.
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const { user } = useAuth();
  // The archive read endpoint admits owner/admin/manager/accountant; the
  // destructive actions are narrower still. Buttons follow the API gates
  // instead of showing every action to every viewer and letting it 403.
  //
  // Restore + bulk-restore are gated by `require_archive_manager`
  // (owner/admin/manager) on the backend, so the UI must admit manager too —
  // it used to hide restore from managers (who the API allows) while showing
  // bulk-restore to cashiers (whom the API rejects with 403). Permanent delete
  // is `require_owner` (owner/admin) and stays as-is.
  //
  // Role checks go through roles.ts so alias/uppercase roles are normalized
  // (CUST-17).
  const canRestoreSingle = hasRoleAccess(user, ["OWNER", "ADMIN", "MANAGER"]);
  const canBulkRestore = hasRoleAccess(user, ["OWNER", "ADMIN", "MANAGER"]);
  const canPermanentDelete = hasRoleAccess(user, ["OWNER", "ADMIN"]);

  const queryClient = useQueryClient();

  const [searchParams, setSearchParams] = useSearchParams();
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  // F-03 export column picker: open state + selected keys (all 12 checked by
  // default, which keeps the export request identical to the one-click path).
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [selectedExportColumns, setSelectedExportColumns] = useState<
    ReadonlySet<ExportColumnKey>
  >(() => new Set<ExportColumnKey>(EXPORT_COLUMNS));

  const toggleExportColumn = (key: ExportColumnKey) => {
    setSelectedExportColumns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };
  const [searchTerm, setSearchTerm] = useState(
    () => searchParams.get("q") ?? "",
  );
  const [debouncedSearch, setDebouncedSearch] = useState(
    () => searchParams.get("q") ?? "",
  );
  const [currentPage, setCurrentPage] = useState(() => {
    const page = Number(searchParams.get("page"));
    return Number.isInteger(page) && page > 0 ? page : 1;
  });

  const [confirmTarget, setConfirmTarget] = useState<Customer | null>(null);
  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<Customer | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(new Set());

  // The archive list via React Query (CA-06): the hand-rolled fetchArchive +
  // effect refired on every StrictMode remount, and the useCallback closed
  // over `t`, so a language switch re-fired the request too. useQuery
  // dedupes: identical keys share one in-flight request and cached data
  // serves remounts. Search is server-side (400ms debounce below), so the
  // key carries debouncedSearch + currentPage.
  const listQuery = useQuery({
    queryKey: ["customers", "archive", "list", debouncedSearch, currentPage],
    queryFn: async () => {
      const res = await api.get("/customers/archive", {
        params: {
          q: debouncedSearch.trim() || undefined,
          limit: ARCHIVE_PAGE_SIZE,
          offset: (currentPage - 1) * ARCHIVE_PAGE_SIZE,
        },
      });
      const data = normalizeListResponse<Customer>(res);
      const items = data.items;
      const rawTotal =
        res?.headers?.["x-total-count"] ?? res?.headers?.["X-Total-Count"];
      const parsed = Number(rawTotal);
      return {
        items,
        total: Number.isFinite(parsed) && parsed >= 0 ? parsed : items.length,
      };
    },
  });

  // The stable (unfiltered) archive total for the "إجمالي الأرشيف" stat card,
  // refreshed after any mutation that changes the archive size (restore /
  // permanent delete). `totalCount` below is the SERVER total for the
  // *current search*, so re-using it for "total archive" made both cards show
  // the same (filtered) number while searching. This one-shot count
  // (limit=1, no q) keeps "total" stable and honest (CA-04). Non-critical on
  // failure: React Query retains the previous value for the card.
  const totalQuery = useQuery({
    queryKey: ["customers", "archive", "total"],
    queryFn: async () => {
      const res = await api.get("/customers/archive", {
        params: { limit: 1, offset: 0 },
      });
      const rawTotal =
        res?.headers?.["x-total-count"] ?? res?.headers?.["X-Total-Count"];
      const parsed = Number(rawTotal);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    },
    staleTime: 30_000,
  });

  const customers = listQuery.data?.items ?? [];
  const totalCount = listQuery.data?.total ?? 0;
  // `isFetching` matches the old loading flag: skeletons show on first load
  // AND while paging/searching, not only on the very first fetch.
  const loading = listQuery.isFetching;
  const archiveTotal = totalQuery.data ?? 0;

  // The old catch toasted once per failed fetch; keep that, but fire once per
  // failure (isError flips true only after React Query's retries exhaust) so
  // re-renders never spam the toast.
  const listErrored = listQuery.isError;
  useEffect(() => {
    if (listErrored) {
      toast.error(t("custArch.loadFailed"));
    }
  }, [listErrored, t]);

  // Search runs on the server; debounce so every keystroke is not a request.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm), 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Keep q/page in the URL so back/forward and shared links reproduce the view.
  useEffect(() => {
    const next = new URLSearchParams();
    if (debouncedSearch.trim()) next.set("q", debouncedSearch.trim());
    if (currentPage > 1) next.set("page", String(currentPage));
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [debouncedSearch, currentPage, searchParams, setSearchParams]);

  const totalPages = Math.max(1, Math.ceil(totalCount / ARCHIVE_PAGE_SIZE));

  const handleRestore = async () => {
    if (!confirmTarget) return;
    try {
      setIsActionLoading(true);
      await api.post(`/customers/${confirmTarget.customer_id}/restore`);
      toast.success(t("custArch.restoreSuccess"));
      setConfirmTarget(null);
      setConfirmAction(null);
      // One prefix sweep refreshes both the list and the unfiltered total
      // (CA-06); the page adjustment below still applies when the last row
      // of a page is removed.
      void queryClient.invalidateQueries({ queryKey: ["customers", "archive"] });
      if (currentPage > 1 && customers.length === 1) {
        setCurrentPage((page) => page - 1);
      }
    } catch (err) {
      // Surface the backend reason (e.g. the 409 phone-conflict message) instead
      // of a generic failure — the other action paths already do (CA-05).
      const msg = (err as any)?.response?.data?.detail || t("custArch.restoreFailed");
      toast.error(msg, { duration: 5000 });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handlePermanentDelete = async () => {
    if (!confirmTarget) return;
    try {
      setIsActionLoading(true);
      await api.delete(`/customers/${confirmTarget.customer_id}/permanent`);
      toast.success(t("custArch.deleteSuccess"));
      setConfirmTarget(null);
      setConfirmAction(null);
      void queryClient.invalidateQueries({ queryKey: ["customers", "archive"] });
      if (currentPage > 1 && customers.length === 1) {
        setCurrentPage((page) => page - 1);
      }
    } catch (error) {

      const msg = (error as any)?.response?.data?.detail || t("custArch.deleteFailed");
      toast.error(msg, { duration: 5000 });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleBulkRestore = async () => {
    if (selectedIds.size === 0) return;
    try {
      setIsActionLoading(true);
      // The endpoint returns the restored list (no 207 partial state), so the
      // old multi-status branch was unreachable.
      await api.post("/customers/bulk/restore", {
        customer_ids: Array.from(selectedIds),
      });
      toast.success(t("custArch.bulkRestoreSuccess", { count: selectedIds.size }));
      setSelectedIds(new Set());
      void queryClient.invalidateQueries({ queryKey: ["customers", "archive"] });
      if (currentPage > 1 && selectedIds.size >= customers.length) {
        setCurrentPage((page) => page - 1);
      }
    } catch (err) {
      const msg = (err as any)?.response?.data?.detail || t("custArch.bulkRestoreFailed");
      toast.error(msg, { duration: 5000 });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleBulkPermanentDelete = async () => {
    if (selectedIds.size === 0) return;
    try {
      setIsActionLoading(true);
      const res = await api.delete("/customers/bulk/permanent", {
        data: { customer_ids: Array.from(selectedIds) },
      });
      // 207 Multi-Status: some deleted, some blocked (related records)
      if (res.status === 207 && res.data) {
        const { deleted, blocked, detail } = res.data;
        toast.success(
          t("custArch.bulkDeletePartial", {
            deleted: deleted?.length || 0,
            failed: blocked?.length || 0,
          }),
          { duration: 5000 },
        );
        if (detail) console.warn("Bulk delete partial:", detail);
      } else {
        toast.success(t("custArch.bulkDeleteSuccess", { count: selectedIds.size }));
      }
      setSelectedIds(new Set());
      void queryClient.invalidateQueries({ queryKey: ["customers", "archive"] });
      if (currentPage > 1 && selectedIds.size >= customers.length) {
        setCurrentPage((page) => page - 1);
      }
    } catch (error) {

      const msg = (error as any)?.response?.data?.detail || t("custArch.bulkDeleteFailed");
      toast.error(msg, { duration: 5000 });
    } finally {
      setIsActionLoading(false);
    }
  };

  // Shared by the one-click export (no `columns` param — byte-identical to
  // the original request) and the F-03 column picker. `columns` is sent only
  // when it actually narrows the default set: an all-selected picker keeps
  // the original param shape, and an empty selection is never sent (the
  // backend would silently fall back to every column).
  const runArchiveExport = async (columns?: readonly ExportColumnKey[]) => {
    if (isExporting) return;
    try {
      setIsExporting(true);
      const filename = `customers_archive_${new Date().toISOString().split("T")[0]}`;
      // Dedicated archive export: the active-customers export hard-filters
      // `is_deleted == False`, so it never contained what this button promises.
      const params: Record<string, unknown> = {
        q: debouncedSearch.trim() || undefined,
      };
      if (
        columns &&
        columns.length > 0 &&
        columns.length < EXPORT_COLUMNS.length
      ) {
        params.columns = columns.join(",");
      }
      await exportService.downloadExcel(
        "/exports/customers/archive/excel",
        filename,
        params,
      );
    } catch (err) {
      toast.error(t("custArch.exportFailed"));
    } finally {
      setIsExporting(false);
    }
  };

  const handleExport = () => {
    void runArchiveExport();
  };

  const handleExportSelectedColumns = () => {
    // Preserve the backend's default order, not click order.
    const selected = EXPORT_COLUMNS.filter((key) =>
      selectedExportColumns.has(key),
    );
    // Zero selected disables the button; this guard keeps the contract even
    // if that disabled state is ever bypassed.
    if (selected.length === 0) return;
    setColumnsOpen(false);
    void runArchiveExport(selected);
  };

  const openConfirm = (customer: Customer, action: string) => {
    setConfirmTarget(customer);
    setConfirmAction(action);
  };

  const closeSingleConfirm = () => {
    setConfirmTarget(null);
    setConfirmAction(null);
  };

  const toggleSelect = (customerId: string | number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(customerId)) {
        next.delete(customerId);
      } else {
        next.add(customerId);
      }
      return next;
    });
  };

  // The server already applied the search; this page is exactly that page.
  const allVisibleSelected =
    customers.length > 0 &&
    customers.every((c) => selectedIds.has(c.customer_id));

  const toggleSelectVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        customers.forEach((c) => next.delete(c.customer_id));
      } else {
        customers.forEach((c) => next.add(c.customer_id));
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    setCurrentPage(1);
    // Selections belong to the previous filter/page — reset to avoid acting
    // on rows that are no longer visible.
    setSelectedIds(new Set());
  };

  const changePage = (page: number) => {
    setCurrentPage(page);
    setSelectedIds(new Set());
  };

  const isSearching = debouncedSearch.trim() !== "";

  return (
    <PageShell>
      <ConfirmDialog
        open={!!confirmTarget && confirmAction === "restore"}
        onOpenChange={(open) => {
          if (!open) closeSingleConfirm();
        }}
        title={t("custArch.restoreSingleTitle")}
        description={t("custArch.restoreSingleDesc")}
        onConfirm={handleRestore}
        loading={isActionLoading}
        confirmText={t("custArch.restoreSingleConfirm")}
      />

      <ConfirmDialog
        open={!!confirmTarget && confirmAction === "permanent_delete"}
        onOpenChange={(open) => {
          if (!open) closeSingleConfirm();
        }}
        title={t("custArch.deleteSingleTitle")}
        description={t("custArch.deleteSingleDesc", { firstName: confirmTarget?.first_name || "", lastName: confirmTarget?.last_name || "" })}
        onConfirm={handlePermanentDelete}
        loading={isActionLoading}
        confirmText={t("custArch.deleteSingleConfirm")}
        variant="danger"
      />

      <ConfirmDialog
        open={confirmAction === "bulk_restore"}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
        title={t("custArch.restoreBulkTitle")}
        description={t("custArch.restoreBulkDesc", { count: selectedIds.size })}
        onConfirm={handleBulkRestore}
        loading={isActionLoading}
        confirmText={t("custArch.restoreBulkConfirm")}
      />

      <ConfirmDialog
        open={confirmAction === "bulk_permanent_delete"}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
        title={t("custArch.deleteBulkTitle")}
        description={t("custArch.deleteBulkDesc", { count: selectedIds.size })}
        onConfirm={handleBulkPermanentDelete}
        loading={isActionLoading}
        confirmText={t("custArch.deleteBulkConfirm")}
        variant="danger"
      />

      <CustomerDetailsDialog
        open={!!detailsTarget}
        onOpenChange={(open) => {
          if (!open) setDetailsTarget(null);
        }}
        customer={detailsTarget}
        loading={isActionLoading}
        onClose={() => setDetailsTarget(null)}
        archived
        onRestore={
          canRestoreSingle
            ? () => {
                if (!detailsTarget) return;
                openConfirm(detailsTarget, "restore");
                setDetailsTarget(null);
              }
            : undefined
        }
      />

      <PageHeader
        title={t("custArch.title")}
        subtitle={t("custArch.subtitle")}
        badge={t("custArch.badge")}
        icon={Archive}
        actions={
          <>
            <Badge className="shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-black tabular-nums">
              {totalCount} {t("custArch.statResigned")}
            </Badge>
            <Button
              variant="outline"
              size="icon"
              onClick={() => navigate("/customers")}
              title={t("custArch.backButton")}
              aria-label={t("custArch.backButtonAria")}
              className="h-12 w-12 rounded-2xl border-line/60 bg-sunken text-content-secondary shadow-sm hover:border-accent hover:bg-accent/10 hover:text-accent"
            >
              <ChevronRight size={24} />
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <CustomerScopeTabs scope="archived" />
        <SavedViewsMenu
          kind="customers_archive"
          current={{ q: searchTerm, page: currentPage }}
          onApply={(payload) => {
            if (typeof payload.q === "string") setSearchTerm(payload.q);
            if (typeof payload.page === "number" && payload.page > 0) {
              setCurrentPage(payload.page);
            }
            setSelectedIds(new Set());
          }}
        />
      </div>

      <div data-stats-grid="true">
        <StatCard
          label={t("custArch.statTotal")}
          value={archiveTotal}
          icon={Archive}
          variant="primary"
          hint={t("custArch.statResigned")}
        />
        <StatCard
          label={t("custArch.statSelected")}
          value={selectedIds.size}
          icon={Check}
          variant="warning"
          hint={t("custArch.statSelectedHint")}
        />
        <StatCard
          label={t("custArch.statSearchResults")}
          value={totalCount}
          icon={Search}
          variant="secondary"
          hint={searchTerm.trim() ? t("custArch.statSearchHint", { query: searchTerm.trim() }) : t("custArch.statSearchHintAll")}
        />
      </div>

      {/* Search & Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary/60"
            size={16}
          />
          <Input
            value={searchTerm}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder={t("custArch.searchPlaceholder")}
            aria-label={t("custArch.searchAria")}
            className="h-11 w-full rounded-xl ps-9 text-sm font-bold shadow-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          {/* F-03: choose which columns the archive export carries. The
              one-click export button keeps its original no-`columns` request;
              this picker only narrows it. The Radix popover provides
              outside-click + Esc dismissal and aria-expanded for free. */}
          <Popover open={columnsOpen} onOpenChange={setColumnsOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                disabled={loading || totalCount === 0}
                className="h-11 w-11 rounded-xl border-line/60 bg-sunken text-content-secondary shadow-sm hover:border-accent hover:bg-accent/10 hover:text-accent"
                title={t("custArch.exportColumns")}
                aria-label={t("custArch.exportColumns")}
              >
                <SlidersHorizontal size={16} />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              aria-label={t("custArch.exportColumns")}
              className="w-64 rounded-xl border-line bg-raised p-3 shadow-soft"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-black text-content">
                  {t("custArch.exportColumns")}
                </span>
                <span className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedExportColumns(
                        new Set<ExportColumnKey>(EXPORT_COLUMNS),
                      )
                    }
                    className="rounded-md px-1.5 py-0.5 text-[10px] font-bold text-accent hover:bg-accent/10"
                  >
                    {t("custArch.exportColumnsSelectAll")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedExportColumns(new Set())}
                    className="rounded-md px-1.5 py-0.5 text-[10px] font-bold text-content-secondary hover:bg-sunken"
                  >
                    {t("custArch.exportColumnsClear")}
                  </button>
                </span>
              </div>
              <div
                role="group"
                aria-label={t("custArch.exportColumns")}
                className="max-h-56 space-y-0.5 overflow-y-auto"
              >
                {EXPORT_COLUMNS.map((key) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-xs font-bold text-content-secondary hover:bg-sunken"
                  >
                    <input
                      type="checkbox"
                      checked={selectedExportColumns.has(key)}
                      onChange={() => toggleExportColumn(key)}
                      className="size-3.5 shrink-0 cursor-pointer accent-[var(--accent-600)]"
                    />
                    {t(EXPORT_COLUMN_LABEL_KEYS[key])}
                  </label>
                ))}
              </div>
              <Button
                variant="primary"
                size="sm"
                disabled={selectedExportColumns.size === 0 || isExporting}
                loading={isExporting}
                onClick={handleExportSelectedColumns}
                className="mt-2 h-9 w-full rounded-lg text-[11px] font-black"
              >
                {t("custArch.exportColumnsConfirm")}
              </Button>
            </PopoverContent>
          </Popover>
          <Button
            variant="outline"
            onClick={handleExport}
            loading={isExporting}
            disabled={loading || totalCount === 0}
            className="h-11 gap-1.5 rounded-xl px-4 text-xs font-black"
          >
            <Download size={14} />
            {t("custArch.exportButton")}
          </Button>
        </div>
      </div>

      {/* Select visible / Bulk Actions */}
      {customers.length > 0 && (
        <div className="flex items-center justify-between rounded-xl border border-line bg-raised px-3 py-2 shadow-soft">
          <button
            type="button"
            onClick={toggleSelectVisible}
            aria-pressed={allVisibleSelected}
            className="flex cursor-pointer items-center gap-2 rounded-lg text-xs font-bold text-content-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <span
              className={cn(
                "flex h-5 w-5 items-center justify-center rounded border transition-colors",
                allVisibleSelected
                  ? "border-accent bg-accent"
                  : "border-line hover:border-accent",
              )}
            >
              {allVisibleSelected && <Check size={12} className="text-white" />}
            </span>
            {t("custArch.selectAllVisible")}
          </button>
          {selectedIds.size > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold tabular-nums text-content-secondary">
                {t("custArch.selectedCount", { count: selectedIds.size })}
              </span>
              {canBulkRestore && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 rounded-lg px-2 text-[11px] text-success hover:bg-success-soft"
                  onClick={() => setConfirmAction("bulk_restore")}
                  disabled={isActionLoading}
                >
                  <RotateCcw size={13} className="ms-1" /> {t("custArch.restoreButton")}
                </Button>
              )}
              {canPermanentDelete && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 rounded-lg px-2 text-[11px] text-danger hover:bg-danger-soft"
                  onClick={() => setConfirmAction("bulk_permanent_delete")}
                  disabled={isActionLoading}
                >
                  <Trash2 size={13} className="ms-1" /> {t("custArch.deleteButton")}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={clearSelection}
                title={t("custArch.deselect")}
                aria-label={t("custArch.deselectAria")}
              >
                <X size={12} />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Customer Grid / Loading / Empty */}
      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <SkeletonCard key={i} variant="content" />
          ))}
        </div>
      ) : customers.length === 0 ? (
        <EmptyState
          variant="page"
          icon={Archive}
          title={isSearching ? t("custArch.noResults") : t("custArch.emptyTitle")}
          message={
            isSearching
              ? t("custArch.noResultsHint")
              : t("custArch.emptyMessage")
          }
          action={
            isSearching ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleSearchChange("")}
                className="gap-1.5 rounded-xl text-xs font-black"
              >
                <X size={13} /> {t("custArch.clearSearch")}
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {customers.map((customer) => {
            const isSelected = selectedIds.has(customer.customer_id);
            const tier = getTierInfo(customer.current_tier);
            // F-07: "deleted by" presentation. Every part degrades
            // gracefully: no deleted_at drops the date clause of the tooltip,
            // no role drops the parenthetical, and a missing actor shows
            // "غير مسجل" (mirroring the archive_reason handling) instead of
            // hiding the row.
            const deleterName = customer.deleted_by
              ? customer.deleted_by.full_name ||
                customer.deleted_by.username ||
                null
              : null;
            const deleterRole = customer.deleted_by?.role
              ? tCommon(roleTranslationKey(customer.deleted_by.role))
              : null;
            const deletedByTooltipParts: string[] = [];
            if (customer.deleted_at) {
              deletedByTooltipParts.push(
                t("custArch.deletedByOn", {
                  date: formatDateTime(customer.deleted_at),
                }),
              );
            }
            if (customer.deleted_by) {
              deletedByTooltipParts.push(
                t("custArch.deletedByBy", {
                  name: deleterName || t("custArch.deletedByUnknown"),
                }),
              );
            }
            if (deleterRole) {
              deletedByTooltipParts.push(
                t("custArch.deletedByRole", { role: deleterRole }),
              );
            }
            const deletedByTooltip = deletedByTooltipParts.join(" ");
            return (
              <div
                key={customer.customer_id}
                className={cn(
                  "rounded-2xl border border-line bg-raised p-3 shadow-soft transition-all sm:p-4",
                  isSelected && "border-accent/40 bg-accent-soft/10 ring-2 ring-accent/40",
                )}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => toggleSelect(customer.customer_id)}
                    aria-pressed={isSelected}
                    aria-label={t("custArch.selectForAction", { firstName: customer.first_name || "", lastName: customer.last_name || "" })}
                    title={isSelected ? t("custArch.deselectForAction") : t("custArch.selectForAction", { firstName: customer.first_name || "", lastName: customer.last_name || "" })}
                    className={cn(
                      "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                      isSelected
                        ? "border-accent bg-accent"
                        : "border-line hover:border-accent",
                    )}
                  >
                    {isSelected && (
                      <Check size={12} className="text-white" />
                    )}
                  </button>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-danger-soft sm:h-10 sm:w-10">
                    <UserX size={18} className="text-danger" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3
                      className="truncate text-sm font-black text-content sm:text-base"
                      title={`${customer.first_name} ${customer.last_name}`}
                    >
                      {customer.first_name} {customer.last_name}
                    </h3>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-content-secondary">
                      <Calendar size={13} />
                      <span>{t("custArch.deletedAt", { date: customer.deleted_at ? formatDateTime(customer.deleted_at) : "---" })}</span>
                    </div>
                  </div>
                </div>

                <div className="mt-3 space-y-1.5 rounded-lg bg-sunken p-2 sm:p-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-content-secondary">
                    <Phone size={13} className="shrink-0" />
                    <span dir="ltr" className="truncate">
                      {customer.phone || "---"}
                    </span>
                  </div>
                  {customer.email && (
                    <div className="flex items-center gap-2 text-xs font-bold text-content-secondary">
                      <Mail size={13} className="shrink-0" />
                      <span dir="ltr" className="truncate">
                        {customer.email}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-xs font-bold text-content-secondary">
                    <ShieldCheck size={13} className="shrink-0" />
                    <span>
                      {tCustomers(tier.label)} •{" "}
                      {t("custArch.loyaltyPoints", { points: customer.loyalty_points || 0 })}
                    </span>
                  </div>
                  {customer.archive_reason && (
                    <div className="flex items-start gap-2 text-xs font-bold text-content-secondary">
                      <FileText size={13} className="mt-0.5 shrink-0" />
                      <span className="min-w-0 break-words">{customer.archive_reason}</span>
                    </div>
                  )}
                  {(customer.deleted_by || customer.deleted_at) && (
                    <div
                      className="flex items-center gap-2 text-xs font-bold text-content-secondary"
                      title={deletedByTooltip || undefined}
                    >
                      <User size={13} className="shrink-0" />
                      <span className="truncate">
                        {tCustomers("details.deletedBy")}:{" "}
                        {deleterName || t("custArch.deletedByUnknown")}
                        {deleterRole ? ` (${deleterRole})` : null}
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-3 flex gap-2">
                  {canRestoreSingle && (
                    <Button
                      variant="outline"
                      onClick={() => openConfirm(customer, "restore")}
                      className="h-8 flex-1 rounded-lg border-success/30 text-[11px] font-black text-success hover:bg-success-soft sm:text-xs"
                    >
                      <RotateCcw size={13} className="ms-1" /> {t("custArch.restoreButton")}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => setDetailsTarget(customer)}
                    className="h-8 w-8 shrink-0 rounded-lg text-accent hover:bg-accent/10"
                    title={t("custArch.moreDetails")}
                    aria-label={t("custArch.viewDetails", { firstName: customer.first_name || "", lastName: customer.last_name || "" })}
                  >
                    <Eye size={14} />
                  </Button>
                  {canPermanentDelete && (
                    <Button
                      variant="ghost"
                      onClick={() => openConfirm(customer, "permanent_delete")}
                      className="h-8 w-8 shrink-0 rounded-lg text-danger hover:bg-danger-soft"
                      title={t("custArch.deleteFinal")}
                      aria-label={t("custArch.deleteCustomer", { firstName: customer.first_name || "", lastName: customer.last_name || "" })}
                    >
                      <Trash2 size={13} />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <CustomerPagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalCount={totalCount}
          filteredCount={customers.length}
          onPage={changePage}
        />
      )}
    </PageShell>
  );
};

export default CustomerArchive;
