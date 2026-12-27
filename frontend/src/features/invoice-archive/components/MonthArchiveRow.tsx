import { motion } from "framer-motion";
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  CreditCard,
  Clock,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Lock,
  PieChart,
  Scissors,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  Unlock,
  User,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency } from "@/lib/core/utils";
import { Button } from "@/components/ui/button";
import { exportService } from "@/services/exportService";
import {
  formatDateParts,
  invoiceBarber,
  invoiceCustomer,
  invoiceNo,
  invoicePaymentLabel,
  invoiceTotal,
} from "@/features/invoices";
import type {
  ArchiveMonth,
  MonthInvoice,
  MonthInvoiceFilterState,
  MonthInvoicePage,
} from "@/features/invoice-archive/types";
import { monthLabel } from "@/features/invoice-archive/monthLabel";
import { MonthInvoiceFilters } from "@/features/invoice-archive/components/MonthInvoiceFilters";

export interface MonthArchiveRowProps {
  month: ArchiveMonth;
  index: number;
  isExpanded: boolean;
  monthData: MonthInvoicePage | undefined;
  drafts: MonthInvoice[];
  draftsLoading: boolean;
  busyDraftId: string | number | null;
  invoicesLoading: boolean;
  loadingMoreKey: string | null;
  closingMonth: string | null;
  reopeningMonth: string | null;
  canManage: boolean;
  canReopen: boolean;
  onToggleExpand: (month: ArchiveMonth) => void;
  onLoadMore: (month: ArchiveMonth) => void;
  onConfirmClose: (month: ArchiveMonth) => void;
  onConfirmReopen: (month: ArchiveMonth) => void;
  onSelectInvoice: (invoice: MonthInvoice) => void;
  onFinalizeDraft: (monthKey: string, draft: MonthInvoice) => void;
  onDeleteDraft: (monthKey: string, draft: MonthInvoice) => void;
  /** Opens the invoices ledger on this month. When omitted, the button is hidden. */
  onOpenLedger?: (monthKey: string) => void;
  daysInMonth: (key: string) => number;
  /** F-09: this month's invoice filters (persisted in the hook, keyed by month). */
  monthFilters: MonthInvoiceFilterState;
  onFiltersChange: (patch: Partial<MonthInvoiceFilterState>) => void;
  onClearFilters: () => void;
  /** F-02: show the per-month Excel export button (role-gated by the page). */
  canExportExcel?: boolean;
}

export interface MonthInvoiceRowProps {
  invoice: MonthInvoice;
  onSelect: () => void;
}

