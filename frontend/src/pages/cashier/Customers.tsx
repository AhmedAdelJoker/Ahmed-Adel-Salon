import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/context/AuthContext";
import { useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import InlineNotice from "@/components/shared/InlineNotice";

import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { PageShell } from "@/components/shared/PageShell";
import { PageHeader } from "@/components/shared/PremiumUI";
import { LoadingState } from "@/components/shared";
import {
  useCustomersList,
  useCustomerDialogs,
  CustomerHeader,
  CustomerKpis,
  DuplicatesAlert,
  MergeCustomersDialog,
  CustomerScopeTabs,
  CustomerToolbar,
  CustomerTable,
  CustomerCards,
  CustomerPagination,
  CustomerDetailsDialog,
  CustomerFormDialog,
  CustomerDeleteDialog,
} from "@/features/customers";
import { normalizeCustomerSegment } from "@/features/customers/constants";
import { customerId } from "@/features/customers/utils/customer";
import { hasRoleAccess } from "@/lib/access/roles";
import { SavedViewsMenu } from "@/features/operational-reports";

export default function Customers() {
  return (
    <ErrorBoundary>
      <CustomersInner />
    </ErrorBoundary>
  );
}

function CustomersInner() {
  const { t } = useTranslation("customers");
  const navigate = useNavigate();
  const { user } = useAuth();
  // One normalization path (roles.ts): raw `user.role === "owner"` comparisons
  // missed uppercase/alias roles like SUPER_ADMIN even though the router
  // admitted them (CUST-17).
  const isOwner = hasRoleAccess(user, ["OWNER", "ADMIN"]);
  const isManagerOrOwner = hasRoleAccess(user, [
    "OWNER",
    "ADMIN",
    "MANAGER",
    "ACCOUNTANT",
  ]);
  // Archiving/restoring customer records is a management action: the single,
  // bulk and restore endpoints all require owner/admin/manager.
  const canArchive = hasRoleAccess(user, ["OWNER", "ADMIN", "MANAGER"]);
  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkReason, setBulkReason] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<number | string>>(new Set());
  const {
    searchTerm,
    setSearchTerm,
    activeFilter,
    setActiveFilter,
    viewMode,
    setViewMode,
    customers,
    loading,
    currentPage,
    setCurrentPage,
    totalPages,
    totalCount,
    sortKey,
    sortDir,
    changeSort,
    stats,
    refreshAll,
    removeCustomer,
    handleExport,
    statsError,
    listError,
    fetchCustomers,
  } = useCustomersList();
  const {
    selectedCustomer,
    isDetailsOpen,
    setIsDetailsOpen,
    setIsCustomerFormOpen,
    deleteTarget,
    setDeleteTarget,
    isCustomerFormOpen,
    isSavingCustomer,
    editingCustomer,
    customerForm,
    setCustomerForm,
    openDetails,
    closeCustomerForm,
    openCreateCustomer,
    openEditCustomer,
    handleCustomerFormSubmit,
    handleDelete,
    bulkArchiveCustomers,
  } = useCustomerDialogs(refreshAll, removeCustomer);

  const location = useLocation();
  const consumedCreateHandoff = useRef(false);
  useEffect(() => {
    if (consumedCreateHandoff.current) return;
    if ((location.state as any)?.openCreate) {
      consumedCreateHandoff.current = true;
      openCreateCustomer();
      navigate(location.pathname + location.search, {
        replace: true,
        state: null,
      });
    }
  }, [location.state, location.pathname, location.search, openCreateCustomer, navigate]);

  // "/" focuses the search box and "n" opens the create dialog: the hints
  // already existed in i18n (shortcuts.*) with no handler behind them
  // (CUST-31). Ignored while typing or while another dialog owns focus.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        isCustomerFormOpen ||
        isDetailsOpen ||
        isMergeOpen ||
        bulkConfirmOpen ||
        deleteTarget
      ) {
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("customers-search")?.focus();
      } else if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        openCreateCustomer();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    isCustomerFormOpen,
    isDetailsOpen,
    isMergeOpen,
    bulkConfirmOpen,
    deleteTarget,
    openCreateCustomer,
  ]);

  const isFiltering = searchTerm.trim() !== "" || activeFilter !== "all";

  // Selection is page-scoped by construction: changing the page, the filter
  // or the search clears it, so a hidden row from a previous page can never be
  // archived by accident (CUST-18).
  useEffect(() => {
    setSelectedIds(new Set());
  }, [currentPage, activeFilter, searchTerm]);

  const visibleIds = customers
    .map((c) => customerId(c))
    .filter((id): id is number => id != null);

  const toggleSelect = (id: number | string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (visibleIds.length > 0 && visibleIds.every((id) => next.has(id))) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };
  // Derived from the actual visible ids, not from set size: with a selection
  // carried over from another page, `size === customers.length` used to claim
  // "all selected" while none of the visible rows was.
  const isAllSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const isSomeSelected = selectedIds.size > 0;

  const handleBulkDelete = () => setBulkConfirmOpen(true);

  const confirmBulkArchive = async () => {
    if (bulkReason.trim().length < 3) return;
    setBulkBusy(true);
    try {
      const archived = await bulkArchiveCustomers([...selectedIds], bulkReason.trim());
      if (archived.length > 0) setSelectedIds(new Set());
      setBulkReason("");
    } finally {
      setBulkBusy(false);
      setBulkConfirmOpen(false);
    }
  };

  const emptyTitle =
    stats.total === 0 ? t("empty.noCustomers") : t("empty.noResults");
  const emptyHint =
    stats.total === 0
      ? t("empty.noCustomersHint")
      : t("empty.noResultsHint");

  if (loading && customers.length === 0) {
    return (
      <PageShell>
        <PageHeader
          title={t("page.title")}
          subtitle={t("page.subtitle")}
        />
        <LoadingState variant="page" label={t("page.loading")} />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <CustomerHeader
        isManagerOrOwner={isManagerOrOwner}
        canImport={isManagerOrOwner}
        canExport={isManagerOrOwner}
        onExport={handleExport}
        onArchive={() => navigate("/owner/customers/archive")}
        onCreate={openCreateCustomer}
        onImported={refreshAll}
      />

        {canArchive && isSomeSelected && (
          <div className="sticky bottom-4 z-30 p-4 bg-sunken border border-line/40 rounded-xl flex items-center justify-between shadow-lg">
            <span className="font-bold text-content">
              {t("bulk.selected", { count: selectedIds.size })}
              <span className="ms-2 text-[10px] font-bold text-content-secondary">
                {t("bulk.pageScope")}
              </span>
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedIds(new Set())}
                className="h-8 text-xs"
              >
                {t("bulk.clear")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={toggleSelectAll}
                className="h-8 text-xs"
              >
                {isAllSelected ? t("bulk.selectNone") : t("bulk.selectAll")}
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleBulkDelete}
                className="h-8 text-xs"
                aria-label={t("bulk.deleteSelected")}
              >
                {t("bulk.delete")}
              </Button>
            </div>
          </div>
        )}
        {statsError && !loading && (
          <InlineNotice tone="warning">{statsError}</InlineNotice>
        )}
        {listError && !loading && (
          <InlineNotice tone="error">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>{listError}</span>
              <Button
                variant="outline"
                size="sm"
                className="h-8 shrink-0"
                onClick={() => void fetchCustomers()}
              >
                {t("toasts.retry")}
              </Button>
            </span>
          </InlineNotice>
        )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <CustomerScopeTabs scope="active" />
        <SavedViewsMenu
          kind="customers"
          current={{
            q: searchTerm,
            segment: activeFilter,
            page: currentPage,
            viewMode,
          }}
          onApply={(payload) => {
            if (typeof payload.q === "string") setSearchTerm(payload.q);
            // Saved views created before the stable enum stored the Arabic
            // label; normalize so old views keep filtering as intended.
            if (typeof payload.segment === "string")
              setActiveFilter(normalizeCustomerSegment(payload.segment));
            if (payload.viewMode === "table" || payload.viewMode === "cards")
              setViewMode(payload.viewMode);
            if (typeof payload.page === "number" && payload.page > 0)
              setCurrentPage(payload.page);
          }}
        />
      </div>

      <CustomerKpis stats={stats} />

      <DuplicatesAlert
        groupCount={stats.duplicate_group_count}
        customerCount={stats.duplicate_customer_count}
        truncated={stats.duplicates_truncated}
        onMerge={isOwner ? () => setIsMergeOpen(true) : undefined}
      />

      <CustomerToolbar
        activeFilter={activeFilter}
        onFilter={setActiveFilter}
        searchTerm={searchTerm}
        onSearch={setSearchTerm}
        viewMode={viewMode}
        onViewMode={setViewMode}
        loading={loading}
        counts={{
          total: stats.total,
          vip_count: stats.vip_count,
          regular_count: stats.regular_count,
          new_count: stats.new_count,
        }}
      />

      <Card className="overflow-hidden border-none bg-transparent shadow-none lg:border lg:bg-raised lg:shadow-sm">
        {/* Table View */}
        {viewMode === "table" && (
          <CustomerTable
            rows={customers}
            loading={loading}
            canArchive={canArchive}
            onOpenDetails={openDetails}
            onNavigate={(id) => navigate(`/customers/${id}`)}
            onDelete={(customer) => setDeleteTarget(customer)}
            emptyTitle={emptyTitle}
            emptyHint={emptyHint}
            showClearFilter={isFiltering}
            onClearFilter={() => {
              setSearchTerm("");
              setActiveFilter("all");
            }}
            selectedIds={selectedIds}
            onSelect={toggleSelect}
            onSelectAll={toggleSelectAll}
            isAllSelected={isAllSelected}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={changeSort}
          />
        )}

        {/* Card View */}
        {viewMode === "cards" && (
          <CustomerCards
            rows={customers}
            loading={loading}
            canArchive={canArchive}
            onOpenDetails={openDetails}
            onDelete={(customer) => setDeleteTarget(customer)}
            emptyTitle={emptyTitle}
            emptyHint={emptyHint}
            showClearFilter={isFiltering}
            onClearFilter={() => {
              setSearchTerm("");
              setActiveFilter("all");
            }}
            selectedIds={selectedIds}
            onSelect={toggleSelect}
          />
        )}
        {totalPages > 1 ? (
          <CustomerPagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalCount={totalCount}
            filteredCount={customers.length}
            onPage={setCurrentPage}
          />
        ) : null}
      </Card>

      <CustomerDetailsDialog
        open={isDetailsOpen}
        onOpenChange={setIsDetailsOpen}
        customer={selectedCustomer}
        loading={false}
        onEdit={() => selectedCustomer && openEditCustomer(selectedCustomer)}
        onClose={() => setIsDetailsOpen(false)}
      />

      <CustomerFormDialog
        open={isCustomerFormOpen}
        onOpenChange={setIsCustomerFormOpen}
        editing={editingCustomer}
        form={customerForm}
        setForm={setCustomerForm}
        loading={loading}
        isSaving={isSavingCustomer}
        onSubmit={handleCustomerFormSubmit}
        onClose={closeCustomerForm}
      />

      <CustomerDeleteDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        customer={deleteTarget}
        loading={loading}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />

      <MergeCustomersDialog
        open={isMergeOpen}
        onOpenChange={setIsMergeOpen}
        onMerged={refreshAll}
      />

      <Dialog open={bulkConfirmOpen} onOpenChange={(open) => !open && !bulkBusy && setBulkConfirmOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("bulk.dialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("bulk.deleteConfirm", { count: selectedIds.size })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="bulk-archive-reason" className="block text-sm font-bold text-content">
              {t("bulk.reasonLabel")}
            </label>
            <Input
              id="bulk-archive-reason"
              value={bulkReason}
              onChange={(event) => setBulkReason(event.target.value)}
              placeholder={t("bulk.reasonPlaceholder")}
              maxLength={500}
              disabled={bulkBusy}
            />
            <p className="text-[11px] font-bold text-content-secondary">
              {t("bulk.reasonHint")}
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={bulkBusy}
              onClick={() => setBulkConfirmOpen(false)}
            >
              {t("delete.cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={bulkBusy || bulkReason.trim().length < 3}
              onClick={confirmBulkArchive}
              aria-label={t("bulk.deleteSelected")}
            >
              {t("bulk.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
