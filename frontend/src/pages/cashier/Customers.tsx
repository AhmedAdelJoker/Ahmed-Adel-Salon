import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/context/AuthContext";
import { useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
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
import { customerId } from "@/features/customers/utils/customer";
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
  const isOwner = user?.role === "owner" || user?.role === "admin";
  const isManagerOrOwner =
    isOwner || user?.role === "manager" || user?.role === "accountant";
  // Archiving money-adjacent records is a write: accountant/barber are
  // read-only here (the bulk/archive endpoint enforces the same gate).
  const canWrite = ["cashier", "manager", "owner", "admin"].includes(
    user?.role ?? "",
  );
  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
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

  const isFiltering = searchTerm.trim() !== "" || activeFilter !== "الكل";

  const toggleSelect = (id: number | string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleSelectAll = () => {
    if (selectedIds.size === customers.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(
        new Set<number | string>(
          customers
            .map((c) => customerId(c))
            .filter((id): id is number => id != null),
        ),
      );
    }
  };
  const isAllSelected = customers.length > 0 && selectedIds.size === customers.length;
  const isSomeSelected = selectedIds.size > 0;

  const handleBulkDelete = () => setBulkConfirmOpen(true);

  const confirmBulkArchive = async () => {
    setBulkBusy(true);
    try {
      const archived = await bulkArchiveCustomers([...selectedIds]);
      if (archived.length > 0) setSelectedIds(new Set());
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

        {canWrite && isSomeSelected && (
          <div className="sticky bottom-4 z-30 p-4 bg-sunken border border-line/40 rounded-xl flex items-center justify-between shadow-lg">
            <span className="font-bold text-content">
              {t("bulk.selected", { count: selectedIds.size })}
            </span>
            <div className="flex items-center gap-2">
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
            if (typeof payload.segment === "string") setActiveFilter(payload.segment);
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
            isOwner={isOwner}
            onOpenDetails={openDetails}
            onNavigate={(id) => navigate(`/customers/${id}`)}
            onDelete={(customer) => setDeleteTarget(customer)}
            emptyTitle={emptyTitle}
            emptyHint={emptyHint}
            showClearFilter={isFiltering}
            onClearFilter={() => {
              setSearchTerm("");
              setActiveFilter("الكل");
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
            isOwner={isOwner}
            onOpenDetails={openDetails}
            onDelete={(customer) => setDeleteTarget(customer)}
            emptyTitle={emptyTitle}
            emptyHint={emptyHint}
            showClearFilter={isFiltering}
            onClearFilter={() => {
              setSearchTerm("");
              setActiveFilter("الكل");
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
              disabled={bulkBusy}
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