function parseReopenDeadline(value: string | null | undefined) {
  if (!value) return null;
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)
    ? value
    : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function MonthInvoiceRow({
  invoice,
  onSelect,
}: MonthInvoiceRowProps) {
  const { t } = useTranslation("owner");
  const date = formatDateParts(invoice.created_at);
  const barber = invoiceBarber(invoice);
  const payment = invoicePaymentLabel(invoice);
  // F-05: a voided invoice is never revenue (IA-04 excludes it from month
  // close totals), so the row gets a subtle danger tint and the total is
  // struck through. The voided badge stays — color is never the only signal.
  const isVoided = invoice.is_voided === true;

  return (
    <button
      type="button"
      onClick={onSelect}
      title={t("invoiceArchive.viewInvoiceDetails")}
      className={cn(
        "group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-xl border border-line/50 bg-raised px-3 py-2.5 text-right transition-all hover:border-accent/35 hover:bg-accent/[0.03] hover:shadow-sm md:grid-cols-12",
        isVoided &&
          "border-danger/25 bg-danger-soft/40 hover:border-danger/40 hover:bg-danger-soft/60",
      )}
    >
      <span className="col-span-1 flex min-w-0 items-center gap-1.5 text-[11px] font-black tabular-nums text-content md:col-span-2">
        <FileText size={10} className="shrink-0 text-accent" />
        <span dir="ltr" className="truncate">
          {invoiceNo(invoice)}
        </span>
      </span>

      <span className="col-span-1 flex min-w-0 items-center justify-end gap-1.5 text-[11px] font-black tabular-nums text-success md:col-span-2 md:justify-start">
        <span
          className={cn(
            "truncate",
            isVoided && "line-through decoration-danger/60",
          )}
        >
          {formatCurrency(invoiceTotal(invoice))}
        </span>
        <ChevronLeft
          size={11}
          className="shrink-0 text-content-secondary opacity-0 transition-opacity group-hover:opacity-100"
        />
      </span>

      <span className="col-span-1 flex min-w-0 items-center gap-1.5 text-[10px] font-bold text-content md:col-span-3">
        <User size={10} className="shrink-0 text-content-secondary" />
        <span className="truncate">{invoiceCustomer(invoice)}</span>
      </span>

      <span className="col-span-1 flex min-w-0 items-center justify-end gap-1.5 text-[10px] font-bold text-content-secondary md:col-span-2 md:justify-start">
        <Scissors size={10} className="shrink-0" />
        <span className="truncate">{barber}</span>
      </span>

      <span className="col-span-1 flex min-w-0 items-center gap-1.5 text-[10px] font-bold tabular-nums text-content-secondary md:col-span-2">
        <CalendarDays size={10} className="shrink-0" />
        <span className="truncate">
          {date.date}
          {date.time && (
            <span className="text-[9px] opacity-75"> • {date.time}</span>
          )}
        </span>
      </span>

      <span className="col-span-1 flex items-center justify-end gap-1.5 md:col-span-1 md:justify-start">
        <span className="inline-flex items-center gap-1 rounded-md bg-sunken px-1.5 py-0.5 text-[9px] font-black text-content-secondary">
          <CreditCard size={8} />
          {payment}
        </span>
        {invoice.is_voided && (
          <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-1.5 py-0.5 text-[9px] font-black text-red-600 dark:bg-red-900/20 dark:text-red-300">
            {t("invoiceArchive.voided")}
          </span>
        )}
      </span>
    </button>
  );
}

