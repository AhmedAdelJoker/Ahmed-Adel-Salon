import { useNavigate } from "react-router-dom";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import {
  Archive,
  CalendarDays,
  CircleSlash,
  FileDown,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useSalon } from "@/context/SalonContext";
import { printThermalReceipt } from "@/lib/print/receipt";
import { getIntlLocale } from "@/lib/format/locale";
import i18n from "@/i18n";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";
import { PageHeader } from "@/components/shared/PremiumUI";
import { TableCard } from "@/components/shared/TableCard";
import { PageShell } from "@/components/shared/PageShell";
import InlineNotice from "@/components/shared/InlineNotice";
import {
  useInvoicesData,
  canRequestInvoiceAdjustment,
  formatCurrency,
  isInvoiceEditable,
  InvoicesToolbar,
  InvoicesTable,
  InvoicesPagination,
  InvoiceDetailsDialog,
  AdjustmentRequestDialog,
} from "@/features/invoices";
import { SavedViewsMenu } from "@/features/operational-reports";

export default function Invoices() {
  const { t } = useTranslation("invoices");
  const { settings } = useSalon();
  const { user } = useAuth();
  const navigate = useNavigate();
  const {
    adjustmentsError,
    error,
    loading,
    query,
    setQuery,
    searchPending,
    paymentFilter,
    setPaymentFilter,
    statusFilter,
    setStatusFilter,
    fromDate,
    toDate,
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
    pendingAdjustments,
    lastUpdated,
    openInvoicePdf,
    sendInvoicePdfWhatsapp,
    openAdjustmentDialog,
    submitAdjustmentRequest,
    selectedIds,
    selectedCount,
    toggleInvoiceSelected,
    toggleSelectPage,
    clearSelection,
    printSelectedInvoices,
    exportSelectedCSV,
  } = useInvoicesData();

  const canReviewAdjustments = ["OWNER", "ADMIN", "MANAGER", "SUPER_ADMIN"].includes(
    String(user?.role ?? "").toUpperCase(),
  );
  const hasFilters =
    Boolean(query.trim()) ||
    paymentFilter !== "all" ||
    statusFilter !== "all" ||
    timePreset !== "last30";
  // Accountant is read-only for money creation (server enforces the same).
  const canCreateInvoice = !["ACCOUNTANT", "BARBER"].includes(
    String(user?.role ?? "").toUpperCase(),
  );
  // Same gate as the adjustment write endpoint: the accountant may read the
  // ledger but not request money changes.
  const canRequestAdjustment = canRequestInvoiceAdjustment(user?.role);

  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const rangeLabel = (from: string, to: string): string => {
    if (!from || !to) return t("hero.allRanges");
    const start = new Date(`${from}T00:00:00`);
    const end = new Date(`${to}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return `${from} — ${to}`;
    }
    const month = (date: Date) =>
      date.toLocaleDateString(locale, { month: "long" });
    if (
      start.getFullYear() === end.getFullYear() &&
      start.getMonth() === end.getMonth()
    ) {
      return `${month(start)} ${start.getFullYear()}`;
    }
    if (start.getFullYear() === end.getFullYear()) {
      return `${start.toLocaleDateString(locale, { day: "2-digit", month: "short" })} — ${end.toLocaleDateString(locale, { day: "2-digit", month: "short" })} ${end.getFullYear()}`;
    }
    return `${start.toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" })} — ${end.toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" })}`;
  };

  return (
    <PageShell contained>
      <PageHeader
        title={t("page.title")}
        subtitle={t("page.subtitle")}
        badge={t("page.badge")}
        icon={Receipt}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SavedViewsMenu
              kind="invoices"
              current={{
                fromDate,
                toDate,
                query,
                paymentFilter,
                statusFilter,
                sortKey: sortConfig.key,
                sortDirection: sortConfig.direction,
              }}
              onApply={(payload) => {
                if (typeof payload.query === "string") setQuery(payload.query);
                if (typeof payload.paymentFilter === "string")
                  setPaymentFilter(payload.paymentFilter);
                if (typeof payload.statusFilter === "string")
                  setStatusFilter(payload.statusFilter);
                if (
                  typeof payload.fromDate === "string" &&
                  typeof payload.toDate === "string" &&
                  payload.fromDate &&
                  payload.toDate
                ) {
                  applyRange({ from: payload.fromDate, to: payload.toDate });
                }
                if (
                  typeof payload.sortKey === "string" &&
                  ["invoiceNo", "date", "amount"].includes(payload.sortKey)
                ) {
                  setSortConfig({
                    key: payload.sortKey,
                    direction: payload.sortDirection === "asc" ? "asc" : "desc",
                  });
                }
                setCurrentPage(1);
              }}
            />
            {canReviewAdjustments && (
              <Button
                variant="outline"
                className="h-10 rounded-xl px-3"
                onClick={() => navigate("/approvals")}
                aria-label={t("actions.adjustmentRequests")}
              >
                <ShieldCheck size={14} className="ms-1.5" />
                <span className="hidden sm:inline">{t("actions.adjustmentRequests")}</span>
                {pendingAdjustments > 0 && (
                  <span className="ms-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1 text-[10px] font-black text-white">
                    {pendingAdjustments}
                  </span>
                )}
              </Button>
            )}
            <Button
              variant="outline"
              className="h-10 rounded-xl px-3"
              onClick={() => navigate("/invoices/archive")}
              aria-label={t("actions.archive")}
            >
              <Archive size={14} className="ms-1.5" />
              <span className="hidden sm:inline">{t("actions.archive")}</span>
            </Button>
            {canCreateInvoice && (
              <Button
                className="h-10 rounded-xl px-4"
                onClick={() => navigate("/pos")}
              >
                <Plus size={15} className="ms-1.5" />
                {t("actions.newInvoice")}
              </Button>
            )}
          </div>
        }
      />

      <section className="rounded-2xl border border-line bg-raised px-5 py-4 shadow-sm sm:px-6">
        <div className="relative flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-content-secondary">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent/10 text-accent">
                <Wallet size={14} />
              </span>
              <span>{t("hero.netSales")}</span>
              <span className="inline-flex items-center gap-1 rounded-lg border border-line bg-sunken px-2 py-1 text-[10px] font-black text-content-secondary">
                <CalendarDays size={11} />
                {rangeLabel(fromDate, toDate)}
              </span>
              {timePreset === "custom" && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-line bg-sunken px-2 py-1 text-[10px] font-black text-content-secondary">
                  {t("hero.customRange")}
                </span>
              )}
            </div>
            <p
              className={cn(
                "mt-2 text-3xl font-black tabular-nums tracking-tight sm:text-4xl",
                loading && summary.count === 0 && "opacity-40",
              )}
            >
              {loading && summary.count === 0
                ? "—"
                : formatCurrency(summary.total)}
            </p>
            <p className="mt-1 text-[11px] font-bold text-content-tertiary">
              {loading && summary.count === 0
                ? t("hero.loadingSummary")
                : t("hero.summaryLine", {
                    count: summary.count,
                    closed: summary.closed,
                  })}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:min-w-[540px]">
            <HeroStat
              icon={Receipt}
              label={t("hero.invoiceCount")}
              value={loading && summary.count === 0 ? "—" : summary.count}
              onClick={() => setStatusFilter("all")}
              active={statusFilter === "all"}
            />
            <HeroStat
              icon={TrendingUp}
              label={t("hero.average")}
              value={
                loading && summary.count === 0
                  ? "—"
                  : formatCurrency(summary.average)
              }
            />
            <HeroStat
              icon={CircleSlash}
              label={t("hero.cancelled")}
              value={loading && summary.count === 0 ? "—" : summary.closed}
              onClick={() =>
                setStatusFilter((current) =>
                  current === "closed" ? "all" : "closed",
                )
              }
              active={statusFilter === "closed"}
            />
            <HeroStat
              icon={ShieldCheck}
              label={t("hero.adjustmentRequests")}
              value={pendingAdjustments}
              onClick={
                canReviewAdjustments ? () => navigate("/approvals") : undefined
              }
            />
          </div>
        </div>
      </section>

      <div className="mt-4">
        <InvoicesToolbar
          query={query}
          setQuery={setQuery}
          searchPending={searchPending}
          fromDate={fromDate}
          toDate={toDate}
          timePreset={timePreset}
          onApplyPreset={applyPreset}
          onApplyRange={applyRange}
          onShiftMonth={shiftMonth}
          paymentFilter={paymentFilter}
          setPaymentFilter={setPaymentFilter}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          setCurrentPage={setCurrentPage}
          showColumnPicker={showColumnPicker}
          setShowColumnPicker={setShowColumnPicker}
          visibleColumns={visibleColumns}
          toggleColumn={toggleColumn}
          exportToCSV={exportToCSV}
          exporting={exporting}
        />
      </div>

      {adjustmentsError && !loading && (
        <div className="mt-3">
          <InlineNotice tone="warning">{adjustmentsError}</InlineNotice>
        </div>
      )}

      {selectedCount > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-accent/5 px-4 py-2.5">
          <span className="text-xs font-black text-content">
            {t("bulk.selectedCount", { count: selectedCount })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9 rounded-xl px-3"
              onClick={printSelectedInvoices}
            >
              <Printer size={14} className="ms-1.5" />
              {t("bulk.printSelected")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 rounded-xl px-3"
              onClick={exportSelectedCSV}
              disabled={exporting}
            >
              <FileDown size={14} className="ms-1.5" />
              {t("bulk.exportSelected")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-9 rounded-xl px-3 text-content-secondary"
              onClick={clearSelection}
            >
              {t("bulk.clear")}
            </Button>
          </div>
        </div>
      )}

      <TableCard
        title={t("table.ledger")}
        count={totalCount}
        countLabel={t("table.countIncludesCancelled")}
        tools={
          <div className="flex items-center gap-2">
            {searchPending && (
              <span className="text-[10px] font-bold text-content-secondary">
                {t("table.searching")}
              </span>
            )}
            {lastUpdated && !loading && (
              <span className="hidden text-[10px] font-bold text-content-secondary sm:inline">
                {t("toasts.lastUpdated", {
                  time: lastUpdated.toLocaleTimeString(locale, {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                })}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-lg"
              onClick={refreshAll}
              disabled={loading}
              aria-label={t("actions.refreshInvoices")}
              title={t("actions.refresh")}
            >
              <RefreshCw size={15} className={cn(loading && "animate-spin")} />
            </Button>
          </div>
        }
        footer={
          !loading && filteredInvoices.length > 0 ? (
            <InvoicesPagination
              currentPage={currentPage}
              pageSize={pageSize}
              totalCount={totalCount}
              onPageChange={setCurrentPage}
            />
          ) : undefined
        }
      >

        {error && filteredInvoices.length > 0 && (
          <div className="border-b border-line/60 p-2">
            <InlineNotice tone="warning">{error}</InlineNotice>
          </div>
        )}

        <InvoicesTable
          loading={loading}
          error={error}
          filteredInvoices={filteredInvoices}
          visibleColumns={visibleColumns}
          sortConfig={sortConfig}
          handleSort={handleSort}
          busyPdfId={busyPdfId}
          busyWhatsappId={busyWhatsappId}
          hasFilters={hasFilters}
          onSelectInvoice={(invoice) => setSelectedInvoice(invoice)}
          onPrintInvoice={(invoice) => printThermalReceipt(invoice, settings)}
          onOpenPdf={(invoice) => openInvoicePdf(invoice)}
          onSendWhatsapp={(invoice) => sendInvoicePdfWhatsapp(invoice)}
          canRequestAdjustment={canRequestAdjustment}
          onRequestAdjustment={(invoice) => {
            if (!canRequestAdjustment) return;
            if (!isInvoiceEditable(invoice)) {
              toast.error(t("toasts.expiredEdit"));
              return;
            }
            openAdjustmentDialog(invoice);
          }}
          onResetFilters={() => {
            setQuery("");
            setPaymentFilter("all");
            setStatusFilter("all");
            // Same preset the page defaults to: resetting to "month" silently
            // changed the user's period instead of restoring the landing view.
            applyPreset("last30");
          }}
          onRetry={refreshAll}
          onCreateFromPos={canCreateInvoice ? () => navigate("/pos") : undefined}
          selectedIds={selectedIds}
          onToggleInvoiceSelect={toggleInvoiceSelected}
          onToggleSelectPage={toggleSelectPage}
        />
      </TableCard>

      <InvoiceDetailsDialog
        selectedInvoice={selectedInvoice}
        onClose={() => setSelectedInvoice(null)}
        onPrintSelected={() => {
          if (selectedInvoice) printThermalReceipt(selectedInvoice, settings);
        }}
        onOpenPdfSelected={() => {
          if (selectedInvoice) openInvoicePdf(selectedInvoice);
        }}
      />

      <AdjustmentRequestDialog
        adjustmentDialog={adjustmentDialog}
        onAdjustmentDialogChange={setAdjustmentDialog}
        adjustmentSubmitting={adjustmentSubmitting}
        returnSummary={returnSummary}
        returnSummaryLoading={returnSummaryLoading}
        returnSummaryError={returnSummaryError}
        onSubmit={submitAdjustmentRequest}
      />
    </PageShell>
  );
}

function HeroStat({
  icon: Icon,
  label,
  value,
  onClick,
  active,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
}) {
  const content = (
    <>
      <div className="flex items-center gap-1.5 text-[10px] font-bold text-content-secondary">
        <Icon size={12} className="text-accent" />
        {label}
      </div>
      <p className="mt-1 truncate text-base font-black tabular-nums text-content">
        {value}
      </p>
    </>
  );
  if (!onClick) {
    return (
      <div className="rounded-xl border border-line bg-sunken px-3 py-2.5">
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active === undefined ? undefined : active}
      className={cn(
        "rounded-xl border px-3 py-2.5 text-start transition-colors",
        active
          ? "border-accent/50 bg-accent/10"
          : "border-line bg-sunken hover:border-accent/40 hover:bg-accent/5",
      )}
    >
      {content}
    </button>
  );
}
