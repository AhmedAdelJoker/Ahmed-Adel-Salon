import { EmptyState } from "@/components/shared/EmptyState";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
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
} from "lucide-react";
import { Button } from "@/components/ui/button";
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

const CustomerArchive = () => {
  const { t } = useTranslation("owner");
  const { t: tCustomers } = useTranslation("customers");
  const navigate = useNavigate();
  const { user } = useAuth();
  const role = user?.role ?? "";
  // The archive read endpoint admits owner/admin/manager/accountant; the
  // destructive actions are narrower still. Buttons follow the API gates
  // instead of showing every action to every viewer and letting it 403.
  const canRestoreSingle = ["owner", "admin"].includes(role);
  const canBulkRestore = ["owner", "admin", "manager", "cashier"].includes(role);
  const canPermanentDelete = ["owner", "admin"].includes(role);

  const [searchParams, setSearchParams] = useSearchParams();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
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
  const [totalCount, setTotalCount] = useState(0);

  const [confirmTarget, setConfirmTarget] = useState<Customer | null>(null);
  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<Customer | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(new Set());

  const fetchArchive = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get("/customers/archive", {
        params: {
          q: debouncedSearch.trim() || undefined,
          limit: ARCHIVE_PAGE_SIZE,
          offset: (currentPage - 1) * ARCHIVE_PAGE_SIZE,
        },
      });
      const data = normalizeListResponse(res);
      const items = data.items || data;
      setCustomers(items);
      const rawTotal =
        res?.headers?.["x-total-count"] ?? res?.headers?.["X-Total-Count"];
      const parsed = Number(rawTotal);
      setTotalCount(
        Number.isFinite(parsed) && parsed >= 0 ? parsed : items.length,
      );
    } catch (err) {
      toast.error(t("custArch.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, currentPage, t]);

  useEffect(() => {
    void fetchArchive();
  }, [fetchArchive]);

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
      if (currentPage > 1 && customers.length === 1) {
        setCurrentPage((page) => page - 1);
      } else {
        fetchArchive();
      }
    } catch (err) {
      toast.error(t("custArch.restoreFailed"));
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
      if (currentPage > 1 && customers.length === 1) {
        setCurrentPage((page) => page - 1);
      } else {
        fetchArchive();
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
      if (currentPage > 1 && selectedIds.size >= customers.length) {
        setCurrentPage((page) => page - 1);
      } else {
        fetchArchive();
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
      if (currentPage > 1 && selectedIds.size >= customers.length) {
        setCurrentPage((page) => page - 1);
      } else {
        fetchArchive();
      }
    } catch (error) {

      const msg = (error as any)?.response?.data?.detail || t("custArch.bulkDeleteFailed");
      toast.error(msg, { duration: 5000 });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleExport = async () => {
    if (isExporting) return;
    try {
      setIsExporting(true);
      const filename = `customers_archive_${new Date().toISOString().split("T")[0]}`;
      // Dedicated archive export: the active-customers export hard-filters
      // `is_deleted == False`, so it never contained what this button promises.
      await exportService.downloadExcel(
        "/exports/customers/archive/excel",
        filename,
        { q: debouncedSearch.trim() || undefined },
      );
    } catch (err) {
      toast.error(t("custArch.exportFailed"));
    } finally {
      setIsExporting(false);
    }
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
          value={totalCount}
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
                  {customer.deleted_by && (
                    <div className="flex items-center gap-2 text-xs font-bold text-content-secondary">
                      <User size={13} className="shrink-0" />
                      <span className="truncate">
                        {tCustomers("details.deletedBy")}:{" "}
                        {customer.deleted_by.full_name || customer.deleted_by.username}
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
