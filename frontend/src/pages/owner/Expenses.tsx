import { useRef, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/EmptyState";
import { useAuth } from "@/context/AuthContext";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Plus,
  Wallet,
  RefreshCw,
  Save,
  FileText,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Repeat,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { PremiumCard } from "@/components/shared/PremiumUI";
import {
  Pagination,
  createPaginationState,
} from "@/components/shared/Pagination";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "react-i18next";
import { formatCurrency, formatNumber } from "@/lib/core/utils";
import {
  useExpensesData,
  ExpensesPageHeader,
  ExpensesSummaryCards,
  ExpensesAnalytics,
  ExpensesToolbar,
  ExpenseLedger,
  ExpenseFormSections,
  ExpenseDetailsPanel,
  ExpenseApprovalsPanel,
  ExpenseExportDialog,
  RecurringExpensesPanel,
  type ExpenseExportFormat,
} from "@/features/expenses";

const ExpensesPage = () => {
  const { t, i18n } = useTranslation("owner");
  const paginationLocale = (i18n.resolvedLanguage || i18n.language || "ar")
    .toLowerCase()
    .startsWith("en")
    ? "en"
    : "ar";
  const navigate = useNavigate();
  const { user } = useAuth();
  const role = String(user?.role || "").toUpperCase();
  const isOwner = ["OWNER", "ADMIN"].includes(role);
  const canEditExpense = [
    "OWNER",
    "ADMIN",
    "MANAGER",
    "ACCOUNTANT",
    "CASHIER",
  ].includes(role);
  const canReviewEdits = ["OWNER", "ADMIN", "MANAGER"].includes(role);
  const canExport = ["OWNER", "ADMIN", "MANAGER", "ACCOUNTANT"].includes(role);
  const ledgerRef = useRef<HTMLDivElement | null>(null);

  const {
    loading,
    loadError,
    currentPage,
    setCurrentPage,
    totalPages,
    pageSize,
    expenseRows,
    categoryData,
    paymentData,
    pageTotal,
    filteredTotal,
    hasActiveFilters,
    totalCount,
    summary,
    categoryCatalog,
    isModalOpen,
    setIsModalOpen,
    isEditing,
    isSubmitting,
    uploading,
    viewItem,
    isViewOpen,
    setIsViewOpen,
    searchTerm,
    setSearchTerm,
    categoryFilter,
    setCategoryFilter,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    paymentFilter,
    setPaymentFilter,
    statusFilter,
    setStatusFilter,
    createdByFilter,
    setCreatedByFilter,
    creators,
    dateRangeInvalid,
    clearAllFilters,
    applySavedView,
    savedViewPayload,
    selectedExpenseIds,
    setSelectedExpenseIds,
    toggleExpenseSelection,
    clearExpenseSelection,
    bulkBusy,
    bulkDecideExpenses,
    sort,
    setSort,
    quickRange,
    onQuickRange,
    formData,
    setFormData,
    invoiceInputRef,
    fetchData,
    handleSubmit,
    handleEdit,
    handleView,
    handleApprove,
    handleReject,
    handleInvoiceUpload,
    resetForm,
    exportToCSV,
    printStatement,
    printing,
    exportColumns,
    exportColumnsStatus,
    fetchExportColumns,
    editReason,
    setEditReason,
    formErrors,
    editRequests,
    editRequestsError,
    lockedMonths,
    lockedMonthsError,
    reviewBusy,
    decideEditRequest,
    approveMonth,
    reopenMonth,
    periodAnalytics,
    analyticsLoading,
    analyticsMonth,
    setAnalyticsMonth,
  } = useExpensesData(isOwner);

  const [rejectId, setRejectId] = useState<number | string | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<"approve" | "reject" | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  // The active tab lives in the URL (`?tab=…`) so a review link can point
  // straight at الاعتمادات/التحليلات and survives a reload — the same source
  // of truth the filters already use. Tabs the role cannot open fall back
  // to the ledger instead of rendering an empty panel.
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const activeTab =
    requestedTab === "approvals" && canReviewEdits
      ? "approvals"
      : requestedTab === "analytics"
        ? "analytics"
        : requestedTab === "recurring" && canReviewEdits
          ? "recurring"
          : "ledger";
  const setActiveTab = (tab: string) => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (tab === "ledger") next.delete("tab");
        else next.set("tab", tab);
        return next;
      },
      { replace: true },
    );
  };

  const categoryOptions = useMemo(
    () =>
      Object.entries(categoryCatalog).map(([value, labelAr]) => ({
        value,
        labelAr,
      })),
    [categoryCatalog],
  );

  const selectedPendingRows = useMemo(
    () =>
      expenseRows.filter(
        (row) =>
          row.status === "pending_audit" &&
          row.id != null &&
          selectedExpenseIds.includes(String(row.id)),
      ),
    [expenseRows, selectedExpenseIds],
  );
  const selectedPendingIds = selectedPendingRows.map((row) => row.id as number | string);
  const selectedPendingTotal = selectedPendingRows.reduce(
    (sum, row) => sum + Number(row.amount || 0),
    0,
  );

  const handleTogglePageSelection = (checked: boolean, ids: Array<number | string>) => {
    const keys = ids.map(String);
    setSelectedExpenseIds((previous) => {
      if (checked) return Array.from(new Set([...previous, ...keys]));
      return previous.filter((id) => !keys.includes(id));
    });
  };

  const handleExport = async (format: ExpenseExportFormat, columns: string[]) => {
    setExporting(true);
    try {
      return await exportToCSV(format, { columns });
    } finally {
      setExporting(false);
    }
  };

  const scrollToLedger = () => {
    window.requestAnimationFrame(() =>
      ledgerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  const handleReviewPending = () => {
    setStatusFilter("pending_audit");
    setCurrentPage(1);
    setActiveTab("ledger");
    scrollToLedger();
  };

  const handleInspectStatus = (status: string) => {
    setStatusFilter(status);
    setCurrentPage(1);
    setActiveTab("ledger");
    scrollToLedger();
  };

  return (
    <div className="erp-page-container space-y-6 pb-16 lg:pb-10">
      <ExpensesPageHeader
        dateFrom={dateFrom}
        dateTo={dateTo}
        exporting={exporting}
        onAdd={() => {
          resetForm();
          setIsModalOpen(true);
        }}
        onExport={() => {
          setExportOpen(true);
          void fetchExportColumns();
        }}
        canExport={canExport}
        onPrintStatement={printStatement}
        printing={printing}
        onArchive={() => navigate("/expenses/archive")}
        onRefresh={fetchData}
      />

      <ExpensesSummaryCards
        summary={summary}
        summaryAvailable={summary !== null}
        loading={loading}
        hasActiveFilters={hasActiveFilters}
        statusFilter={statusFilter}
        onReviewPending={handleReviewPending}
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList
          aria-label={t("expenses.tabsLabel")}
          className="flex h-auto w-full flex-nowrap justify-start gap-1.5 overflow-x-auto rounded-2xl border border-line bg-raised p-1.5 shadow-soft [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <TabsTrigger
            value="ledger"
            className="min-h-11 gap-2 text-xs font-bold"
          >
            <FileText size={15} /> {t("expenses.ledgerTitle")}
          </TabsTrigger>
          {canReviewEdits && (
            <TabsTrigger
              value="approvals"
              className="min-h-11 gap-2 text-xs font-bold"
            >
              <ClipboardCheck size={15} /> {t("expenses.approvalsTab")}
              {editRequests.length > 0 && (
                <Badge className="rounded-full bg-warning-soft px-2 text-[11px] font-black text-warning-content">
                  {formatNumber(editRequests.length)}
                </Badge>
              )}
            </TabsTrigger>
          )}
          <TabsTrigger
            value="analytics"
            className="min-h-11 gap-2 text-xs font-bold"
          >
            <BarChart3 size={15} /> {t("expenses.analyticsTab")}
          </TabsTrigger>
          {canReviewEdits && (
            <TabsTrigger
              value="recurring"
              className="min-h-11 gap-2 text-xs font-bold"
            >
              <Repeat size={15} /> {t("expenses.recurringTab")}
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="ledger" className="mt-4">
          <div
            ref={ledgerRef}
            id="expenses-ledger"
            className="scroll-mt-24 space-y-5"
          >
            <ExpensesToolbar
              searchTerm={searchTerm}
              setSearchTerm={setSearchTerm}
              categoryFilter={categoryFilter}
              setCategoryFilter={setCategoryFilter}
              paymentFilter={paymentFilter}
              setPaymentFilter={setPaymentFilter}
              statusFilter={statusFilter}
              setStatusFilter={setStatusFilter}
              createdByFilter={createdByFilter}
              setCreatedByFilter={setCreatedByFilter}
              creators={creators}
              clearAllFilters={clearAllFilters}
              dateRangeInvalid={dateRangeInvalid}
              dateFrom={dateFrom}
              setDateFrom={setDateFrom}
              dateTo={dateTo}
              setDateTo={setDateTo}
              sort={sort}
              setSort={setSort}
              setCurrentPage={setCurrentPage}
              hasActiveFilters={hasActiveFilters}
              quickRange={quickRange}
              onQuickRange={onQuickRange}
              totalCount={totalCount}
              filteredTotal={filteredTotal}
              pageTotal={pageTotal}
              expenseRowsCount={expenseRows.length}
              dataAvailable={!loading && !loadError && !dateRangeInvalid}
              categoryOptions={categoryOptions}
              savedViewPayload={savedViewPayload}
              onApplySavedView={applySavedView}
            />

            {isOwner && selectedPendingIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-accent-soft/40 px-4 py-3 shadow-soft">
                <p className="text-xs font-black text-content">
                  {t("expenses.bulkSelectedCount", { count: selectedPendingIds.length })}
                  <span className="ms-2 font-bold tabular-nums text-danger" dir="ltr">
                    {formatCurrency(selectedPendingTotal)}
                  </span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    onClick={() => setBulkConfirm("approve")}
                    disabled={bulkBusy}
                    className="h-11 rounded-xl px-4 text-[11px] font-black shadow-accent"
                  >
                    <CheckCircle2 size={14} className="me-1.5" aria-hidden="true" />
                    {t("expenses.bulkApprove")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setBulkConfirm("reject")}
                    disabled={bulkBusy}
                    className="h-11 rounded-xl border-danger-line px-4 text-[11px] font-black text-danger hover:bg-danger-soft/50"
                  >
                    <XCircle size={14} className="me-1.5" aria-hidden="true" />
                    {t("expenses.bulkReject")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={clearExpenseSelection}
                    disabled={bulkBusy}
                    className="h-11 rounded-xl px-3 text-[11px] font-black text-content-secondary hover:text-content"
                  >
                    <X size={13} className="me-1" aria-hidden="true" />
                    {t("expenses.bulkClearSelection")}
                  </Button>
                </div>
              </div>
            )}

            {loading ? (
              // The ledger keeps its shape while it loads — swapping the table for
              // four stat cards jumped the whole layout on every page turn.
              <div
                aria-busy="true"
                className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft"
              >
                <div className="hidden md:block">
                  <div className="grid grid-cols-6 gap-3 border-b border-line bg-sunken/60 px-4 py-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div
                        key={`h-${i}`}
                        className="h-3 w-full animate-pulse rounded bg-gradient-to-r from-sunken via-line to-sunken bg-[length:200%_100%]"
                      />
                    ))}
                  </div>
                  {Array.from({ length: 8 }).map((_, row) => (
                    <div
                      key={`r-${row}`}
                      className="grid grid-cols-6 gap-3 border-b border-line px-4 py-3.5"
                    >
                      {Array.from({ length: 6 }).map((__, col) => (
                        <div
                          key={`c-${row}-${col}`}
                          className="h-3.5 w-full animate-pulse rounded bg-gradient-to-r from-sunken via-line to-sunken bg-[length:200%_100%]"
                        />
                      ))}
                    </div>
                  ))}
                </div>
                <div className="space-y-2 p-3 md:hidden">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div
                      key={`m-${i}`}
                      className="space-y-2 rounded-xl border border-line bg-sunken/40 p-3"
                    >
                      <div className="h-3 w-2/3 animate-pulse rounded bg-gradient-to-r from-sunken via-line to-sunken bg-[length:200%_100%]" />
                      <div className="h-3 w-1/3 animate-pulse rounded bg-gradient-to-r from-sunken via-line to-sunken bg-[length:200%_100%]" />
                    </div>
                  ))}
                </div>
              </div>
            ) : loadError && expenseRows.length === 0 ? (
              <div
                role="alert"
                className="flex flex-col items-center gap-4 rounded-3xl border border-danger-line bg-danger-soft/40 px-6 py-12 text-center"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-danger/30 bg-danger-soft text-danger">
                  <AlertTriangle
                    size={24}
                    aria-hidden="true"
                    strokeWidth={2.2}
                  />
                </span>
                <p className="max-w-sm text-sm font-black leading-relaxed text-danger-content">
                  {t("expenses.loadFailed")}
                </p>
                <Button
                  variant="outline"
                  onClick={() => fetchData()}
                  className="h-11 rounded-xl border-danger-line bg-raised px-6 font-black text-danger transition-colors hover:bg-danger-soft/50 hover:text-danger"
                >
                  <RefreshCw size={15} className="me-1.5" aria-hidden="true" />
                  {t("expenses.refresh")}
                </Button>
              </div>
            ) : expenseRows.length === 0 ? (
              <EmptyState
                variant="section"
                icon={FileText}
                title={t("expenses.emptyTitle")}
                message={t("expenses.emptyMessage")}
                action={
                  <div className="flex flex-wrap justify-center gap-2 mt-2">
                    <Button
                      onClick={() => {
                        resetForm();
                        setIsModalOpen(true);
                      }}
                      className="h-11 rounded-xl px-6 font-black shadow-accent"
                    >
                      <Plus size={14} className="ms-1.5" aria-hidden="true" />{" "}
                      {t("expenses.addExpenseBtn")}
                    </Button>
                    {hasActiveFilters && (
                      <Button
                        variant="outline"
                        onClick={clearAllFilters}
                        className="h-11 rounded-xl px-5 font-black"
                      >
                        {t("expenses.clearFilters")}
                      </Button>
                    )}
                  </div>
                }
              />
            ) : (
              <ExpenseLedger
                rows={expenseRows}
                isOwner={isOwner}
                categoryLabels={categoryCatalog}
                selectedIds={selectedExpenseIds}
                onToggleSelect={toggleExpenseSelection}
                onTogglePageSelection={handleTogglePageSelection}
                onView={handleView}
                onEdit={handleEdit}
                onApprove={(id) => handleApprove(id)}
                onReject={(id) => setRejectId(id)}
              />
            )}

            {totalPages > 1 &&
              (() => {
                // The page size the API actually served (X-Page-Size), not a
                // guess derived from the totals — the two disagreed whenever
                // the last page was short.
                const paginator = createPaginationState({
                  page: currentPage,
                  size: pageSize,
                  total: totalCount,
                });
                return (
                  <PremiumCard className="rounded-2xl border-line p-4">
                    <Pagination
                      paginator={paginator}
                      onPageChange={(p) => setCurrentPage(p)}
                      showSizeChanger={false}
                      locale={paginationLocale}
                    />
                    <p className="mt-1 text-center text-[11px] font-bold tabular-nums text-content-tertiary">
                      {t("expenses.pageOf", {
                        page: currentPage,
                        total: totalPages,
                        count: totalCount,
                      })}
                    </p>
                  </PremiumCard>
                );
              })()}
          </div>
        </TabsContent>

        {canReviewEdits && (
          <TabsContent value="approvals" className="mt-4">
            <ExpenseApprovalsPanel
              requests={editRequests}
              lockedMonths={lockedMonths}
              requestsError={editRequestsError}
              lockedMonthsError={lockedMonthsError}
              reviewBusy={reviewBusy}
              canReview={canReviewEdits}
              currentRole={role}
              canReopen={isOwner}
              currentUserId={user?.id}
              onDecide={(id, approve, note) =>
                decideEditRequest(id, approve, note)
              }
              onApproveMonth={approveMonth}
              onReopenMonth={reopenMonth}
            />
          </TabsContent>
        )}

        <TabsContent value="analytics" className="mt-4">
          <ExpensesAnalytics
            summary={summary}
            summaryAvailable={summary !== null}
            loading={loading}
            categoryData={categoryData}
            paymentData={paymentData}
            periodAnalytics={periodAnalytics}
            analyticsLoading={analyticsLoading}
            analyticsMonth={analyticsMonth}
            onAnalyticsMonthChange={setAnalyticsMonth}
            onSystemLinkClick={(href) => navigate(href)}
            onStatusInspect={handleInspectStatus}
            canManageBudgets={isOwner}
            budgetCategoryOptions={categoryOptions}
          />
        </TabsContent>

        {canReviewEdits && (
          <TabsContent value="recurring" className="mt-4">
            <RecurringExpensesPanel canManage={canReviewEdits} />
          </TabsContent>
        )}
      </Tabs>

      <ExpenseExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        columns={exportColumns}
        exporting={exporting}
        columnsStatus={exportColumnsStatus}
        onRetryColumns={() => void fetchExportColumns()}
        onExport={handleExport}
      />

      {/* View panel */}
      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="max-w-lg overflow-hidden rounded-[2rem] border-line bg-raised p-0 shadow-elev4">
          <ExpenseDetailsPanel
            viewItem={viewItem}
            canEdit={canEditExpense}
            categoryLabels={categoryCatalog}
            onClose={() => setIsViewOpen(false)}
            onEdit={handleEdit}
            onNavigate={(href) => navigate(href)}
          />
        </DialogContent>
      </Dialog>

      {/* Add / edit modal — sectioned form, accent chip identity */}
      <Dialog
        open={isModalOpen}
        onOpenChange={(open) => {
          if (!open) resetForm();
          setIsModalOpen(open);
        }}
      >
        <DialogContent
          className="max-w-lg overflow-hidden rounded-[1.75rem] border-line bg-raised p-0 shadow-premium"
          aria-describedby="expense-dialog-desc"
        >
          <DialogHeader className="border-b border-line bg-gradient-to-br from-sunken/60 to-raised p-6 pb-4">
            <DialogTitle className="flex items-center gap-3 text-base font-black text-content">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-content-accent">
                <Wallet size={17} aria-hidden="true" />
              </span>
              {isEditing
                ? t("expenses.editExpense")
                : t("expenses.addExpenseModal")}
            </DialogTitle>
            <DialogDescription id="expense-dialog-desc" className="sr-only">
              {t("expenses.formDesc")}
            </DialogDescription>
            {isEditing && (
              <Badge className="mt-2 w-fit rounded-full border border-line-accent bg-accent-soft text-content-accent">
                {isOwner ? t("expenses.ownerDirectEditNotice") : t("expenses.editRequestNotice")}
              </Badge>
            )}
          </DialogHeader>
          <div className="max-h-[64vh] space-y-6 overflow-y-auto p-6 sm:p-7">
            <ExpenseFormSections
              formData={formData}
              setFormData={setFormData}
              errors={formErrors}
              isEditing={isEditing}
              canEdit={canEditExpense}
              canEditPrivateNotes={isOwner}
              uploading={uploading}
              invoiceInputRef={invoiceInputRef}
              onInvoiceUpload={handleInvoiceUpload}
            />
            {isEditing && (
              <div className="space-y-2 rounded-2xl border border-accent/25 bg-accent/5 p-4">
                <p className="flex items-center gap-2 text-[11px] font-black text-content-accent">
                  <FileText size={12} /> {t("expenses.editRequestedBy")}:{" "}
                  <span className="text-content">
                    {user?.full_name || user?.username || "—"}
                  </span>
                </p>
                <label
                  className="block text-[11px] font-black text-content-tertiary"
                  htmlFor="expense-edit-reason"
                >
                  {t("expenses.editReasonLabel")}
                </label>
                <textarea
                  id="expense-edit-reason"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder={t("expenses.editReasonPlaceholder")}
                  rows={3}
                  aria-invalid={Boolean(formErrors?.editReason)}
                  aria-describedby={formErrors?.editReason ? "expense-edit-reason-error" : undefined}
                  className="w-full resize-none rounded-xl border border-line bg-raised px-3 py-2 text-sm font-bold text-content outline-none focus:border-accent data-[invalid]:border-danger/60"
                />
                {formErrors?.editReason ? (
                  <p id="expense-edit-reason-error" role="alert" className="text-[11px] font-bold text-danger">
                    {formErrors.editReason}
                  </p>
                ) : null}
                <p className="text-[11px] font-bold leading-relaxed text-content-tertiary">
                  {isOwner ? t("expenses.ownerDirectEditNote") : t("expenses.editRequestNote")}
                </p>
              </div>
            )}
          </div>
          <DialogFooter className="flex-row gap-2 border-t border-line bg-sunken/40 p-5 pt-4">
            <Button
              variant="outline"
              onClick={() => {
                resetForm();
                setIsModalOpen(false);
              }}
              className="h-11 flex-1 rounded-xl font-black"
            >
              {t("expenses.cancel")}
            </Button>
            {(isEditing || canEditExpense) && (
              <Button
                onClick={handleSubmit}
                disabled={isSubmitting || uploading}
                className="h-11 flex-1 rounded-xl font-black shadow-accent"
              >
                {isSubmitting ? (
                  <RefreshCw
                    size={14}
                    className="ms-1.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Save size={14} className="ms-1.5" aria-hidden="true" />
                )}{" "}
                {isEditing ? t("expenses.saveEdit") : t("expenses.add")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={bulkConfirm != null}
        onOpenChange={(open) => {
          if (!open && !bulkBusy) setBulkConfirm(null);
        }}
        title={bulkConfirm === "approve" ? t("expenses.bulkApproveTitle") : t("expenses.bulkRejectTitle")}
        description={t(
          bulkConfirm === "approve" ? "expenses.bulkApproveDesc" : "expenses.bulkRejectDesc",
          { count: selectedPendingIds.length },
        )}
        onConfirm={async () => {
          if (bulkConfirm) await bulkDecideExpenses(bulkConfirm, selectedPendingIds);
          setBulkConfirm(null);
        }}
        confirmText={bulkConfirm === "approve" ? t("expenses.bulkApprove") : t("expenses.bulkReject")}
        cancelText={t("expenses.cancel")}
        variant={bulkConfirm === "reject" ? "danger" : "primary"}
        loading={bulkBusy}
      />

      <ConfirmDialog
        open={!!rejectId}
        onOpenChange={(open) => !open && setRejectId(null)}
        title={t("expenses.rejectTitle")}
        description={t("expenses.rejectDesc")}
        onConfirm={() => {
          if (rejectId != null) handleReject(rejectId);
          setRejectId(null);
        }}
        confirmText={t("expenses.rejectConfirm")}
        cancelText={t("expenses.close")}
        variant="danger"
      />
    </div>
  );
};

export default ExpensesPage;
