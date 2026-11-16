import {
  CheckCircle2, Copy, CreditCard, Eye, FileText, Pencil, Trash2, XCircle, User, Hourglass, CircleDashed,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CurrencyText, DateText } from "@/components/shared/DisplayComponents";
import { PAYMENT_METHODS, CATEGORY_COLORS, CATEGORY_ICONS } from "@/features/expenses/constants";
import type { ExpenseRecord } from "@/types/expenses";
import { cn, formatCurrency } from "@/lib/core/utils";

interface ExpenseLedgerProps {
  rows: ExpenseRecord[];
  isOwner: boolean;
  onView: (exp: ExpenseRecord) => void;
  onEdit: (exp: ExpenseRecord) => void;
  onDuplicate: (exp: ExpenseRecord) => void;
  onApprove: (id: number | string) => void;
  onReject: (id: number | string) => void;
  onDelete: (id: number | string) => void;
}

const STATUS_STYLE: Record<string, string> = {
  approved: "border-success/30 bg-success-soft text-success",
  pending_audit: "border-warning/30 bg-warning-soft text-warning",
  rejected: "border-danger/30 bg-danger-soft text-danger",
  cancelled: "border-danger/30 bg-danger-soft text-danger",
};

const STATUS_ICON: Record<string, typeof CheckCircle2> = {
  approved: CheckCircle2,
  pending_audit: CircleDashed,
  rejected: XCircle,
  cancelled: XCircle,
};

/**
 * The ledger itself: a dense ERP-grade table on md+ screens and stacked
 * cards on phones. Every action is one tap away; approval and rejection sit
 * beside each other so the owner never leaves the row to make a decision.
 * The footer strip totals what the filter is showing right now.
 */