export function MonthArchiveRow({
  month,
  index,
  isExpanded,
  monthData,
  drafts,
  draftsLoading,
  busyDraftId,
  invoicesLoading,
  loadingMoreKey,
  closingMonth,
  reopeningMonth,
  canManage,
  canReopen,
  onToggleExpand,
  onLoadMore,
  onConfirmClose,
  onConfirmReopen,
  onSelectInvoice,
  onFinalizeDraft,
  onDeleteDraft,
  onOpenLedger,
  daysInMonth,
  monthFilters,
  onFiltersChange,
  onClearFilters,
  canExportExcel,
}: MonthArchiveRowProps) {
  const { t } = useTranslation("owner");
  const perDay = monthData
    ? monthData.total / Math.max(1, daysInMonth(month.key))
    : 0;
  const perDayLabel =
    perDay === 0 ? "0" : perDay < 1 ? "<1" : perDay.toFixed(1);
  const hasDrafts = month.draft_count > 0;
  const voidedCount = month.voided_count || 0;
  // F-09: an empty list under active filters means "no matches", which is a
  // different message from "this month has no final invoices".
  const hasActiveFilters =
    monthFilters.status !== "all" ||
    monthFilters.q.trim() !== "" ||
    monthFilters.fromDate !== "" ||
    monthFilters.toDate !== "";
  // F-02: per-month Excel export. The backend endpoint mirrors the
  // /invoices/excel gate (management roles); the page hides the button for
  // roles that would get a 403. exportService toasts success/error itself.
  const handleExportMonthExcel = () => {
    void exportService.downloadExcel(
      "/exports/invoices/archive/excel",
      `invoices_archive_${month.key}`,
      { month_key: month.key },
    );
  };
  const reopenDeadline = parseReopenDeadline(month.reopen_deadline);
  const reopenWindowOpen =
    month.reopen_allowed === true &&
    reopenDeadline !== null &&
    reopenDeadline.getTime() > Date.now();

  return (
    <motion.div
      id={`archive-month-${month.key}`}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.03, 0.2), duration: 0.3 }}
      className={cn(
        "scroll-mt-24 overflow-hidden rounded-3xl border bg-raised shadow-soft transition-shadow",
        isExpanded
          ? "border-accent/40 shadow-premium"
          : "border-line/70 hover:shadow-premium",
      )}
    >
      <button
        type="button"
        onClick={() => onToggleExpand(month)}
        aria-expanded={isExpanded}
        aria-controls={`archive-month-panel-${month.key}`}
        aria-describedby={
          month.is_locked ? `archive-reopen-state-${month.key}` : undefined
        }
        className="group w-full p-4 pb-0 text-right transition-colors hover:bg-sunken/30 sm:p-5 sm:pb-0"
      >
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-transform duration-300 sm:h-12 sm:w-12",
              month.status === "locked"
                ? "bg-warning text-warning"
                : month.status === "partial"
                  ? "bg-sky-50 text-sky-600 dark:bg-sky-900/20"
                  : "bg-accent-soft text-accent group-hover:scale-105",
            )}
          >
            <CalendarDays size={22} />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="truncate text-sm font-black text-content sm:text-base">
                {monthLabel(month)}
              </h3>
              <MonthStatusPill status={month.status} />
              {hasDrafts && (
                <span className="inline-flex items-center gap-1 rounded-md bg-warning px-1.5 py-0.5 text-[9px] font-black text-warning">
                  <FileText size={9} />
                  {t("invoiceArchive.draftsCount", { count: month.draft_count })}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate text-[9px] font-bold tabular-nums text-content-secondary">
                {t("invoiceArchive.monthInvoiceSummary", {
                  key: month.key,
                  count: month.invoice_count,
                })}
                {voidedCount > 0
                  ? t("invoiceArchive.monthVoidedSuffix", { count: voidedCount })
                  : ""}
              </p>
              <p className="shrink-0 text-[10px] font-black tabular-nums text-success sm:hidden">
                {formatCurrency(month.total_amount)}
              </p>
            </div>
          </div>

          <div className="hidden shrink-0 text-left sm:block">
            <p className="text-[9px] font-bold text-content-secondary">{t("invoiceArchive.sales")}</p>
            <p className="mt-0.5 text-sm font-black tabular-nums text-success sm:text-base">
              {formatCurrency(month.total_amount)}
            </p>
          </div>

          <ChevronDown
            size={18}
            className={cn(
              "mt-1 shrink-0 text-content-secondary transition-transform duration-300",
              isExpanded && "rotate-180 text-accent",
            )}
          />
        </div>
      </button>

      <div className="mt-3 flex flex-wrap items-center gap-2 px-4 pb-4 sm:px-5 sm:pb-5">
        <MonthLockChip
          month={month}
          reopenDeadline={reopenDeadline}
          reopenWindowOpen={reopenWindowOpen}
        />
        <ChangePill value={month.change_percent} />
      </div>

      {isExpanded && (
        <motion.div
          id={`archive-month-panel-${month.key}`}
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          transition={{ duration: 0.25, ease: "easeOut" }}
          className="overflow-hidden border-t border-line/60 bg-sunken/20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/50 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              {month.is_locked ? (
                <Lock size={13} className="shrink-0 text-warning" />
              ) : (
                <Eye size={13} className="shrink-0 text-accent" />
              )}
              <div className="min-w-0">
                <h4 className="truncate text-[11px] font-black text-content">
                  {t("invoiceArchive.invoicesOfMonth", { month: monthLabel(month) })}
                </h4>
                <p className="text-[9px] font-bold text-content-secondary">
                  {monthData
                    ? t("invoiceArchive.invoicesShownOfTotal", {
                        shown: monthData.items.length,
                        total: monthData.total,
                      })
                    : t("invoiceArchive.loadingInvoices")}
                </p>
              </div>
            </div>
            {month.is_locked && (
              <span className="flex items-center gap-1 rounded-lg bg-warning px-2 py-1 text-[9px] font-black text-warning">
                <Lock size={9} />
                {t("invoiceArchive.monthLocked")}
              </span>
            )}
            <div className="flex shrink-0 items-center gap-1.5">
              {canExportExcel && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 rounded-lg px-2.5 text-[10px] font-black text-success"
                  onClick={handleExportMonthExcel}
                  title={t("invoiceArchive.exportExcelMonth", {
                    month: monthLabel(month) || month.key,
                  })}
                >
                  <FileSpreadsheet size={12} />
                  {t("invoiceArchive.exportExcel")}
                </Button>
              )}
              {onOpenLedger && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 rounded-lg text-[10px] font-black text-accent"
                  onClick={() => onOpenLedger(month.key)}
                  title={t("invoiceArchive.openInLedgerTitle", {
                    month: monthLabel(month) || month.key,
                  })}
                >
                  <ChevronLeft size={12} className="ms-1 rtl:rotate-180" />
                  {t("invoiceArchive.openInLedger")}
                </Button>
              )}
            </div>
          </div>

          <MonthInvoiceFilters
            filters={monthFilters}
            onFiltersChange={onFiltersChange}
            onClear={onClearFilters}
            total={monthData?.total}
          />

          {hasDrafts && (
            <div className="border-b border-line/50 bg-warning/50 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-black text-content">
                  {t("invoiceArchive.incompleteDrafts", {
                    count: month.draft_count,
                  })}
                </p>
                <p className="text-[9px] font-bold text-warning">
                  {t("invoiceArchive.finishOrDeleteDrafts")}
                </p>
              </div>

              {draftsLoading ? (
                <div className="mt-2 space-y-1.5">
                  {[1, 2].map((item) => (
                    <div
                      key={item}
                      className="h-11 animate-pulse rounded-xl border border-line/50 bg-raised"
                    />
                  ))}
                </div>
              ) : drafts.length === 0 ? (
                <p className="mt-2 text-[9px] font-bold text-content-secondary">
                  {t("invoiceArchive.noSavedDrafts")}
                </p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {drafts.map((draft) => (
                    <DraftRow
                      key={String(draft.id)}
                      draft={draft}
                      busy={busyDraftId === draft.id}
                      canManage={canManage}
                      onFinalize={() => onFinalizeDraft(month.key, draft)}
                      onDelete={() => onDeleteDraft(month.key, draft)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {invoicesLoading && !monthData ? (
            <div className="space-y-2 p-3">
              {[1, 2, 3, 4].map((item) => (
                <div
                  key={item}
                  className="h-11 animate-pulse rounded-xl border border-line/50 bg-raised"
                />
              ))}
            </div>
          ) : !monthData || monthData.items.length === 0 ? (
            monthData && hasActiveFilters ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <Search size={24} className="mb-2 text-content-secondary" />
                <p className="text-xs font-black text-content">
                  {t("invoiceArchive.noFilterResults")}
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <FileText size={26} className="mb-2 text-content-secondary" />
                <p className="text-xs font-black text-content">
                  {t("invoiceArchive.noInvoicesThisMonth")}
                </p>
                <p className="mt-1 text-[9px] font-bold text-content-secondary">
                  {t("invoiceArchive.noFinalInvoicesDuring", {
                    month: monthLabel(month),
                  })}
                </p>
              </div>
            )
          ) : (
            <>
              <div className="max-h-96 overflow-y-auto p-3">
                <div className="sticky top-0 z-10 hidden grid-cols-12 gap-3 rounded-lg bg-sunken/95 px-3 py-1.5 text-[9px] font-black text-content-secondary backdrop-blur md:grid">
                  <span className="col-span-2">{t("invoiceArchive.colInvoiceNo")}</span>
                  <span className="col-span-3">{t("invoiceArchive.colCustomer")}</span>
                  <span className="col-span-2">{t("invoiceArchive.colBarber")}</span>
                  <span className="col-span-2">{t("invoiceArchive.colDate")}</span>
                  <span className="col-span-1">{t("invoiceArchive.colPayment")}</span>
                  <span className="col-span-2 text-left">{t("invoiceArchive.colTotal")}</span>
                </div>
                <div className="mt-1 space-y-1.5">
                  {monthData.items.map((invoice) => (
                    <MonthInvoiceRow
                      key={invoice.id}
                      invoice={invoice}
                      onSelect={() => onSelectInvoice(invoice)}
                    />
                  ))}
                </div>
                {monthData.total > monthData.items.length && (
                  <button
                    type="button"
                    onClick={() => onLoadMore(month)}
                    disabled={loadingMoreKey === month.key}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line py-2.5 text-[10px] font-black text-accent transition-colors hover:bg-accent/5 disabled:opacity-60"
                  >
                    {loadingMoreKey === month.key ? (
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                    ) : (
                      <ChevronDown size={12} />
                    )}
                    {t("invoiceArchive.loadMoreRemaining", {
                      count: monthData.total - monthData.items.length,
                    })}
                  </button>
                )}
              </div>

              <div className="border-t border-line/50 bg-raised px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[9px] font-bold text-content-secondary">
                    <span>
                      {t("invoiceArchive.invoicesLabel")}{" "}
                      <b className="tabular-nums text-content">
                        {monthData.total}
                      </b>
                    </span>
                    <span>
                      {t("invoiceArchive.voidedLabel")}{" "}
                      <b className="tabular-nums text-red-500">{voidedCount}</b>
                    </span>
                    <span>
                      {t("invoiceArchive.dailyAvgLabel")}{" "}
                      <b className="tabular-nums text-content">{perDayLabel}</b>
                    </span>
                  </div>

                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {!month.is_locked && hasDrafts && (
                        <span className="text-[9px] font-bold text-warning">
                          {t("invoiceArchive.finishOrDeleteDraftsFirst", {
                            count: month.draft_count,
                          })}
                        </span>
                      )}
                      {month.is_locked ? (
                        canReopen ? (
                          <Button
                            type="button"
                            size="sm"
                            className="h-11 rounded-xl bg-accent px-4 text-[11px] font-black text-primary-foreground hover:bg-accent-strong"
                            disabled={
                              !reopenWindowOpen || reopeningMonth === month.key
                            }
                            aria-describedby={`archive-reopen-state-${month.key}`}
                            onClick={() => onConfirmReopen(month)}
                            title={
                              reopenWindowOpen
                                ? t("invoiceArchive.reopenWithinWindow")
                                : t("invoiceArchive.reopenWindowExpired")
                            }
                          >
                            {reopeningMonth === month.key ? (
                              <Loader2 className="ms-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Unlock size={11} className="ms-1.5" />
                            )}
                            {t("invoiceArchive.reopenMonth")}
                          </Button>
                        ) : (
                          <span className="text-[9px] font-bold text-content-secondary">
                            {t("invoiceArchive.reopenOwnerOnly")}
                          </span>
                        )
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          className="h-11 rounded-xl bg-warning px-4 text-[11px] font-black hover:bg-warning"
                          disabled={closingMonth === month.key || hasDrafts}
                          onClick={() => onConfirmClose(month)}
                          title={
                            hasDrafts
                              ? t("invoiceArchive.finishOrDeleteDraftsBeforeLock")
                              : t("invoiceArchive.lockMonth")
                          }
                        >
                          {closingMonth === month.key ? (
                            <Loader2 className="ms-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Lock size={11} className="ms-1.5" />
                          )}
                          {t("invoiceArchive.lockMonth")}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <span className="text-[9px] font-bold text-content-secondary">
                      {month.is_locked
                        ? t("invoiceArchive.reopenOwnerOnly")
                        : t("invoiceArchive.lockManagerOnly")}
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </motion.div>
      )}
    </motion.div>
  );
}

function DraftRow({
  draft,
  busy,
  canManage,
  onFinalize,
  onDelete,
}: {
  draft: MonthInvoice;
  busy: boolean;
  canManage: boolean;
  onFinalize: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation("owner");
  const date = formatDateParts(draft.created_at);
  const items = Array.isArray(draft.items) ? draft.items.length : 0;
  const withoutItems = items === 0;
  const withoutCustomer = Number(draft.customer_id ?? 0) === 1;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-line bg-raised px-3 py-2">
      <div className="min-w-0 flex-1">
        <p
          dir="ltr"
          className="truncate text-[10px] font-black tabular-nums text-content"
        >
          {invoiceNo(draft)}
        </p>
        <p className="truncate text-[9px] font-bold text-content-secondary">
          {invoiceCustomer(draft)} · {date.date} ·{" "}
          {formatCurrency(invoiceTotal(draft))} ·{" "}
          {t("invoiceArchive.itemsCount", { count: items })}
        </p>
      </div>

      {canManage ? (
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            className="h-7 rounded-lg bg-success px-2.5 text-[9px] font-black hover:bg-success"
            onClick={onFinalize}
            disabled={busy || withoutItems || withoutCustomer}
            title={
              withoutItems
                ? t("invoiceArchive.draftNoItems")
                : withoutCustomer
                  ? t("invoiceArchive.draftNoCustomer")
                  : t("invoiceArchive.finalizeDraftTitle")
            }
          >
            {busy ? (
              <Loader2 className="ms-1 h-3 w-3 animate-spin" />
            ) : (
              <CheckCircle2 size={11} className="ms-1" />
            )}
            {t("invoiceArchive.finalize")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 rounded-lg border-red-200 px-2.5 text-[9px] font-black text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-900/20"
            onClick={onDelete}
            disabled={busy}
            title={t("invoiceArchive.deleteDraft")}
          >
            <Trash2 size={11} className="ms-1" />
            {t("invoiceArchive.delete")}
          </Button>
        </div>
      ) : (
        <span className="shrink-0 text-[9px] font-bold text-content-secondary">
          {t("invoiceArchive.manageOnlyShort")}
        </span>
      )}
    </div>
  );
}

function MonthLockChip({
  month,
  reopenDeadline,
  reopenWindowOpen,
}: {
  month: ArchiveMonth;
  reopenDeadline: Date | null;
  reopenWindowOpen: boolean;
}) {
  const { t } = useTranslation("owner");
  if (month.is_locked) {
    const locked = month.locked_at ? formatDateParts(month.locked_at) : null;
    const deadline = reopenDeadline
      ? formatDateParts(reopenDeadline.toISOString())
      : null;
    return (
      <>
        <span className="inline-flex items-center gap-1 rounded-lg bg-warning px-2 py-1 text-[9px] font-black text-warning">
          <Lock size={10} aria-hidden="true" />
          {locked
            ? t("invoiceArchive.lockedSinceDate", { date: locked.date })
            : t("invoiceArchive.lockedSince")}
        </span>
        <span
          id={`archive-reopen-state-${month.key}`}
          role={!reopenWindowOpen ? "status" : undefined}
          className={cn(
            "inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg px-2 py-1 text-[9px] font-black",
            reopenWindowOpen
              ? "bg-accent-soft text-accent"
              : "bg-danger-soft text-danger",
          )}
        >
          <Clock size={10} aria-hidden="true" />
          {deadline ? (
            <>
              {reopenWindowOpen
                ? t("invoiceArchive.reopenUntil")
                : t("invoiceArchive.reopenExpiredDash")}{" "}
              <time dateTime={reopenDeadline?.toISOString()}>
                {deadline.full}
              </time>
            </>
          ) : (
            t("invoiceArchive.reopenDeadlineUnavailable")
          )}
        </span>
      </>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-lg bg-sunken px-2 py-1 text-[9px] font-black text-content-secondary">
      <Unlock size={10} aria-hidden="true" />
      {t("invoiceArchive.editable")}
    </span>
  );
}

function MonthStatusPill({
  status,
}: {
  status: ArchiveMonth["status"];
}) {
  const { t } = useTranslation("owner");
  if (status === "locked") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-warning px-1.5 py-0.5 text-[9px] font-black text-warning">
        <Lock size={8} />
        {t("invoiceArchive.statusLocked")}
      </span>
    );
  }
  if (status === "partial") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-1.5 py-0.5 text-[9px] font-black text-sky-600 dark:bg-sky-900/20 dark:text-sky-300">
        <PieChart size={8} />
        {t("invoiceArchive.statusPartial")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-success px-1.5 py-0.5 text-[9px] font-black text-success">
      <Unlock size={8} />
      {t("invoiceArchive.statusOpen")}
    </span>
  );
}

function ChangePill({ value }: { value: number | null }) {
  const { t } = useTranslation("owner");
  if (value === null) {
    return (
      <span className="hidden shrink-0 text-[9px] font-bold text-content-secondary/60 sm:inline">
        {t("invoiceArchive.noComparison")}
      </span>
    );
  }
  const positive = value >= 0;
  return (
    <span
      title={t("invoiceArchive.comparePrevMonth")}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-black tabular-nums",
        positive
          ? "bg-success text-success"
          : "bg-red-50 text-red-500 dark:bg-red-900/20",
      )}
    >
      {positive ? <TrendingUp size={9} /> : <TrendingDown size={9} />}
      <span dir="ltr">
        {value > 0 ? "+" : ""}
        {value.toFixed(1)}%
      </span>
    </span>
  );
}
