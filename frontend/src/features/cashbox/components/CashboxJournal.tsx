import { Activity, ArrowDownCircle, ArrowUpCircle, Clock, CreditCard, Eye, Printer, User } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/EmptyState";
import { cn, formatCurrency } from "@/lib/core/utils";
import { formatDateTimeLocal, getCreator, getPaymentLabel, getTypeLabel, isVoided } from "@/features/cashbox/utils/cashboxHelpers";
import type { Transaction } from "@/types/cashbox";

interface Props {
  rows: Transaction[];
  onView: (row: Transaction) => void;
  onPrint: (id: number) => void;
}

/**
 * Append-only audit journal.
 *
 * The vault never edits history: every row is an immutable movement, ordered
 * newest-first, carrying the balance before and after, who recorded it, when,
 * the reason and the reference/fingerprint. The only actions are read-only —
 * view the movement or print its receipt. Voided movements stay in place,
 * marked, never silently removed. There are no inline edit or delete controls.
 */
export function CashboxJournal({ rows, onView, onPrint }: Props) {
  const { t } = useTranslation("owner");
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

  return (
    <div className="overflow-hidden rounded-2xl border border-line-subtle bg-raised">
      {/* Append-only journal note */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line-subtle bg-sunken/50 px-4 py-2.5 text-[11px] font-bold text-content-secondary">
        <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-accent-500" />
        {t("cashbox.appendOnlyNote")}
      </div>

      {/* Card list for small screens */}
      <div className="grid grid-cols-1 gap-3 p-3 lg:hidden">
        {rows.map((row) => {
          const isIn = row.direction === "in";
          const voided = isVoided(row);
          const before = balanceBefore(row);
          const actor = getCreator(row).name;
          return (
            <article key={row.id} className={cn("rounded-xl border border-line-subtle bg-raised p-3", voided && "opacity-60")}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span aria-hidden className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border", isIn ? "border-success-line bg-success-bg text-success-content" : "border-danger-line bg-danger-bg text-danger-content")}>
                    {isIn ? <ArrowUpCircle size={16} /> : <ArrowDownCircle size={16} />}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-black text-content" dir="ltr">{row.transaction_no || `#${row.id}`}</div>
                    <div className="truncate text-xs font-bold text-content-secondary">{typeLabel(row.type)}</div>
                  </div>
                </div>
                <span className={cn("shrink-0 text-sm font-black tabular-nums", voided ? "text-content-disabled line-through" : isIn ? "text-success-content" : "text-danger-content")} dir="ltr">
                  {isIn ? "+" : "−"}{formatCurrency(row.amount)}
                </span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-1.5 text-[11px] font-bold text-content-secondary">
                <Cell label={t("cashbox.balanceBefore")} value={before != null ? formatCurrency(before) : "—"} />
                <Cell label={t("cashbox.balanceAfter")} value={row.balance_after != null ? formatCurrency(row.balance_after) : "—"} />
                <Cell label={t("cashbox.mockColMethod")} value={methodLabel(row.payment_method)} />
                <Cell label={t("cashbox.auditActor")} value={actor} />
                <Cell label={t("cashbox.mockColTime")} value={formatDateTimeLocal(row.transaction_date ?? row.created_at)} />
                <Cell label={t("cashbox.auditRef")} value={row.reference_no || row.transaction_no || `#${row.id}`} />
              </dl>
              {row.notes && <p className="mt-2 line-clamp-2 text-xs font-semibold text-content-secondary"><span className="font-bold text-content-tertiary">{t("cashbox.auditReason")}: </span>{row.notes}</p>}
              <div className="mt-2 flex items-center justify-between gap-2">
                {voided ? <Badge variant="danger" className="h-5 text-[10px]">{t("cashbox.voidedStatus")}</Badge> : <span />}
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => onView(row)} className="h-8 gap-1 rounded-lg px-2 text-xs"><Eye size={12} aria-hidden /> {t("cashbox.view")}</Button>
                  <Button type="button" variant="ghost" size="icon" onClick={() => onPrint(row.id)} className="h-8 w-8 rounded-lg" aria-label={t("cashbox.print")}><Printer size={13} aria-hidden /></Button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Audit table for lg and up */}
      <div role="region" aria-label={t("cashbox.journalTitle")} tabIndex={0} className="premium-table custom-scrollbar hidden max-h-[70vh] overflow-auto lg:block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/50">
        <table className="w-full min-w-[1180px] border-collapse text-start">
          <thead className="sticky top-0 z-10">
            <tr className="border-b border-line-subtle bg-sunken/70 text-[11px] font-bold uppercase tracking-wider text-content-secondary">
              <th scope="col" className="px-3 py-3 text-start">{t("cashbox.mockColMovement")}</th>
              <th scope="col" className="px-3 py-3 text-start">{t("cashbox.auditReason")}</th>
              <th scope="col" className="px-3 py-3 text-start">{t("cashbox.mockColMethod")}</th>
              <th scope="col" className="px-3 py-3 text-end">{t("cashbox.balanceBefore")}</th>
              <th scope="col" className="px-3 py-3 text-end">{t("cashbox.balanceAfter")}</th>
              <th scope="col" className="px-3 py-3 text-start">{t("cashbox.mockColTime")}</th>
              <th scope="col" className="px-3 py-3 text-end">{t("cashbox.mockColAmount")}</th>
              <th scope="col" className="px-3 py-3 text-start">{t("cashbox.auditActor")}</th>
              <th scope="col" className="px-3 py-3 text-start">{t("cashbox.auditRef")}</th>
              <th scope="col" className="px-3 py-3 text-center">{t("cashbox.mockColActions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {rows.map((row) => {
              const isIn = row.direction === "in";
              const voided = isVoided(row);
              const before = balanceBefore(row);
              const actor = getCreator(row).name;
              return (
                <tr key={row.id} className={cn("group odd:bg-sunken/30", voided && "opacity-60")}>
                  <td className="px-3 py-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span aria-hidden className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border", isIn ? "border-success-line bg-success-bg text-success-content" : "border-danger-line bg-danger-bg text-danger-content")}>
                        {isIn ? <ArrowUpCircle size={15} /> : <ArrowDownCircle size={15} />}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-content" dir="ltr" title={row.transaction_no || `#${row.id}`}>{row.transaction_no || `#${row.id}`}</div>
                        <div className="truncate text-[12px] font-semibold text-content-tertiary">{typeLabel(row.type)}</div>
                        {voided && <Badge variant="danger" className="mt-1 h-4 px-1.5 text-[8px]">{t("cashbox.voidedStatus")}</Badge>}
                      </div>
                    </div>
                  </td>
                  <td className="max-w-[220px] px-3 py-3 text-xs font-semibold text-content-secondary"><span className="line-clamp-2" title={row.notes || undefined}>{row.notes || t("cashbox.noNotes")}</span></td>
                  <td className="px-3 py-3"><Badge variant="outline" className="whitespace-nowrap rounded-lg border-line-subtle bg-sunken text-[11px] font-bold"><CreditCard size={11} className="me-1 inline" aria-hidden />{methodLabel(row.payment_method)}</Badge></td>
                  <td className="px-3 py-3 text-end text-sm font-bold tabular-nums text-content-secondary" dir="ltr">{before != null ? formatCurrency(before) : "—"}</td>
                  <td className="px-3 py-3 text-end text-sm font-bold tabular-nums text-content" dir="ltr">{row.balance_after != null ? formatCurrency(row.balance_after) : "—"}</td>
                  <td className="px-3 py-3 text-[12px] font-semibold tabular-nums text-content-tertiary"><span className="flex items-center gap-1"><Clock size={11} aria-hidden /> {formatDateTimeLocal(row.transaction_date ?? row.created_at)}</span></td>
                  <td className="px-3 py-3 text-end"><span className={cn("whitespace-nowrap text-sm font-black tabular-nums", voided ? "text-content-disabled line-through" : isIn ? "text-success-content" : "text-danger-content")} dir="ltr">{isIn ? "+" : "−"}{formatCurrency(row.amount)}</span></td>
                  <td className="px-3 py-3 text-start text-[12px] font-bold text-content-secondary"><span className="flex items-center gap-1"><User size={11} aria-hidden /> {actor}</span></td>
                  <td className="max-w-[160px] px-3 py-3 text-[12px] font-semibold text-content-tertiary"><span className="truncate block" title={row.reference_no || row.transaction_no || `#${row.id}`} dir="ltr">{row.reference_no || row.transaction_no || `#${row.id}`}</span></td>
                  <td className="px-3 py-3 text-center">
                    <div className="flex items-center justify-center gap-1">
                      <Button type="button" variant="ghost" size="icon" onClick={() => onView(row)} className="h-8 w-8 rounded-lg text-content-tertiary hover:text-accent-600" title={t("cashbox.view")} aria-label={t("cashbox.view")}><Eye size={14} aria-hidden /></Button>
                      <Button type="button" variant="ghost" size="icon" onClick={() => onPrint(row.id)} className="h-8 w-8 rounded-lg text-accent-600" title={t("cashbox.print")} aria-label={t("cashbox.print")}><Printer size={14} aria-hidden /></Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-sunken/50 px-2 py-1.5">
      <dt className="truncate text-[10px] font-bold uppercase tracking-wide text-content-tertiary">{label}</dt>
      <dd className="truncate tabular-nums text-content" title={value} dir="ltr">{value}</dd>
    </div>
  );
}

/** Derive balance before from the immutable after + signed amount. */
function balanceBefore(row: Transaction): number | null {
  if (row.balance_after == null) return null;
  const signed = row.direction === "in" ? row.amount : -row.amount;
  return row.balance_after - signed;
}