export function ExpenseLedger({
  rows,
  isOwner,
  onView,
  onEdit,
  onDuplicate,
  onApprove,
  onReject,
  onDelete,
}: ExpenseLedgerProps) {
  const { t } = useTranslation("owner");
  const statusLabel = (s?: string) =>
    s === "approved" ? t("expenses.statusApproved") : s === "pending_audit" ? t("expenses.statusPending") : s === "rejected" ? t("expenses.statusRejected") : (s ?? "—");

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
      <div className="flex items-center justify-end gap-1">
        <div className="flex items-center gap-0.5 rounded-xl border border-border/60 bg-soft/60 p-0.5">
          <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-muted transition-colors hover:bg-card hover:text-main" onClick={() => onView(exp)} title={t("expenses.viewDetails")} aria-label={t("expenses.viewDetails")}>
            <Eye size={13} />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-muted transition-colors hover:bg-card hover:text-main" onClick={() => onEdit(exp)} title={isOwner ? t("expenses.edit") : t("expenses.viewDetails")} aria-label={isOwner ? t("expenses.edit") : t("expenses.viewDetails")}>
            {isOwner ? <Pencil size={12} /> : <Eye size={13} />}
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-muted transition-colors hover:bg-card hover:text-main" onClick={() => onDuplicate(exp)} title={t("expenses.duplicateBtn")} aria-label={t("expenses.duplicateBtn")}>
            <Copy size={12} />
          </Button>
        </div>
        {isPending && isOwner && exp.id != null && (
          <>
            <Button size="sm" className="h-8 rounded-xl bg-success px-2.5 text-[11px] font-black text-white hover:bg-success/80" onClick={() => onApprove(expId)}>
              <CheckCircle2 size={12} className="ms-1" /> {t("expenses.approve")}
            </Button>
            <Button size="sm" variant="outline" className="h-8 rounded-xl border-danger/30 bg-danger-soft px-2.5 text-[11px] font-black text-danger hover:bg-danger-soft" onClick={() => onReject(expId)}>
              <XCircle size={12} className="ms-1" /> {t("expenses.reject")}
            </Button>
          </>
        )}
        {isOwner && (
          <Button variant="ghost" size="icon" className="h-8 w-8 rounded-xl text-muted transition-colors hover:bg-danger-soft hover:text-danger" onClick={() => onDelete(expId)} title={t("expenses.deleteProtected")} aria-label={t("expenses.deleteProtected")}>
            <Trash2 size={13} />
          </Button>
        )}
      </div>
    );
  };

  const statusPill = (s: string) => {
    const Icon = STATUS_ICON[s] ?? CheckCircle2;
    return (
      <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-black", STATUS_STYLE[s] || STATUS_STYLE.approved)}>
        <Icon size={11} strokeWidth={2.4} />
        {statusLabel(s)}
      </span>
    );
  };

  const categoryChip = (exp: ExpenseRecord, catColor: string) => (
    <span
      className="rounded-md px-1.5 py-0.5 text-[9px] font-black"
      style={{
        color: catColor,
        backgroundColor: `color-mix(in srgb, ${catColor} 10%, transparent)`,
        border: `1px solid color-mix(in srgb, ${catColor} 28%, transparent)`,
      }}
    >
      {exp.category}
    </span>
  );

  const footerStrip = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-soft/40 px-4 py-2 text-[10px] font-bold text-muted sm:px-5">
      <span className="inline-flex items-center gap-1.5">
        <CheckCircle2 size={11} className="text-success" />
        <span>{t("expenses.ledgerApprovedSum", { amount: formatCurrency(approvedSum) })}</span>
        {pendingSum > 0 && (
          <>
            <span className="mx-1 text-border">•</span>
            <Hourglass size={11} className="text-warning" />
            <span>{t("expenses.ledgerPendingSum", { amount: formatCurrency(pendingSum) })}</span>
          </>
        )}
      </span>
      <span className="tabular-nums">{t("expenses.ledgerSummaryLine", { count: rows.length, amount: formatCurrency(netSum) })}</span>
    </div>
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-premium">
      {/* md+ — dense ERP table */}
      <div className="hidden overflow-x-auto md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-border/60 bg-soft/50 text-[10px] font-black uppercase tracking-[0.18em] text-muted">
              <TableHead className="w-40">{t("expenses.fieldExpenseDate")}</TableHead>
              <TableHead>{t("expenses.colExpense")}</TableHead>
              <TableHead className="w-32">{t("expenses.paymentShort")}</TableHead>
              <TableHead className="w-32">{t("expenses.statusShort")}</TableHead>
              <TableHead className="w-36 text-end">{t("expenses.amountLabel")}</TableHead>
              <TableHead className="w-48 text-end">{t("expenses.colActions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((exp, idx) => {
              const CatIcon = CATEGORY_ICONS[exp.category ?? ""] || FileText;
              const catColor = CATEGORY_COLORS[exp.category ?? ""] || "var(--text-muted)";
              const s = String(exp.status ?? "");
              const isRejected = s === "rejected" || s === "cancelled";
              const isPending = s === "pending_audit";
              return (
                <TableRow
                  key={String(exp.id)}
                  className={cn(
                    "group border-b border-border/40 transition-colors hover:bg-primary-soft/40",
                    idx % 2 === 1 && "bg-soft/30",
                    isPending && "bg-warning-soft",
                    isRejected && "opacity-60",
                  )}
                  style={isPending ? { boxShadow: "inset 3px 0 0 var(--warning)" } : undefined}
                >
                  <TableCell className="text-[11px] font-bold tabular-nums text-muted whitespace-nowrap"><DateText value={exp.expense_date} /></TableCell>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/50" style={{ backgroundColor: `color-mix(in srgb, ${catColor} 12%, transparent)`, color: catColor }}>
                        <CatIcon size={17} />
                      </div>
                      <div className="min-w-0">
                        <p className={cn("truncate text-[13px] font-black text-main", isRejected && "line-through decoration-danger")}>{exp.title}</p>
                        <div className="mt-1 flex items-center gap-1.5">
                          {categoryChip(exp, catColor)}
                          {exp.recipient_name ? <span className="inline-flex items-center gap-1 truncate text-[10px] font-semibold text-muted"><User size={9} />{exp.recipient_name}</span> : null}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-[11px] font-bold text-muted whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5"><CreditCard size={11} className="text-muted/60" />{PAYMENT_METHODS.find((m) => m.value === exp.payment_method)?.label || exp.payment_method}</span>
                  </TableCell>
                  <TableCell>{statusPill(s)}</TableCell>
                  <TableCell className="text-end">
                    <span className={cn("text-[14px] font-black tabular-nums tracking-tight", isRejected ? "text-muted line-through" : "text-danger")}>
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
            const CatIcon = CATEGORY_ICONS[exp.category ?? ""] || FileText;
            const catColor = CATEGORY_COLORS[exp.category ?? ""] || "var(--text-muted)";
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
                className={cn("rounded-2xl border border-border bg-card p-4 shadow-sm", isPending && "border-warning/40 bg-warning-soft", isRejected && "opacity-70")}
                style={isPending ? { boxShadow: "inset 3px 0 0 var(--warning)" } : undefined}
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `color-mix(in srgb, ${catColor} 12%, transparent)`, color: catColor }}>
                    <CatIcon size={17} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className={cn("truncate text-[13px] font-black text-main", isRejected && "line-through")}>{exp.title}</p>
                      <span className={cn("shrink-0 text-[12px] font-black tabular-nums", isRejected ? "text-muted" : "text-danger")}><CurrencyText value={exp.amount} tone={isRejected ? "muted" : "danger"} /></span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-muted">
                      <DateText value={exp.expense_date} />
                      <span className="h-0.5 w-0.5 rounded-full bg-border" />
                      <span>{PAYMENT_METHODS.find((m) => m.value === exp.payment_method)?.label}</span>
                      <span className="h-0.5 w-0.5 rounded-full bg-border" />
                      {statusPill(s)}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      {categoryChip(exp, catColor)}
                      {exp.recipient_name ? <span className="inline-flex items-center gap-1 truncate text-[9px] font-semibold text-muted"><User size={9} />{exp.recipient_name}</span> : null}
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-end border-t border-border/40 pt-3">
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
