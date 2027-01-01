import {
  CheckCircle2, CreditCard, Eye, Lock, Pencil, XCircle, User, Hourglass, CircleDashed, MoveHorizontal,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CurrencyText, DateText } from "@/components/shared/DisplayComponents";
import { categoryColor, categoryIcon, categoryLabel, paymentMethodLabel } from "@/features/expenses";
import type { ExpenseRecord } from "@/types/expenses";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";

interface ExpenseLedgerProps {
  rows: ExpenseRecord[];
  isOwner: boolean;
  /** Raw category value -> the canonical Arabic label the API reported. */
  categoryLabels?: Record<string, string>;
  selectedIds?: string[];
  onToggleSelect?: (id: number | string, checked: boolean) => void;
  onTogglePageSelection?: (checked: boolean, ids: Array<number | string>) => void;
  onView: (exp: ExpenseRecord) => void;
  onEdit: (exp: ExpenseRecord) => void;
  onApprove: (id: number | string) => void;
  onReject: (id: number | string) => void;
}

const STATUS_STYLE: Record<string, string> = {
  approved: "border-success-line bg-success-soft text-success-content",
  pending_audit: "border-warning-line bg-warning-soft text-warning-content",
  rejected: "border-danger-line bg-danger-soft text-danger-content",
  cancelled: "border-danger-line bg-danger-soft text-danger-content",
};

const STATUS_ICON: Record<string, typeof CheckCircle2> = {
  approved: CheckCircle2,
  pending_audit: CircleDashed,
  rejected: XCircle,
  cancelled: XCircle,
};

/** Logical start-side rail that marks a row as awaiting approval. */
const PendingRail = () => (
  <span
    aria-hidden="true"
    className="pointer-events-none absolute start-0 top-2 bottom-2 w-[3px] rounded-full bg-warning"
  />
);

/**
 * The ledger itself: a dense ERP-grade table on md+ screens (with a visible
 * horizontal-scroll cue where the table can overflow) and stacked cards on
 * phones. Pending rows carry a subtle rail on the logical start side; the
 * footer strip totals what the current filter is showing.
 */
