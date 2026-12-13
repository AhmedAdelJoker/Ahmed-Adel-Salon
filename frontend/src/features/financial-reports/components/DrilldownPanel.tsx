import { AlertTriangle, FileDown, FileText, Printer, Receipt, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn, formatCurrency } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { dayKeyOf, expenseCatLabelFor, paymentLabel, shortLabel } from "@/features/financial-reports/utils";
import type { ExpenseSlice, FinancialsState, RawRow, TrendPoint } from "@/types/reports";

export interface SelectedPayment {
  name: string;
  value: number;
}

export interface DrilldownPanelProps {
  selectedDay: TrendPoint | null;
  selectedExpenseCategory: ExpenseSlice | null;
  selectedPayment: SelectedPayment | null;
  dayInvoices: RawRow[];
  dayExpenses: RawRow[];
  financials: FinancialsState;
  categoryMovements: RawRow[];
  paymentInvoices: RawRow[];
  onClose: () => void;
  onExportDay: () => void;
  onExportCategory: () => void;
  onExportPayment: () => void;
  onPrint: () => void;
  drillLoading?: boolean;
  drillError?: string | null;
  onRetryDrill?: () => void;
  /** Server-known totals (page size may be smaller); fall back to row counts. */
  dayInvoicesTotal?: number;
  dayExpensesTotal?: number;
  categoryTotal?: number;
  paymentTotal?: number;
  /** True when the server holds more rows than the loaded page(s). */
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}

function StatMini({ label, value, tone, sub }: { label: string; value: string; tone: "emerald" | "rose" | "slate"; sub?: string }) {
  const tones = {
    emerald: "border-success-line bg-success-bg text-success",
    rose: "border-danger-line bg-danger-bg text-danger",
    slate: "border-line/70 bg-sunken/40 text-content",
  } as const;
  return (
    <div className={cn("rounded-xl border p-4 text-start", tones[tone])}>
      <p className="text-label-sm font-bold opacity-80">{label}</p>
      <p className="mt-1.5 font-display text-xl font-bold tabular-nums" dir="ltr">{value}</p>
      {sub ? <p className="mt-1 text-label-sm font-medium text-content-secondary">{sub}</p> : null}
    </div>
  );
}

