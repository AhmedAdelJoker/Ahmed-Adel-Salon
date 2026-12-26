import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowDownCircle, ArrowUpCircle, Ban, Check, Clock, CreditCard, Eye, Printer, Scale, SlidersHorizontal, User, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/EmptyState";
import { cn, formatCurrency } from "@/lib/core/utils";
import { cashSettlementHrefForTransaction, formatDateTimeLocal, getCreator, getLinkedEntity, getPaymentLabel, getTypeLabel, isVoided } from "@/features/cashbox/utils/cashboxHelpers";
import type { Transaction } from "@/types/cashbox";

interface Props {
  rows: Transaction[];
  onView: (row: Transaction) => void;
  onPrint: (id: number) => void;
  /** Phase 0: voiding exists only for hand-written movements; the
   * server re-checks (linked movements and closed months refuse). */
  onVoid?: (row: Transaction) => void;
  /** Show the direct shortcut to that movement day's drawer settlement. */
  showSettlementLink?: boolean;
  /** Phase 3 item 3: print the checked movements as one A4 sheet. */
  onPrintSelected?: (ids: number[]) => void;
}

const isVoidable = (row: Transaction) =>
  !isVoided(row) &&
  (row.type === "manual_deposit" || row.type === "manual_withdraw") &&
  !row.reference_type;

/** Toggleable desktop columns (the mobile cards always show everything). */
type ColumnKey = "movement" | "reason" | "method" | "balanceBefore" | "balanceAfter" | "time" | "amount" | "actor" | "reference";
const COLUMN_DEFS: Array<{ key: ColumnKey; labelKey: string }> = [
  { key: "movement", labelKey: "cashbox.colMovement" },
  { key: "reason", labelKey: "cashbox.auditReason" },
  { key: "method", labelKey: "cashbox.colMethod" },
  { key: "balanceBefore", labelKey: "cashbox.balanceBefore" },
  { key: "balanceAfter", labelKey: "cashbox.balanceAfter" },
  { key: "time", labelKey: "cashbox.colTime" },
  { key: "amount", labelKey: "cashbox.colAmount" },
  { key: "actor", labelKey: "cashbox.auditActor" },
  { key: "reference", labelKey: "cashbox.auditRef" },
];
const COLUMNS_STORAGE_KEY = "cashbox-journal-columns";

