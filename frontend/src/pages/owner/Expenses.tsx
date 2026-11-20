import { useRef, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/EmptyState";
import { useAuth } from "@/context/AuthContext";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  Wallet,
  RefreshCw,
  Save,
  FileText,
  AlertTriangle,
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
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { useTranslation } from "react-i18next";
import {
  useExpensesData,
  ExpensesPageHeader,
  ExpensesSummaryCards,
  ExpensesToolbar,
  ExpenseLedger,
  ExpenseFormSections,
  ExpenseDetailsPanel,
  ExpenseApprovalsPanel,
} from "@/features/expenses";

const ExpensesPage = () => {
  const { t, i18n } = useTranslation("owner");
  const paginationLocale = (i18n.resolvedLanguage || i18n.language || "ar").toLowerCase().startsWith("en") ? "en" : "ar";
  const navigate = useNavigate();
  const { user } = useAuth();
  const isOwner = ["OWNER", "ADMIN"].includes(String(user?.role || "").toUpperCase());
  const ledgerRef = useRef<HTMLDivElement | null>(null);

  const {
    loading,
    loadError,
    currentPage,
    setCurrentPage,
    totalPages,
    expenseRows,
    categoryData,
    paymentData,
    trend,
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
    editReason,
    setEditReason,
    editRequests,
    lockedMonths,
    reviewBusy,
    decideEditRequest,
    approveMonth,
    reopenMonth,
  } = useExpensesData(isOwner);

  const [rejectId, setRejectId] = useState<number | string | null>(null);
  const [exporting, setExporting] = useState(false);

  const categoryOptions = useMemo(
    () => Object.entries(categoryCatalog).map(([value, labelAr]) => ({ value, labelAr })),
    [categoryCatalog],
  );

  const clearAllFilters = () => {
    setCategoryFilter("all");
    setPaymentFilter("all");
    setStatusFilter("all");
    setDateFrom("");
    setDateTo("");
    setSearchTerm("");
    onQuickRange("all");
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportToCSV();
    } finally {
      setExporting(false);
    }
  };

  const handleReviewPending = () => {
    setStatusFilter("pending_audit");
    setCurrentPage(1);
    ledgerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="erp-page-container space-y-6 pb-16 lg:pb-10">
      <ExpensesPageHeader
        dateFrom={dateFrom}
        dateTo={dateTo}
        exporting={exporting}
        onAdd={() => { resetForm(); setIsModalOpen(true); }}
        onExport={handleExport}
        onPrintStatement={printStatement}
        onArchive={() => navigate("/expenses/archive")}
        onRefresh={fetchData}
      />

      <ExpensesSummaryCards
        summary={summary}
        hasActiveFilters={hasActiveFilters}
        categoryData={categoryData}
        paymentData={paymentData}
        trend={trend}
        statusFilter={statusFilter}
        onSystemLinkClick={(href) => navigate(href)}
        onReviewPending={handleReviewPending}
      />

      <ExpenseApprovalsPanel
        requests={editRequests}
        lockedMonths={lockedMonths}
        reviewBusy={reviewBusy}
        canReview={["OWNER", "ADMIN", "MANAGER", "ACCOUNTANT"].includes(String(user?.role || "").toUpperCase())}
        onDecide={(id, approve, note) => decideEditRequest(id, approve, note)}
        onApproveMonth={approveMonth}
        onReopenMonth={reopenMonth}
      />

      <div ref={ledgerRef} id="expenses-ledger" className="scroll-mt-24 space-y-5">
        <ExpensesToolbar
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          categoryFilter={categoryFilter}
          setCategoryFilter={setCategoryFilter}
          paymentFilter={paymentFilter}
          setPaymentFilter={setPaymentFilter}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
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
          categoryOptions={categoryOptions}
        />

        {loading ? (
          // The ledger keeps its shape while it loads — swapping the table for
          // four stat cards jumped the whole layout on every page turn.
          <div
            aria-busy="true"
            className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft"
          >
            <div className="hidden md:block">
              <div className="grid grid-cols-6 gap-3 border-b border-line-subtle bg-sunken/60 px-4 py-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={`h-${i}`} className="h-3 w-full animate-pulse rounded bg-gradient-to-r from-sunken via-line to-sunken bg-[length:200%_100%]" />
                ))}
              </div>
              {Array.from({ length: 8 }).map((_, row) => (
                <div key={`r-${row}`} className="grid grid-cols-6 gap-3 border-b border-line-subtle px-4 py-3.5">
                  {Array.from({ length: 6 }).map((__, col) => (
                    <div key={`c-${row}-${col}`} className="h-3.5 w-full animate-pulse rounded bg-gradient-to-r from-sunken via-line to-sunken bg-[length:200%_100%]" />
                  ))}
                </div>
              ))}
            </div>
            <div className="space-y-2 p-3 md:hidden">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={`m-${i}`} className="space-y-2 rounded-xl border border-line-subtle bg-sunken/40 p-3">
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
              <AlertTriangle size={24} aria-hidden="true" strokeWidth={2.2} />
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
                  onClick={() => { resetForm(); setIsModalOpen(true); }}
                  className="h-11 rounded-xl px-6 font-black shadow-accent"
                >
                  <Plus size={14} className="ms-1.5" aria-hidden="true" /> {t("expenses.addExpenseBtn")}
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
            onView={handleView}
            onEdit={handleEdit}
            onApprove={(id) => handleApprove(id)}
            onReject={(id) => setRejectId(id)}
          />
        )}

        {totalPages > 1 && (() => {
          const paginator = createPaginationState({
            page: currentPage,
            size: totalCount > 0 ? Math.ceil(totalCount / totalPages) : 25,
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
              <p className="mt-1 text-center text-[10px] font-bold tabular-nums text-content-tertiary">
                {t("expenses.pageOf", { page: currentPage, total: totalPages, count: totalCount })}
              </p>
            </PremiumCard>
          );
        })()}
      </div>

      {/* View panel */}
      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="max-w-lg overflow-hidden rounded-[2rem] border-line bg-raised p-0 shadow-elev4">
          <ExpenseDetailsPanel
            viewItem={viewItem}
            isOwner={isOwner}
            categoryLabels={categoryCatalog}
            onClose={() => setIsViewOpen(false)}
            onEdit={handleEdit}
            onNavigate={(href) => navigate(href)}
          />
        </DialogContent>
      </Dialog>

      {/* Add / edit modal — sectioned form, accent chip identity */}
      <Dialog open={isModalOpen} onOpenChange={(open) => { if (!open) resetForm(); setIsModalOpen(open); }}>
        <DialogContent className="max-w-lg overflow-hidden rounded-[1.75rem] border-line bg-raised p-0 shadow-premium" aria-describedby="expense-dialog-desc">
          <DialogHeader className="border-b border-line-subtle bg-gradient-to-br from-sunken/60 to-raised p-6 pb-4">
            <DialogTitle className="flex items-center gap-3 text-base font-black text-content">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-content-accent"><Wallet size={17} aria-hidden="true" /></span>
              {isEditing ? t("expenses.editExpense") : t("expenses.addExpenseModal")}
            </DialogTitle>
            <DialogDescription id="expense-dialog-desc" className="sr-only">{t("expenses.formDesc")}</DialogDescription>
            {!isOwner && isEditing && <Badge className="mt-2 w-fit rounded-full border border-warning-line bg-warning-soft text-warning-content">{t("expenses.readOnly")}</Badge>}
          </DialogHeader>
          <div className="max-h-[64vh] space-y-6 overflow-y-auto p-6 sm:p-7">
            <ExpenseFormSections
              formData={formData}
              setFormData={setFormData}
              isEditing={isEditing}
              isOwner={isOwner}
              uploading={uploading}
              invoiceInputRef={invoiceInputRef}
              onInvoiceUpload={handleInvoiceUpload}
            />
            {isEditing && (
              <div className="space-y-2 rounded-2xl border border-accent/25 bg-accent/5 p-4">
                <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-content-accent">
                  <FileText size={12} /> {t("expenses.editRequestedBy")}: <span className="text-content">{user?.full_name || user?.username || "—"}</span>
                </p>
                <label className="block text-[10px] font-black uppercase tracking-widest text-content-tertiary" htmlFor="expense-edit-reason">
                  {t("expenses.editReasonLabel")}
                </label>
                <textarea
                  id="expense-edit-reason"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder={t("expenses.editReasonPlaceholder")}
                  rows={3}
                  className="w-full resize-none rounded-xl border border-line bg-raised px-3 py-2 text-sm font-bold text-content outline-none focus:border-accent"
                />
                <p className="text-[10px] font-bold leading-relaxed text-content-tertiary">{t("expenses.editRequestNote")}</p>
              </div>
            )}
          </div>
          <DialogFooter className="flex-row gap-2 border-t border-line bg-sunken/40 p-5 pt-4">
            <Button variant="outline" onClick={() => { resetForm(); setIsModalOpen(false); }} className="h-11 flex-1 rounded-xl font-black">{t("expenses.cancel")}</Button>
            {(isEditing || isOwner) && (
              <Button onClick={handleSubmit} disabled={isSubmitting || uploading} className="h-11 flex-1 rounded-xl font-black shadow-accent">
                {isSubmitting ? <RefreshCw size={14} className="ms-1.5 animate-spin" aria-hidden="true" /> : <Save size={14} className="ms-1.5" aria-hidden="true" />} {isEditing ? t("expenses.saveEdit") : t("expenses.add")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog open={!!rejectId} onOpenChange={(open) => !open && setRejectId(null)} title={t("expenses.rejectTitle")} description={t("expenses.rejectDesc")} onConfirm={() => { if (rejectId != null) handleReject(rejectId); setRejectId(null); }} confirmText={t("expenses.rejectConfirm")} cancelText={t("expenses.close")} variant="danger" />
    </div>
  );
};

export default ExpensesPage;