export function DrilldownPanel({
  selectedDay,
  selectedExpenseCategory,
  selectedPayment,
  dayInvoices,
  dayExpenses,
  financials,
  categoryMovements,
  paymentInvoices,
  onClose,
  onExportDay,
  onExportCategory,
  onExportPayment,
  onPrint,
  drillLoading = false,
  drillError = null,
  onRetryDrill,
  dayInvoicesTotal,
  dayExpensesTotal,
  categoryTotal,
  paymentTotal,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: DrilldownPanelProps) {
  const { t } = useTranslation("owner");
  if (!selectedDay && !selectedExpenseCategory && !selectedPayment) return null;

  const title = selectedDay
    ? selectedDay.isBucket && selectedDay.rangeEnd
      ? t("finFeat.drill.titlePeriod", { from: selectedDay.date, to: selectedDay.rangeEnd })
      : t("finFeat.drill.titleDay", { date: selectedDay.date, label: shortLabel(selectedDay.date) })
    : selectedExpenseCategory
      ? t("finFeat.drill.titleCategory", { name: selectedExpenseCategory.name })
      : t("finFeat.drill.titlePayments", { name: selectedPayment ? paymentLabel(selectedPayment.name, t) : "" });

  const subtitle = selectedDay
    ? t("finFeat.drill.subtitleDay")
    : selectedExpenseCategory
      ? t("finFeat.drill.subtitleCategory")
      : t("finFeat.drill.subtitlePayments");

  return (
    <section className="overflow-hidden rounded-2xl border border-line/70 bg-raised shadow-soft">
      <header className="flex items-center justify-between gap-4 border-b border-line/60 px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <DialogTitle className="truncate text-base font-bold text-content">{title}</DialogTitle>
          <DialogDescription className="mt-0.5 text-label-sm font-medium text-content-secondary">{subtitle}</DialogDescription>
        </div>
        <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-xl" onClick={onClose} aria-label={t("finFeat.drill.close")}>
          <X size={18} />
        </Button>
      </header>

      <div className="p-4 sm:p-6">
        {drillLoading ? (
          <div role="status" aria-live="polite" aria-busy="true" className="space-y-2">
            <p className="text-label-sm font-bold text-content-secondary">{t("finFeat.drill.loading")}</p>
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="h-11 animate-pulse rounded-xl bg-sunken" />
            ))}
          </div>
        ) : null}
        {drillError ? (
          <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-danger-line bg-danger-bg px-4 py-3 text-danger">
            <AlertTriangle size={16} aria-hidden className="shrink-0" />
            <p className="min-w-0 flex-1 text-sm font-bold">{drillError}</p>
            {onRetryDrill ? (
              <Button onClick={onRetryDrill} variant="outline" size="sm" className="h-10 gap-2 rounded-xl text-xs font-black">
                <RefreshCw size={13} aria-hidden /> {t("finFeat.drill.drillRetry")}
              </Button>
            ) : null}
          </div>
        ) : null}
        {selectedDay ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <StatMini label={t("finFeat.drill.dayRevenue")} value={formatCurrency(selectedDay.rev)} tone="emerald" sub={t("finFeat.drill.invoicesCount", { count: dayInvoicesTotal ?? dayInvoices.length })} />
              <StatMini label={t("finFeat.drill.dayExpenses")} value={formatCurrency(selectedDay.exp)} tone="rose" sub={t("finFeat.drill.expensesCount", { count: dayExpensesTotal ?? dayExpenses.length })} />
              <StatMini label={selectedDay.net >= 0 ? t("finFeat.drill.netProfit") : t("finFeat.drill.netLoss")} value={formatCurrency(selectedDay.net)} tone={selectedDay.net >= 0 ? "emerald" : "rose"} />
            </div>

            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <Button onClick={onExportDay} variant="outline" size="sm" className="h-11 gap-2 rounded-xl text-label-sm font-bold" disabled={dayInvoices.length === 0 && dayExpenses.length === 0}>
                <FileDown size={14} /> {t("finFeat.drill.exportDay")}
              </Button>
              <Button onClick={onPrint} variant="ghost" size="sm" className="h-11 gap-2 rounded-xl text-label-sm font-bold">
                <Printer size={14} /> {t("finFeat.drill.print")}
              </Button>
            </div>

            {!drillLoading && dayInvoices.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-bold text-content flex items-center gap-2">
                  <FileText size={14} className="text-success" aria-hidden />
                  {t("finFeat.drill.dayInvoicesSection", { count: dayInvoicesTotal ?? dayInvoices.length })}
                </h4>
                <div className="max-h-[240px] space-y-1.5 overflow-y-auto rounded-xl border border-line/60 bg-sunken/30 p-2">
                  {dayInvoices.map((inv, idx) => (
                    <div key={inv.id ?? idx} className="flex items-center justify-between gap-3 rounded-lg bg-raised px-3 py-2.5 text-label-sm border border-line/40">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-label-sm text-content-tertiary shrink-0" dir="ltr">#{inv.id ?? idx + 1}</span>
                        <span className="font-semibold text-content truncate">{inv.client_name || inv.client_name_ar || t("finFeat.row.customerFallback")}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-label-sm text-content-secondary">{paymentLabel(inv.payment_method, t)}</span>
                        <span className="font-bold text-success tabular-nums" dir="ltr">{formatCurrency(inv.total_amount)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!drillLoading && dayExpenses.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-bold text-content flex items-center gap-2">
                  <Receipt size={14} className="text-danger" aria-hidden />
                  {t("finFeat.drill.dayExpensesSection", { count: dayExpensesTotal ?? dayExpenses.length })}
                </h4>
                <div className="max-h-[240px] space-y-1.5 overflow-y-auto rounded-xl border border-line/60 bg-sunken/30 p-2">
                  {dayExpenses.map((exp, idx) => (
                    <div key={exp.id ?? idx} className="flex items-center justify-between gap-3 rounded-lg bg-raised px-3 py-2.5 text-label-sm border border-line/40">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-label-sm text-content-secondary shrink-0">{expenseCatLabelFor(exp.category ?? "عام", t)}</span>
                        <span className="font-semibold text-content truncate">{exp.title || exp.description || t("finFeat.row.expenseFallback")}</span>
                      </div>
                      <span className="font-bold text-danger tabular-nums shrink-0" dir="ltr">{formatCurrency(exp.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!drillLoading && !drillError && dayInvoices.length === 0 && dayExpenses.length === 0 && (
              <p className="text-center text-sm font-medium text-content-secondary py-6">{t("finFeat.drill.emptyDay")}</p>
            )}
          </div>
        ) : selectedExpenseCategory ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-line/70 bg-sunken/30 p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-bold text-content">{selectedExpenseCategory.name}</span>
                <span className="font-display text-lg font-bold tabular-nums text-content" dir="ltr">{formatCurrency(selectedExpenseCategory.value)}</span>
              </div>
              <div className="mt-3 flex items-center justify-between text-label-sm font-medium text-content-secondary">
                <span>{t("finFeat.drill.shareOfExpenses")}</span>
                <span className="tabular-nums" dir="ltr">{financials.expenses > 0 ? ((selectedExpenseCategory.value / financials.expenses) * 100).toFixed(1) + "%" : "—"}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-line/60">
                <div className="h-full rounded-full bg-danger" style={{ width: `${financials.expenses > 0 ? Math.min(100, (selectedExpenseCategory.value / financials.expenses) * 100) : 0}%` }} />
              </div>
            </div>
            {!drillLoading && categoryMovements.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-content flex items-center gap-2">
                    <Receipt size={14} className="text-danger" aria-hidden />
                    {t("finFeat.drill.categoryMovementsSection", { count: categoryTotal ?? categoryMovements.length })}
                  </h4>
                  <Button onClick={onExportCategory} variant="outline" size="sm" className="h-11 gap-2 rounded-xl text-label-sm font-bold print:hidden">
                    <FileDown size={14} /> {t("finFeat.drill.exportCsv")}
                  </Button>
                </div>
                <div className="max-h-[260px] space-y-1.5 overflow-y-auto rounded-xl border border-line/60 bg-sunken/30 p-2">
                  {categoryMovements.map((e, idx) => (
                    <div key={e.id ?? idx} className="flex items-center justify-between gap-3 rounded-lg bg-raised px-3 py-2.5 text-label-sm border border-line/40">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-label-sm tabular-nums text-content-tertiary shrink-0" dir="ltr">{dayKeyOf(e.expense_date ?? e.created_at)}</span>
                        <span className="font-semibold text-content truncate">{e.title || e.description || t("finFeat.row.expenseFallback")}</span>
                      </div>
                      <span className="font-bold text-danger tabular-nums shrink-0" dir="ltr">{formatCurrency(e.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : selectedPayment ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-line/70 bg-sunken/30 p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-bold text-content">{paymentLabel(selectedPayment.name, t)}</span>
                <span className="font-display text-lg font-bold tabular-nums text-content" dir="ltr">{formatCurrency(selectedPayment.value)}</span>
              </div>
              <div className="mt-3 flex items-center justify-between text-label-sm font-medium text-content-secondary">
                <span>{t("finFeat.drill.shareOfRevenue")}</span>
                <span className="tabular-nums" dir="ltr">{financials.revenue > 0 ? ((selectedPayment.value / financials.revenue) * 100).toFixed(1) + "%" : "—"}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-line/60">
                <div className="h-full rounded-full bg-success" style={{ width: `${financials.revenue > 0 ? Math.min(100, (selectedPayment.value / financials.revenue) * 100) : 0}%` }} />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-content flex items-center gap-2">
                <FileText size={14} className="text-success" aria-hidden />
                {t("finFeat.drill.paymentInvoicesSection", { name: paymentLabel(selectedPayment.name, t), count: paymentTotal ?? paymentInvoices.length })}
              </h4>
              <Button onClick={onExportPayment} variant="outline" size="sm" className="h-11 gap-2 rounded-xl text-label-sm font-bold print:hidden" disabled={paymentInvoices.length === 0}>
                <FileDown size={14} /> {t("finFeat.drill.exportCsv")}
              </Button>
            </div>
            {!drillLoading && paymentInvoices.length > 0 ? (
              <div className="max-h-[260px] space-y-1.5 overflow-y-auto rounded-xl border border-line/60 bg-sunken/30 p-2">
                {paymentInvoices.map((inv, idx) => (
                  <div key={inv.id ?? idx} className="flex items-center justify-between gap-3 rounded-lg bg-raised px-3 py-2.5 text-label-sm border border-line/40">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-label-sm tabular-nums text-content-tertiary shrink-0" dir="ltr">{dayKeyOf(inv.created_at)}</span>
                      <span className="font-semibold text-content truncate">{inv.client_name || inv.client_name_ar || t("finFeat.row.customerFallback")}</span>
                    </div>
                    <span className="font-bold text-success tabular-nums shrink-0" dir="ltr">{formatCurrency(inv.total_amount)}</span>
                  </div>
                ))}
              </div>
            ) : !drillLoading && !drillError ? (
              <p className="text-center text-sm font-medium text-content-secondary py-6">{t("finFeat.drill.emptyPayment")}</p>
            ) : null}
          </div>
        ) : null}
        {hasMore && onLoadMore ? (
          <div className="mt-4 text-center print:hidden">
            <Button
              type="button"
              variant="outline"
              onClick={onLoadMore}
              loading={loadingMore}
              disabled={loadingMore}
              className="min-h-11 rounded-xl px-5 text-label-sm font-bold"
            >
              {t("finFeat.drill.loadMore")}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}