function loadVisibleColumns(): Record<ColumnKey, boolean> {
  const fallback = Object.fromEntries(COLUMN_DEFS.map((col) => [col.key, true])) as Record<ColumnKey, boolean>;
  try {
    const raw = window.localStorage.getItem(COLUMNS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Record<ColumnKey, unknown>>;
    return Object.fromEntries(
      COLUMN_DEFS.map((col) => [col.key, parsed[col.key] === undefined ? true : Boolean(parsed[col.key])]),
    ) as Record<ColumnKey, boolean>;
  } catch {
    return fallback;
  }
}

export function CashboxJournal({ rows, onView, onPrint, onVoid, showSettlementLink = false, onPrintSelected }: Props) {
  const { t } = useTranslation("owner");
  const typeLabel = (type?: string | null): string => getTypeLabel(type, t);
  const methodLabel = (method?: string | null): string => getPaymentLabel(method, t);

  const [visible, setVisible] = useState<Record<ColumnKey, boolean>>(loadVisibleColumns);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(new Set());

  useEffect(() => {
    try {
      window.localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(visible));
    } catch {
      // Private mode / quota: column choice just won't persist.
    }
  }, [visible]);

  // Pagination/filter changes bring a new page of rows: drop selections
  // that are no longer on screen so the bulk bar never acts on ghosts.
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const present = new Set(rows.map((row) => row.id));
      const kept = [...prev].filter((id) => present.has(id));
      return kept.length === prev.size ? prev : new Set(kept);
    });
  }, [rows]);

  const visibleCount = useMemo(() => COLUMN_DEFS.filter((col) => visible[col.key]).length, [visible]);
  const allSelected = rows.length > 0 && rows.every((row) => selectedIds.has(row.id));
  const someSelected = selectedIds.size > 0 && !allSelected;

  const toggleOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(rows.map((row) => row.id)));
  };
  const toggleColumn = (key: ColumnKey) => {
    setVisible((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (rows.length === 0) {
    return (
      <EmptyState
        variant="table"
        icon={Activity}
        title={t("cashbox.emptyTitle")}
        message={t("cashbox.noLedgerResults")}
      />
    );
  }

  const selectCheckbox = (row: Transaction) => (
    <input
      type="checkbox"
      checked={selectedIds.has(row.id)}
      onChange={() => toggleOne(row.id)}
      aria-label={t("cashbox.selectRow")}
      className="size-4 shrink-0 cursor-pointer accent-[var(--accent-600)]"
    />
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-sunken/30 px-4 py-2.5 text-[11px] font-bold text-content-secondary">
        <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-accent-500" />
        {t("cashbox.appendOnlyNote")}
        <span className="ms-auto hidden lg:inline-flex">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="h-9 gap-1.5 rounded-lg px-2.5 text-[11px] font-black">
                <SlidersHorizontal size={13} aria-hidden /> {t("cashbox.columnsLabel")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48 rounded-2xl">
              {COLUMN_DEFS.map((col) => (
                <DropdownMenuItem
                  key={col.key}
                  className="gap-2 rounded-xl font-bold"
                  onSelect={(event) => {
                    event.preventDefault();
                    toggleColumn(col.key);
                  }}
                >
                  <span aria-hidden className="flex size-4 items-center justify-center">
                    {visible[col.key] ? <Check size={13} aria-hidden /> : null}
                  </span>
                  {t(col.labelKey)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>

      {selectedIds.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-accent-subtle px-4 py-2 text-[11px] font-black text-content-accent">
          <span>{t("cashbox.selectedMovements", { count: selectedIds.size })}</span>
          <span className="ms-auto flex items-center gap-1">
            {onPrintSelected ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onPrintSelected([...selectedIds])}
                className="h-9 gap-1.5 rounded-lg px-2.5 text-[11px] font-black text-content-accent hover:text-content-accent"
              >
                <Printer size={13} aria-hidden /> {t("cashbox.printSelected")}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setSelectedIds(new Set())}
              aria-label={t("cashbox.clearSelection")}
              title={t("cashbox.clearSelection")}
              className="h-9 w-9 rounded-lg"
            >
              <X size={14} aria-hidden />
            </Button>
          </span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 p-3 lg:hidden">
        {rows.map((row) => {
          const isIn = row.direction === "in";
          const voided = isVoided(row);
          const before = balanceBefore(row);
          const actor = getCreator(row).name;
          const cleanNotes = row.notes ?? "";
          const recipient = row.recipient_name;
          const linked = getLinkedEntity(row);
          const settlementHref = showSettlementLink ? cashSettlementHrefForTransaction(row) : undefined;
          return (
            <article key={row.id} className={cn("min-w-0 rounded-xl border border-line bg-raised p-3", voided && "opacity-60", selectedIds.has(row.id) && "border-accent-500/50")}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {selectCheckbox(row)}
                  <span aria-hidden className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border", isIn ? "border-success-line bg-success-bg text-success-content" : "border-danger-line bg-danger-bg text-danger-content")}>
                    {isIn ? <ArrowUpCircle size={16} /> : <ArrowDownCircle size={16} />}
                  </span>
                  <div className="min-w-0">
                    <div className="break-all font-mono text-sm font-bold tabular-nums text-content" dir="ltr">{row.transaction_no || `#${row.id}`}</div>
                    <div className="break-words text-xs font-bold text-content-secondary">{typeLabel(row.type)}</div>
                  </div>
                </div>
                <span className={cn("cb-money min-w-0 max-w-[52%] text-end font-mono text-sm font-black tabular-nums", voided ? "text-content-disabled line-through" : isIn ? "text-success-content" : "text-danger-content")} dir="ltr">
                  {isIn ? "+" : "−"}{formatCurrency(row.amount)}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-1 gap-1.5 text-[11px] font-bold text-content-secondary min-[380px]:grid-cols-2">
                <Cell label={t("cashbox.balanceBefore")} value={before != null ? formatCurrency(before) : "—"} />
                <Cell label={t("cashbox.balanceAfter")} value={row.balance_after != null ? formatCurrency(row.balance_after) : "—"} />
                <Cell label={t("cashbox.colMethod")} value={methodLabel(row.payment_method)} />
                <Cell label={t("cashbox.auditActor")} value={actor} />
                <Cell label={t("cashbox.colTime")} value={formatDateTimeLocal(row.transaction_date ?? row.created_at)} />
                <Cell label={t("cashbox.auditRef")} value={row.reference_no || row.transaction_no || `#${row.id}`} />
                {recipient ? <Cell label={t("cashbox.recipient")} value={recipient} /> : null}
              </dl>
              {linked ? (
                <div className="mt-2 rounded-lg bg-sunken/40 px-2 py-1.5 text-[11px] font-bold text-content-secondary">
                  <span className="text-content-tertiary">{t("cashbox.linked")}: </span>
                  <span className="break-words text-content">{linked.label}</span>
                </div>
              ) : null}
              {cleanNotes && <p className="mt-2 whitespace-pre-wrap break-words text-xs font-semibold leading-relaxed text-content-secondary"><span className="font-bold text-content-tertiary">{t("cashbox.auditReason")}: </span>{cleanNotes}</p>}
              <div className="mt-3 flex items-center justify-between gap-2">
                {voided ? <Badge variant="danger" className="h-6 text-[10px]">{t("cashbox.voidedStatus")}</Badge> : <span />}
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => onView(row)} className="h-10 gap-1 rounded-lg px-2 text-xs"><Eye size={12} aria-hidden /> {t("cashbox.view")}</Button>
                  {settlementHref ? (
                    <Button asChild variant="ghost" size="icon" className="h-10 w-10 rounded-lg text-content-tertiary hover:text-content-accent">
                      <Link to={settlementHref} aria-label={t("cashbox.settlementForDay")} title={t("cashbox.settlementForDay")}><Scale size={13} aria-hidden /></Link>
                    </Button>
                  ) : null}
                  <Button type="button" variant="ghost" size="icon" onClick={() => onPrint(row.id)} className="h-10 w-10 rounded-lg" aria-label={t("cashbox.print")}><Printer size={13} aria-hidden /></Button>
                  {onVoid && isVoidable(row) ? (
                    <Button type="button" variant="ghost" size="icon" onClick={() => onVoid(row)} className="h-10 w-10 rounded-lg text-danger hover:text-danger" aria-label={t("cashbox.voidAction")} title={t("cashbox.voidAction")}><Ban size={13} aria-hidden /></Button>
                  ) : null}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <div role="region" aria-label={t("cashbox.journalTitle")} tabIndex={0} className="custom-scrollbar hidden max-h-[70vh] overflow-auto lg:block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500/50">
        <table className="w-full border-collapse text-start" style={{ minWidth: `${Math.max(30, visibleCount * 8.5 + 12)}rem` }}>
          <thead className="sticky top-0 z-10">
            <tr className="border-b border-line bg-sunken/90 text-[11px] font-bold text-content backdrop-blur-sm">
              <th scope="col" className="w-10 px-3 py-3 text-content">
                <input
                  type="checkbox"
                  checked={allSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someSelected;
                  }}
                  onChange={toggleAll}
                  aria-label={t("cashbox.selectAllRows")}
                  className="size-4 cursor-pointer accent-[var(--accent-600)]"
                />
              </th>
              {visible.movement && <th scope="col" className="px-3 py-3 text-content text-start">{t("cashbox.colMovement")}</th>}
              {visible.reason && <th scope="col" className="px-3 py-3 text-content text-start">{t("cashbox.auditReason")}</th>}
              {visible.method && <th scope="col" className="px-3 py-3 text-content text-start">{t("cashbox.colMethod")}</th>}
              {visible.balanceBefore && <th scope="col" className="px-3 py-3 text-content text-end">{t("cashbox.balanceBefore")}</th>}
              {visible.balanceAfter && <th scope="col" className="px-3 py-3 text-content text-end">{t("cashbox.balanceAfter")}</th>}
              {visible.time && <th scope="col" className="px-3 py-3 text-content text-start">{t("cashbox.colTime")}</th>}
              {visible.amount && <th scope="col" className="px-3 py-3 text-content text-end">{t("cashbox.colAmount")}</th>}
              {visible.actor && <th scope="col" className="px-3 py-3 text-content text-start">{t("cashbox.auditActor")}</th>}
              {visible.reference && <th scope="col" className="px-3 py-3 text-content text-start">{t("cashbox.auditRef")}</th>}
              <th scope="col" className="px-3 py-3 text-content text-center">{t("cashbox.colActions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {rows.map((row) => {
              const isIn = row.direction === "in";
              const voided = isVoided(row);
              const before = balanceBefore(row);
              const actor = getCreator(row).name;
              const cleanNotes = row.notes ?? "";
              const recipient = row.recipient_name;
              const settlementHref = showSettlementLink ? cashSettlementHrefForTransaction(row) : undefined;
              return (
                <tr key={row.id} className={cn("transition-colors hover:bg-surface-hover/40", voided && "opacity-60", selectedIds.has(row.id) && "bg-accent-subtle/40")}>
                  <td className="px-3 py-3 text-center">{selectCheckbox(row)}</td>
                  {visible.movement && (
                    <td className="px-3 py-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span aria-hidden className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border", isIn ? "border-success-line bg-success-bg text-success-content" : "border-danger-line bg-danger-bg text-danger-content")}>
                          {isIn ? <ArrowUpCircle size={15} /> : <ArrowDownCircle size={15} />}
                        </span>
                        <div className="min-w-0">
                          <div className="break-all font-mono text-sm font-bold tabular-nums text-content" dir="ltr">{row.transaction_no || `#${row.id}`}</div>
                          <div className="break-words text-[12px] font-semibold text-content-tertiary">{typeLabel(row.type)}</div>
                          {voided && <Badge variant="danger" className="mt-1 h-4 px-1.5 text-[8px]">{t("cashbox.voidedStatus")}</Badge>}
                        </div>
                      </div>
                    </td>
                  )}
                  {visible.reason && (
                    <td className="max-w-[18rem] px-3 py-3 text-xs font-semibold leading-relaxed text-content-secondary">
                      <span className="block whitespace-pre-wrap break-words">{cleanNotes || t("cashbox.noNotes")}</span>
                      {recipient ? <span className="mt-1 block text-[10px] font-bold text-content-tertiary">{t("cashbox.recipient")}: {recipient}</span> : null}
                    </td>
                  )}
                  {visible.method && (
                    <td className="px-3 py-3"><Badge variant="outline" className="whitespace-nowrap rounded-lg border-line bg-sunken text-[11px] font-bold"><CreditCard size={11} className="me-1 inline" aria-hidden />{methodLabel(row.payment_method)}</Badge></td>
                  )}
                  {visible.balanceBefore && (
                    <td className="px-3 py-3 text-end font-mono text-sm font-bold tabular-nums text-content-secondary" dir="ltr">{before != null ? formatCurrency(before) : "—"}</td>
                  )}
                  {visible.balanceAfter && (
                    <td className="px-3 py-3 text-end font-mono text-sm font-bold tabular-nums text-content" dir="ltr">{row.balance_after != null ? formatCurrency(row.balance_after) : "—"}</td>
                  )}
                  {visible.time && (
                    <td className="px-3 py-3 text-[12px] font-semibold tabular-nums text-content-tertiary"><span className="inline-flex items-center gap-1"><Clock size={11} aria-hidden /> <span dir="ltr">{formatDateTimeLocal(row.transaction_date ?? row.created_at)}</span></span></td>
                  )}
                  {visible.amount && (
                    <td className="px-3 py-3 text-end"><span className={cn("whitespace-nowrap font-mono text-sm font-bold tabular-nums", voided ? "text-content-disabled line-through" : isIn ? "text-success-content" : "text-danger-content")} dir="ltr">{isIn ? "+" : "−"}{formatCurrency(row.amount)}</span></td>
                  )}
                  {visible.actor && (
                    <td className="px-3 py-3 text-start text-[12px] font-bold text-content-secondary"><span className="inline-flex items-center gap-1"><User size={11} aria-hidden /> {actor}</span></td>
                  )}
                  {visible.reference && (
                    <td className="max-w-[10rem] px-3 py-3 text-[12px] font-semibold text-content-tertiary"><span className="block break-all font-mono tabular-nums" dir="ltr">{row.reference_no || row.transaction_no || `#${row.id}`}</span></td>
                  )}
                  <td className="px-3 py-3 text-center">
                    <div className="flex items-center justify-center gap-1">
                      <Button type="button" variant="ghost" size="icon" onClick={() => onView(row)} className="h-10 w-10 rounded-lg text-content-tertiary hover:text-content-accent" title={t("cashbox.view")} aria-label={t("cashbox.view")}><Eye size={14} aria-hidden /></Button>
                      {settlementHref ? (
                        <Button asChild variant="ghost" size="icon" className="h-10 w-10 rounded-lg text-content-tertiary hover:text-content-accent">
                          <Link to={settlementHref} aria-label={t("cashbox.settlementForDay")} title={t("cashbox.settlementForDay")}><Scale size={14} aria-hidden /></Link>
                        </Button>
                      ) : null}
                      <Button type="button" variant="ghost" size="icon" onClick={() => onPrint(row.id)} className="h-10 w-10 rounded-lg text-content-tertiary hover:text-content-accent" title={t("cashbox.print")} aria-label={t("cashbox.print")}><Printer size={14} aria-hidden /></Button>
                      {onVoid && isVoidable(row) ? (
                        <Button type="button" variant="ghost" size="icon" onClick={() => onVoid(row)} className="h-10 w-10 rounded-lg text-content-tertiary hover:text-danger" title={t("cashbox.voidAction")} aria-label={t("cashbox.voidAction")}><Ban size={14} aria-hidden /></Button>
                      ) : null}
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
    <div className="min-w-0 rounded-lg bg-sunken/40 px-2 py-1.5">
      <dt className="text-[10px] font-bold uppercase tracking-wide text-content-tertiary">{label}</dt>
      <dd className="mt-0.5 break-words font-mono tabular-nums text-content" dir="ltr">{value}</dd>
    </div>
  );
}

function balanceBefore(row: Transaction): number | null {
  if (row.balance_after == null) return null;
  const signed = row.direction === "in" ? row.amount : -row.amount;
  return row.balance_after - signed;
}

export default CashboxJournal;
