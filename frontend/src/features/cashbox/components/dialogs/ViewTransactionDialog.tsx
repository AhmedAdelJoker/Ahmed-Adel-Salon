import { Link, useNavigate } from "react-router-dom";
import { ArrowDownCircle, ArrowUpCircle, Clock, Download, FileText, Scale, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn, formatCurrency } from "@/lib/core/utils";
import { salonDayKey } from "@/lib/format/salonTime";
import { staticURL } from "@/services/api";
import {
  cashSettlementHrefForTransaction,
  formatSalonDateTime,
  getCreator,
  getLinkedEntity,
  getRoleMeta,
  getTypeLabel,
  isVoided,
} from "@/features/cashbox/utils/cashboxHelpers";
import type { Transaction } from "@/types/cashbox";

/**
 * The transaction detail dialog (read-only view of one movement).
 *
 * Controlled by the page: `viewTx`/`isViewOpen` are read by both tabs' row
 * handlers and by `confirmVoid` (which closes this dialog after a void), so
 * the state stays in the page. `navigate` is internal because the linked-
 * entity jump is the only routing this dialog does.
 */
export function ViewTransactionDialog({
  open,
  onOpenChange,
  transaction,
  onPrintReceipt,
  canViewSettlement,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transaction: Transaction | null;
  onPrintReceipt: (id: number | string) => void;
  canViewSettlement: boolean;
}) {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-lg flex-col overflow-hidden rounded-2xl bg-raised p-0">
        <DialogTitle className="sr-only">{t("cashbox.txDetails")}</DialogTitle>
        <DialogDescription className="sr-only">{t("cashbox.txDetails")}</DialogDescription>
        {transaction ? (
          (() => {
            const creator = getCreator(transaction);
            const roleMeta = getRoleMeta(creator.role);
            const linked = getLinkedEntity(transaction);
            const cleanNotes = transaction.notes ?? "";
            const recipient = transaction.recipient_name;
            const isIn = transaction.direction === "in";
            const txTypeLabel = getTypeLabel(transaction.type, t);
            const settlementDay = salonDayKey(transaction.transaction_date ?? transaction.created_at);
            const settlementHref = canViewSettlement ? cashSettlementHrefForTransaction(transaction) : undefined;
            return (
              <>
                <div className={cn("relative shrink-0 overflow-hidden border-b p-5", isIn ? "border-success-line bg-success-bg" : "border-danger-line bg-danger-bg")}>
                  <div className="relative flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-raised shadow-sm">
                      {isIn ? <ArrowUpCircle size={20} className="text-success-content" aria-hidden /> : <ArrowDownCircle size={20} className="text-danger-content" aria-hidden />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="break-all font-mono text-sm font-bold tabular-nums text-content" dir="ltr">{transaction.transaction_no || `#${transaction.id}`}</div>
                      <div className="truncate text-xs font-bold text-content-secondary">{txTypeLabel}</div>
                    </div>
                    <Badge variant={isIn ? "success" : "danger"} className="shrink-0 rounded-full px-3 py-1 text-[11px] font-black uppercase">
                      {isIn ? t("cashbox.tabIn") : t("cashbox.tabOut")}
                    </Badge>
                  </div>
                </div>
                <div className="flex-1 space-y-4 overflow-y-auto p-5">
                  <div className="flex items-center gap-3 rounded-xl border border-line bg-sunken/40 p-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-raised">
                      {creator.avatar ? (
                        <img src={creator.avatar.startsWith("http") ? creator.avatar : `${staticURL}${creator.avatar}`} alt="" className="h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = "none"; }} />
                      ) : (
                        <Users size={16} className="text-content-tertiary" aria-hidden />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-black text-content">{creator.name} <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-black", roleMeta.bg)}>{creator.role}</span></div>
                      <div className="flex items-center gap-1 text-xs font-bold text-content-secondary"><Clock size={13} aria-hidden /> <span dir="ltr">{formatSalonDateTime(transaction.created_at ?? transaction.transaction_date)}</span></div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                    <div className="rounded-xl border border-line bg-sunken/40 p-3">
                      <div className="text-[11px] font-bold text-content-tertiary">{t("cashbox.amount")}</div>
                      <div className={cn("cb-money mt-1 font-mono text-lg font-bold tabular-nums", isIn ? "text-success-content" : "text-danger-content")} dir="ltr">{isIn ? "+" : "-"}{formatCurrency(transaction.amount)}</div>
                    </div>
                    <div className="rounded-xl border border-line bg-sunken/40 p-3">
                      <div className="text-[11px] font-bold text-content-tertiary">{t("cashbox.balanceAfter")}</div>
                      <div className="cb-money mt-1 font-mono text-lg font-bold tabular-nums text-content" dir="ltr">{transaction.balance_after != null ? formatCurrency(transaction.balance_after) : "—"}</div>
                    </div>
                  </div>
                  <div className="space-y-2 rounded-xl border border-line bg-raised p-3 text-xs">
                    <div className="flex justify-between gap-3"><span className="font-bold text-content-secondary">{t("cashbox.typeLabel")}</span><span className="break-words text-end font-black text-content">{txTypeLabel}</span></div>
                    <div className="flex justify-between gap-3"><span className="font-bold text-content-secondary">{t("cashbox.reference")}</span><span className="break-all text-end font-mono font-black tabular-nums text-content" dir="ltr">{transaction.reference_no || "—"}</span></div>
                    <div className="flex justify-between gap-3"><span className="font-bold text-content-secondary">{t("cashbox.date")}</span><span className="break-all text-end font-mono font-bold tabular-nums text-content" dir="ltr">{formatSalonDateTime(transaction.transaction_date ?? transaction.created_at)}</span></div>
                  </div>
                  {linked && (
                    <button type="button" onClick={() => linked.href && navigate(linked.href)} className="flex items-center gap-1 text-xs font-black text-content-accent hover:underline">
                      {t("cashbox.linked")}: {linked.label}
                    </button>
                  )}
                  {settlementHref && settlementDay ? (
                    <Button asChild variant="outline" className="h-10 w-full gap-2 rounded-xl text-xs">
                      <Link to={settlementHref} onClick={() => onOpenChange(false)}>
                        <Scale size={14} aria-hidden /> {t("cashbox.settlementForDayDate", { date: settlementDay })}
                      </Link>
                    </Button>
                  ) : null}
                  <div className="rounded-xl border border-line bg-sunken/40 p-3">
                    <div className="mb-1 flex items-center gap-1 text-[11px] font-bold text-content-tertiary"><FileText size={13} aria-hidden /> {t("cashbox.notes")}</div>
                    <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-content">{cleanNotes || "—"}</p>
                  </div>
                  {recipient && <div className="rounded-xl border border-line bg-sunken/40 p-3 text-xs"><span className="font-bold">{t("cashbox.recipient")}: </span>{recipient}</div>}
                  {isVoided(transaction) && (
                    <div className="space-y-2 rounded-xl border border-danger-line bg-danger-bg p-3 text-xs">
                      <Badge variant="danger">{t("cashbox.voidedStatus")}</Badge>
                      {transaction.void_reason ? (
                        <div className="flex justify-between gap-3"><span className="font-bold text-danger-content/80">{t("cashbox.voidReasonLabel")}</span><span className="break-words text-end font-black text-danger-content">{transaction.void_reason}</span></div>
                      ) : null}
                      {transaction.voided_by_user?.full_name || transaction.voided_by_user?.username ? (
                        <div className="flex justify-between gap-3"><span className="font-bold text-danger-content/80">{t("cashbox.voidedBy")}</span><span className="break-words text-end font-black text-danger-content">{transaction.voided_by_user.full_name || transaction.voided_by_user.username}</span></div>
                      ) : null}
                      {transaction.voided_at ? (
                        <div className="flex justify-between gap-3"><span className="font-bold text-danger-content/80">{t("cashbox.voidedAt")}</span><span className="break-all text-end font-mono font-bold tabular-nums text-danger-content" dir="ltr">{formatSalonDateTime(transaction.voided_at)}</span></div>
                      ) : null}
                    </div>
                  )}
                </div>
                <div className="flex gap-2 border-t border-line p-4">
                  <Button variant="outline" onClick={() => onOpenChange(false)} className="h-10 flex-1 rounded-xl text-xs">{t("cashbox.close")}</Button>
                  <Button onClick={() => void onPrintReceipt(transaction.id)} className="h-10 flex-1 gap-1 rounded-xl bg-accent-600 text-[12px] text-content-inverse hover:bg-accent-700"><Download size={12} aria-hidden /> {t("cashbox.pdf")}</Button>
                </div>
              </>
            );
          })()
        ) : null}
      </DialogContent>
    </Dialog>
  );
}