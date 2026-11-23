import { Activity, ArrowDownCircle, ArrowUpCircle, Clock, CreditCard, Eye, Printer } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/EmptyState";
import { cn, formatCurrency } from "@/lib/core/utils";
import { formatDateTimeLocal, getPaymentLabel, getTypeLabel, isVoided } from "@/features/cashbox/utils/cashboxHelpers";
import type { Transaction } from "@/types/cashbox";

interface Props {
  rows: Transaction[];
  onView: (row: Transaction) => void;
  onPrint: (id: number) => void;
}

/**
 * Ledger rows for the cashbox. The table stays keyboard friendly: Enter/Space
 * on a row opens the same detail drawer the row button opens, and the action
 * buttons inside the row keep their own focus so they never steal the
 * activation.
 */
export function CashboxTable({ rows, onView, onPrint }: Props) {
  const { t, i18n } = useTranslation("owner");
  const isRtl = i18n.language === "ar";
  // One label map for the whole feature — the page, the charts, the ledger
  // and the export all read the same string for the same type.
  const typeLabel = (type?: string | null): string => getTypeLabel(type, t);
  const methodLabel = (method?: string | null): string => getPaymentLabel(method, t);

  if (rows.length === 0) {
    return (
      <EmptyState
        variant="table"
        icon={Activity}
        title={t("cashbox.emptyTitle")}
        message={t("cashbox.emptyMessage")}
      />
    );
  }

  const rowActivate = (row: Transaction) => (event: React.KeyboardEvent<HTMLTableRowElement>) => {
    if (event.currentTarget !== event.target) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onView(row);
    }
  };

  return (
    <>
      {/* Card list for small screens */}
      <div className="grid grid-cols-1 gap-3 lg:hidden">
        <AnimatePresence>
          {rows.map((row) => {
            const isIn = row.direction === "in";
            const voided = isVoided(row);
            return (
              <motion.div
                key={row.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className={cn(
                  "cb-card rounded-2xl p-4 odd:bg-[var(--surface-inset)]",
                  voided && "opacity-60",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      aria-hidden
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                        isIn
                          ? "border-success-line bg-success-bg text-success-content"
                          : "border-danger-line bg-danger-bg text-danger-content",
                      )}
                    >
                      {isIn ? <ArrowUpCircle size={18} /> : <ArrowDownCircle size={18} />}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-black text-content" dir="ltr">
                        {row.transaction_no || `#${row.id}`}
                      </div>
                      <div className="truncate text-xs font-bold text-content-secondary">
                        {typeLabel(row.type)}
                      </div>
                    </div>
                  </div>
                  <div
                    className={cn(
                      "shrink-0 text-sm font-black tabular-nums",
                      voided ? "text-content-disabled line-through" : isIn ? "text-success-content" : "text-danger-content",
                    )}
                    dir="ltr"
                  >
                    {isIn ? "+" : "-"}
                    {formatCurrency(row.amount)}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 text-[11px] font-bold text-content-secondary">
                  <span className="flex min-w-0 items-center gap-1">
                    <Clock size={12} className="shrink-0" aria-hidden />
                    <span className="truncate">{formatDateTimeLocal(row.transaction_date ?? row.created_at).split(" ")[0]}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <CreditCard size={12} aria-hidden />
                    {methodLabel(row.payment_method)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onView(row)}
                    className="flex h-8 shrink-0 items-center gap-1 rounded-xl bg-accent-600 px-3 font-black text-white transition-colors hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
                  >
                    <Eye size={12} aria-hidden /> {t("cashbox.view")}
                  </button>
                </div>
                {row.notes && (
                  <p className="mt-2 line-clamp-2 rounded-xl border border-line-subtle bg-sunken p-2 text-xs font-bold text-content-secondary">
                    {row.notes}
                  </p>
                )}
                {row.balance_after !== null && row.balance_after !== undefined && (
                  <div className="mt-2 text-[10px] font-black text-content-tertiary">
                    {t("cashbox.mockColBalanceAfter")}:{" "}
                    <span className="tabular-nums text-content" dir="ltr">{formatCurrency(row.balance_after)}</span>
                  </div>
                )}
                {voided && <Badge variant="danger" className="mt-2 h-5 text-[10px]">{t("cashbox.voidedStatus")}</Badge>}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Data table for lg and up — horizontal scroll with an inline-end fade affordance */}
      <div className="cb-anim cb-delay-5 cb-card relative hidden overflow-hidden rounded-2xl lg:block">
        <div
          role="region"
          aria-label={t("cashbox.title")}
          tabIndex={0}
          // The wrapper is the scroll container on both axes: `sticky` on the
          // header is measured against the nearest scrolling ancestor, and an
          // `overflow-x-auto` wrapper that never scrolls vertically made the
          // header stick to nothing.
          className="custom-scrollbar max-h-[70vh] overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/50"
        >
          <table className="w-full min-w-[920px] border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-[var(--line-subtle)] cb-table-head">
                <th scope="col" className="w-[26%] px-4 py-3.5 text-start text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{t("cashbox.mockColMovement")}</th>
                <th scope="col" className="w-[24%] px-4 py-3.5 text-start text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{t("cashbox.mockColDetail")}</th>
                <th scope="col" className="w-[10%] px-3 py-3.5 text-start text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{t("cashbox.mockColMethod")}</th>
                <th scope="col" className="w-[14%] px-3 py-3.5 text-start text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{t("cashbox.mockColBalanceAfter")}</th>
                <th scope="col" className="w-[14%] px-3 py-3.5 text-start text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{t("cashbox.mockColTime")}</th>
                <th scope="col" className="w-[12%] px-4 py-3.5 text-end text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{t("cashbox.mockColAmount")}</th>
                <th scope="col" className="w-[7%] px-2 py-3.5 text-center text-[12px] font-bold uppercase tracking-wider text-[var(--content-tertiary)]">{t("cashbox.mockColActions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-subtle)]">
              <AnimatePresence>
                {rows.map((row) => {
                  const isIn = row.direction === "in";
                  const voided = isVoided(row);
                  return (
                    <motion.tr
                      key={row.id}
                      layout
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      tabIndex={0}
                      role="button"
                      aria-label={`${row.transaction_no || `#${row.id}`}`}
                      onClick={() => onView(row)}
                      onKeyDown={rowActivate(row)}
                      className={cn(
                        "cb-table-row group cursor-pointer odd:bg-[var(--surface-inset)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent-500)]/50",
                        voided && "opacity-60",
                      )}
                    >
                      <td className="px-4 py-4">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            aria-hidden
                            className={cn(
                              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                              isIn
                                ? "border-success-line bg-success-bg text-success-content"
                                : "border-danger-line bg-danger-bg text-danger-content",
                            )}
                          >
                            {isIn ? <ArrowUpCircle size={16} /> : <ArrowDownCircle size={16} />}
                          </div>
                          <span className="min-w-0 flex-1 truncate text-sm font-bold text-[var(--content-primary)]" dir="ltr" title={row.transaction_no || `#${row.id}`}>
                            {row.transaction_no || `#${row.id}`}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="truncate text-sm font-semibold text-[var(--content-primary)]" title={getTypeLabel(row.type, t)}>
                          {getTypeLabel(row.type, t)}
                        </div>
                        <div className="truncate text-[12px] font-semibold text-[var(--content-tertiary)]" title={row.notes || row.reference_no || "—"}>
                          {row.notes ? `"${row.notes.slice(0, 32)}"` : row.reference_no ? `${t("cashbox.referenceNo")} ${row.reference_no}` : t("cashbox.noNotes")}
                        </div>
                        {voided && <Badge variant="danger" className="mt-1 h-4 px-1.5 text-[8px]">{t("cashbox.voidedStatus")}</Badge>}
                      </td>
                      <td className="px-3 py-4">
                        <Badge variant="outline" className="whitespace-nowrap rounded-lg border-[var(--line-subtle)] bg-[var(--surface-inset)] text-[12px] font-bold">
                          {methodLabel(row.payment_method)}
                        </Badge>
                      </td>
                      <td className="px-4 py-4 text-sm font-bold tabular-nums text-[var(--content-secondary)]">
                        <span className="block truncate" dir="ltr" title={row.balance_after !== null && row.balance_after !== undefined ? formatCurrency(row.balance_after) : "—"}>
                          {row.balance_after !== null && row.balance_after !== undefined ? formatCurrency(row.balance_after) : "—"}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-[12px] font-semibold tabular-nums text-[var(--content-tertiary)]">
                        <span className="block truncate" title={formatDateTimeLocal(row.transaction_date ?? row.created_at)}>
                          {formatDateTimeLocal(row.transaction_date ?? row.created_at)}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-end">
                        <span className={cn("cb-number block whitespace-nowrap text-sm font-bold", voided ? "text-[var(--content-disabled)] line-through" : isIn ? "text-[var(--emerald-400)]" : "text-[var(--rose-400)]")} dir="ltr">
                          {isIn ? "+" : "−"}
                          {formatCurrency(row.amount)}
                        </span>
                      </td>
                      <td className="px-3 py-4 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={(e) => { e.stopPropagation(); onView(row); }}
                            className="h-8 w-8 rounded-xl text-[var(--content-tertiary)] transition-colors cb-hover-tint hover:text-[var(--accent-400)]"
                            title={t("cashbox.view")}
                            aria-label={t("cashbox.view")}
                          >
                            <Eye size={14} />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={(e) => { e.stopPropagation(); onPrint(row.id); }}
                            className="h-8 w-8 rounded-xl text-[var(--accent-400)] transition-colors cb-hover-tint"
                            title={t("cashbox.print")}
                            aria-label={t("cashbox.print")}
                          >
                            <Printer size={14} />
                          </Button>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
        {/* Inline-end fade — the "there is more" affordance on scrolled tables */}
        <div
          aria-hidden
          className={cn(
            // Opaque on the outer edge, transparent toward the content.
            "pointer-events-none absolute inset-y-0 end-0 w-10 rounded-e-2xl bg-gradient-to-l from-[var(--surface-raised)] to-transparent",
            isRtl && "bg-gradient-to-r",
          )}
        />
      </div>
    </>
  );
}