export function ExpenseLedger({
  rows,
  isOwner,
  categoryLabels,
  selectedIds = [],
  onToggleSelect,
  onTogglePageSelection,
  onView,
  onEdit,
  onApprove,
  onReject,
}: ExpenseLedgerProps) {
  const { t } = useTranslation("owner");
  const statusLabel = (s?: string) =>
    s === "approved" ? t("expenses.statusApproved") : s === "pending_audit" ? t("expenses.statusPending") : s === "rejected" ? t("expenses.statusRejected") : (s ?? "—");
  /** The canonical label the API reported for a raw category value. */
  const labelArOf = (raw?: string) => categoryLabels?.[raw ?? ""];

  const selectionEnabled = isOwner && Boolean(onToggleSelect);
  const selectedSet = useMemo(() => new Set(selectedIds.map(String)), [selectedIds]);
  const pendingIds = useMemo(
    () =>
      rows
        .filter((row) => row.status === "pending_audit" && row.id != null)
        .map((row) => row.id as number | string),
    [rows],
  );
  const allPendingSelected =
    pendingIds.length > 0 && pendingIds.every((id) => selectedSet.has(String(id)));

  const selectionCheckbox = (exp: ExpenseRecord) => {
    if (!selectionEnabled || exp.id == null) return null;
    const isPending = exp.status === "pending_audit";
    return (
      <label
        className="inline-flex min-h-11 items-center justify-center"
        title={isPending ? t("expenses.bulkSelectRow") : t("expenses.bulkOnlyPending")}
      >
        <Checkbox
          checked={selectedSet.has(String(exp.id))}
          disabled={!isPending}
          onCheckedChange={(checked) => onToggleSelect?.(exp.id as number | string, checked)}
          aria-label={`${t("expenses.bulkSelectRow")}: ${exp.title || String(exp.id)}`}
        />
      </label>
    );
  };

  // What the current filter is worth — shown in the footer strip.
  const { approvedSum, pendingSum, netSum } = useMemo(() => {
    let approved = 0, pending = 0;
    for (const r of rows) {
      const amount = Number(r.amount || 0);
      if (r.status === "approved") approved += amount;
      else if (r.status === "pending_audit") pending += amount;
    }
    return { approvedSum: approved, pendingSum: pending, netSum: approved + pending };
  }, [rows]);

  const actionCluster = (exp: ExpenseRecord) => {
    const isPending = exp.status === "pending_audit";
    const expId = exp.id as number | string;
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <div className="flex items-center gap-0.5 rounded-xl border border-line bg-sunken/70 p-0.5">
          <Button variant="ghost" size="icon" className="h-11 w-11 rounded-lg text-content-tertiary transition-colors hover:bg-raised hover:text-content focus-visible:ring-2 focus-visible:ring-accent/40" onClick={() => onView(exp)} title={t("expenses.viewDetails")} aria-label={t("expenses.viewDetails")}>
            <Eye size={15} aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" className="h-11 w-11 rounded-lg text-content-tertiary transition-colors hover:bg-raised hover:text-content focus-visible:ring-2 focus-visible:ring-accent/40" onClick={() => onEdit(exp)} title={t("expenses.edit")} aria-label={t("expenses.edit")}>
            <Pencil size={14} aria-hidden="true" />
          </Button>
        </div>
        {isPending && isOwner && exp.id != null && (
          <>
            <Button size="sm" className="h-11 rounded-xl border border-success-line bg-success-soft px-3 text-[11px] font-black text-success-content shadow-soft transition-colors hover:bg-success/15 focus-visible:ring-2 focus-visible:ring-success/40" onClick={() => onApprove(expId)}>
              <CheckCircle2 size={13} className="me-1" aria-hidden="true" /> {t("expenses.approve")}
            </Button>
            <Button size="sm" variant="outline" className="h-11 rounded-xl border-danger-line bg-danger-soft px-3 text-[11px] font-black text-danger transition-colors hover:bg-danger/10 focus-visible:ring-2 focus-visible:ring-danger/40" onClick={() => onReject(expId)}>
              <XCircle size={13} className="me-1" aria-hidden="true" /> {t("expenses.reject")}
            </Button>
          </>
        )}
        {isOwner && (
          // Deleting a financial record is refused by the API on purpose, so
          // the affordance is a locked state — not a button that opens a
          // dialog the server can only refuse.
          <span
            role="img"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-sunken/60 text-content-tertiary"
            title={t("expenses.deleteProtected")}
            aria-label={t("expenses.deleteProtected")}
            aria-disabled="true"
          >
            <Lock size={12} aria-hidden="true" />
          </span>
        )}
      </div>
    );
  };

  const statusPill = (s: string) => {
    const Icon = STATUS_ICON[s] ?? CheckCircle2;
    return (
      <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] font-black", STATUS_STYLE[s] || STATUS_STYLE.approved)}>
        <Icon size={11} strokeWidth={2.4} aria-hidden="true" />
        {statusLabel(s)}
      </span>
    );
  };

  const categoryChip = (exp: ExpenseRecord, catColor: string) => (
    <span
      className="rounded-md px-1.5 py-0.5 text-[11px] font-black"
      style={{
        color: catColor,
        backgroundColor: `color-mix(in srgb, ${catColor} 10%, transparent)`,
        border: `1px solid color-mix(in srgb, ${catColor} 28%, transparent)`,
      }}
    >
      {categoryLabel(t, exp.category, labelArOf(exp.category))}
    </span>
  );

  const footerStrip = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-sunken/50 px-4 py-2.5 text-[12px] font-bold text-content-secondary sm:px-5">
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-flex items-center gap-1.5">
          <CheckCircle2 size={11} className="text-success" aria-hidden="true" />
          <span>{t("expenses.ledgerApprovedLabel")}</span>
          <span dir="ltr" className="font-black tabular-nums text-content">{formatCurrency(approvedSum)}</span>
        </span>
        {pendingSum > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="text-line-strong">•</span>
            <Hourglass size={11} className="text-warning" aria-hidden="true" />
            <span>{t("expenses.ledgerPendingLabel")}</span>
            <span dir="ltr" className="font-black tabular-nums text-content">{formatCurrency(pendingSum)}</span>
          </span>
        )}
      </span>
      <span className="inline-flex items-center gap-1.5 tabular-nums">
        <span>{t("expenses.thisPageLabel")}</span>
        <span dir="ltr" className="font-black text-content">{formatCurrency(netSum)}</span>
        <span aria-hidden="true">·</span>
        <span>{rows.length}</span>
        <span>{t("expenses.recordsSuffix")}</span>
      </span>
    </div>
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft">
      {/* Modern ledger header — identity + live count on a branded band */}
      <div className="relative overflow-hidden border-b border-line bg-gradient-to-l from-accent/10 via-raised to-raised px-4 py-3 sm:px-5">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.05]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, currentColor 1px, transparent 0)", backgroundSize: "18px 18px" }} />
        <div className="relative flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-content-accent"><CreditCard size={16} /></span>
            <div>
              <h2 className="text-xs font-black text-content">{t("expenses.ledgerTitle")}</h2>
              <p className="text-[12px] font-bold text-content-tertiary">{rows.length} {t("expenses.recordsSuffix")} · {formatCurrency(netSum)}</p>
            </div>
          </div>
          <Badge variant="outline" className="rounded-full border-accent/30 bg-accent/5 text-[12px] font-black text-content-accent">
            {formatNumber(rows.length)} {t("expenses.recordsSuffix")}
          </Badge>
        </div>
      </div>

      {/* Horizontal-scroll cue — only where the table can actually overflow */}
      <div aria-hidden="true" className="hidden items-center justify-end gap-1.5 border-b border-line bg-sunken/40 px-4 py-1.5 text-content-tertiary md:flex xl:hidden">
        <MoveHorizontal size={12} />
      </div>

      {/* md+ — dense ERP table */}
      <div className="hidden overflow-x-auto md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-line bg-sunken/60 text-[12px] font-black uppercase tracking-[0.18em] text-content-tertiary hover:bg-transparent">
              {selectionEnabled && (
                <TableHead className="w-12">
                  <label className="inline-flex min-h-11 items-center justify-center" title={t("expenses.bulkSelectPage")}>
                    <Checkbox
                      checked={allPendingSelected}
                      disabled={pendingIds.length === 0}
                      onCheckedChange={(checked) => onTogglePageSelection?.(checked, pendingIds)}
                      aria-label={t("expenses.bulkSelectPage")}
                    />
                  </label>
                </TableHead>
              )}
              <TableHead className="w-40">{t("expenses.fieldExpenseDate")}</TableHead>
              <TableHead>{t("expenses.colExpense")}</TableHead>
              <TableHead className="w-32">{t("expenses.paymentShort")}</TableHead>
              <TableHead className="w-32">{t("expenses.statusShort")}</TableHead>
              <TableHead className="w-36 text-end">{t("expenses.amountLabel")}</TableHead>
              <TableHead className="w-72 text-end">{t("expenses.colActions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((exp, idx) => {
              const CatIcon = categoryIcon(exp.category, labelArOf(exp.category));
              const catColor = categoryColor(exp.category, labelArOf(exp.category));
              const s = String(exp.status ?? "");
              const isRejected = s === "rejected" || s === "cancelled";
              const isPending = s === "pending_audit";
              return (
                <TableRow
                  key={String(exp.id)}
                  className={cn(
                    "group border-b border-line transition-colors focus-within:bg-accent-soft/40 hover:bg-accent-soft/40",
                    idx % 2 === 1 && "bg-sunken/40",
                    isPending && "bg-warning-soft/60",
                    exp.id != null && selectedSet.has(String(exp.id)) && "bg-accent-soft/70",
                    isRejected && "opacity-60",
                  )}
                >
                  {selectionEnabled && <TableCell className="w-12">{selectionCheckbox(exp)}</TableCell>}
                  <TableCell className="relative whitespace-nowrap text-[11px] font-bold tabular-nums text-content-secondary">
                    {isPending && <PendingRail />}
                    <DateText value={exp.expense_date} />
                  </TableCell>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line" style={{ backgroundColor: `color-mix(in srgb, ${catColor} 12%, transparent)`, color: catColor }}>
                        <CatIcon size={17} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className={cn("truncate text-[13px] font-black text-content", isRejected && "line-through decoration-danger")}>{exp.title}</p>
                        <div className="mt-1 flex items-center gap-1.5">
                          {categoryChip(exp, catColor)}
                          {exp.recipient_name ? <span className="inline-flex items-center gap-1 truncate text-[12px] font-semibold text-content-secondary"><User size={9} aria-hidden="true" />{exp.recipient_name}</span> : null}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-[11px] font-bold text-content-secondary">
                    <span className="inline-flex items-center gap-1.5"><CreditCard size={11} className="text-content-tertiary" aria-hidden="true" />{paymentMethodLabel(t, exp.payment_method)}</span>
                  </TableCell>
                  <TableCell>{statusPill(s)}</TableCell>
                  <TableCell className="text-end">
                    <span className={cn("text-[14px] font-black tabular-nums tracking-tight", isRejected ? "text-content-tertiary line-through" : "text-danger")}>
                      <CurrencyText value={exp.amount} tone={isRejected ? "muted" : "danger"} />
                    </span>
                  </TableCell>
                  <TableCell>{actionCluster(exp)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* <md — stacked cards */}
      <div className="space-y-3 p-3 md:hidden">
        <AnimatePresence>
          {rows.map((exp, i) => {
            const CatIcon = categoryIcon(exp.category, labelArOf(exp.category));
            const catColor = categoryColor(exp.category, labelArOf(exp.category));
            const s = String(exp.status ?? "");
            const isRejected = s === "rejected" || s === "cancelled";
            const isPending = s === "pending_audit";
            return (
              <motion.div
                key={String(exp.id)}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, delay: i * 0.02 }}
                className={cn("relative rounded-2xl border border-line bg-raised p-4 shadow-elev1 transition-shadow hover:shadow-elev2", isPending && "border-warning-line bg-warning-soft/60", exp.id != null && selectedSet.has(String(exp.id)) && "border-accent/50 bg-accent-soft/40", isRejected && "opacity-70")}
              >
                {isPending && <PendingRail />}
                <div className="flex items-start gap-3">
                  {selectionEnabled && selectionCheckbox(exp)}
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `color-mix(in srgb, ${catColor} 12%, transparent)`, color: catColor }}>
                    <CatIcon size={17} aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className={cn("truncate text-[13px] font-black text-content", isRejected && "line-through")}>{exp.title}</p>
                      <span className={cn("shrink-0 text-[12px] font-black tabular-nums", isRejected ? "text-content-tertiary" : "text-danger")}><CurrencyText value={exp.amount} tone={isRejected ? "muted" : "danger"} /></span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] font-bold text-content-secondary">
                      <DateText value={exp.expense_date} />
                      <span aria-hidden="true" className="h-0.5 w-0.5 rounded-full bg-line-strong" />
                      <span>{paymentMethodLabel(t, exp.payment_method)}</span>
                      <span aria-hidden="true" className="h-0.5 w-0.5 rounded-full bg-line-strong" />
                      {statusPill(s)}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      {categoryChip(exp, catColor)}
                      {exp.recipient_name ? <span className="inline-flex items-center gap-1 truncate text-[11px] font-semibold text-content-secondary"><User size={9} aria-hidden="true" />{exp.recipient_name}</span> : null}
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-end border-t border-line pt-3">
                  {actionCluster(exp)}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
        {footerStrip}
      </div>

      {/* md+ footer strip */}
      <div className="hidden md:block">{footerStrip}</div>
    </div>
  );
}
