import { useEffect, useState } from "react";
import { FileText, Clock, Calendar, Wallet, ShieldCheck, ArrowUpRight, Eye, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency } from "@/lib/core/utils";
import api from "@/services/api";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import { CurrencyText, DateText } from "@/components/shared/DisplayComponents";
import { categoryColor, categoryLabel, expenseStatusLabel, paymentMethodLabel, printExpenseVoucher } from "@/features/expenses";
import { useExpenseReceipt } from "@/features/expenses/hooks/useExpenseReceipt";
import { getIntlLocale, isRTL } from "@/lib/format/locale";
import type { ExpenseHistory, ExpenseRecord } from "@/types/expenses";
import {
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

interface ExpenseDetailsPanelProps {
  viewItem: ExpenseRecord | null;
  canEdit: boolean;
  /** Raw category value -> the canonical Arabic label the API reported. */
  categoryLabels?: Record<string, string>;
  onClose: () => void;
  onEdit: (item: ExpenseRecord) => void;
  onNavigate: (href: string) => void;
}

export function ExpenseDetailsPanel({
  viewItem,
  canEdit,
  categoryLabels,
  onClose,
  onEdit,
  onNavigate,
}: ExpenseDetailsPanelProps) {
  const { t, i18n } = useTranslation("owner");
  // The base language tag — the locale table knows "ar" and "en", not "ar-EG".
  const docLang = (i18n.resolvedLanguage || i18n.language || "ar").split("-")[0].toLowerCase();
  const locale = getIntlLocale(docLang);
  const docDir = isRTL(docLang) ? "rtl" : "ltr";
  const createdBy = (viewItem?.created_by as Record<string, unknown>) || {};
  const createdByUser = (viewItem?.created_by_user as Record<string, unknown>) || {};
  const creatorName = String(createdBy.full_name || createdByUser.full_name || createdBy.username || t("expenses.creatorUnknown"));
  const creatorRole = String(createdBy.role || createdByUser.role || t("expenses.creatorRoleFallback"));
  const creatorInitial = String(((createdBy.full_name as string) || (createdByUser.full_name as string) || viewItem?.recipient_name || t("expenses.creatorInitialFallback"))[0]);
  const roleUpper = creatorRole.toUpperCase();
  const statusLabel = expenseStatusLabel(t, viewItem?.status);
  const statusBadge = viewItem?.status === "approved"
    ? { label: statusLabel, cls: "bg-success" }
    : viewItem?.status === "pending_audit"
      ? { label: statusLabel, cls: "bg-warning" }
      : { label: statusLabel, cls: "bg-danger" };

  const invoiceSource = viewItem?.invoice_image_url ? String(viewItem.invoice_image_url) : "";
  const invoiceIsPdf = /\.pdf(?:[?#]|$)/i.test(invoiceSource);
  const { href: invoiceUrl, loading: invoiceLoading, error: invoiceError, retry: retryInvoice } = useExpenseReceipt(invoiceSource || undefined);

  const [history, setHistory] = useState<ExpenseHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const expenseId = viewItem?.id;
  useEffect(() => {
    if (expenseId == null) {
      setHistory(null);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(false);
    api.get(`/expenses/${expenseId}/history`)
      .then((response) => { if (!cancelled) setHistory(response.data || null); })
      .catch(() => { if (!cancelled) { setHistory(null); setHistoryError(true); } })
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [expenseId]);

  const HISTORY_ACTIONS: Record<string, string> = {
    expense_owner_updated: "ownerUpdated",
    approve_expense: "approved",
    reject_expense: "rejected",
    expense_edit_requested: "requested",
    expense_edit_manager_approved: "managerApproved",
    expense_edit_manager_rejected: "managerRejected",
    expense_edit_approved: "editApproved",
    expense_edit_rejected: "editRejected",
  };
  const REQUEST_STATUS: Record<string, { key: string; cls: string }> = {
    pending_manager: { key: "pendingManager", cls: "border-warning-line bg-warning-soft text-warning-content" },
    pending: { key: "pendingManager", cls: "border-warning-line bg-warning-soft text-warning-content" },
    pending_owner: { key: "pendingOwner", cls: "border-info-line bg-info-soft text-info-content" },
    approved: { key: "approved", cls: "border-success-line bg-success-soft text-success" },
    rejected: { key: "rejected", cls: "border-danger-line bg-danger-soft text-danger" },
    processing: { key: "processing", cls: "border-line bg-sunken text-content-secondary" },
  };
  const FIELD_KEYS: Record<string, string> = {
    title: "title",
    amount: "amount",
    category: "category",
    description: "description",
    recipient_name: "recipientName",
    payment_method: "paymentMethod",
    expense_date: "expenseDate",
    invoice_image_url: "invoice",
    internal_notes: "internalNotes",
  };
  const fieldText = (key: string, value: unknown) => {
    if (value == null || value === "") return "—";
    if (key === "amount") return formatCurrency(Number(value));
    if (key === "payment_method") return paymentMethodLabel(t, value);
    return String(value);
  };

  const handlePrintVoucher = () => {
    if (!viewItem) return;
    // The voucher is a standalone A5 document: it follows the reader's
    // language and direction, and it prints through the shared engine.
    try {
      printExpenseVoucher(t, {
        item: viewItem,
        locale: docLang,
        direction: docDir,
        dateLocale: locale,
        categoryLabels,
      });
    } catch {
      toast.error(t("expenses.printFailed"));
    }
  };

  return (
    <>
      <div className="relative overflow-hidden bg-gradient-to-br from-accent-strong via-accent to-accent-strong p-6 text-content-on-accent">
        <div aria-hidden="true" className="absolute -start-10 -top-10 h-32 w-32 rounded-full bg-content-on-accent/5" />
        <div aria-hidden="true" className="absolute -end-10 -bottom-10 h-24 w-24 rounded-full bg-content-on-accent/5" />
        <div className="relative flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-content-on-accent/10 bg-content-on-accent/10">
              <FileText size={22} aria-hidden="true" />
            </div>
            <div>
              <DialogTitle className="text-lg font-black leading-tight text-content-on-accent">{viewItem?.title || t("expenses.detailsTitleFallback")}</DialogTitle>
              <DialogDescription className="text-xs font-bold text-content-on-accent/75">{t("expenses.readOnlyNotice")}</DialogDescription>
            </div>
          </div>
          <Badge className={cn("rounded-full px-3 py-1 text-[12px] font-black border-0 shrink-0", statusBadge.cls)}>
            {statusBadge.label}
          </Badge>
        </div>
      </div>
      {viewItem ? (
        <div className="p-6 space-y-4 max-h-[65vh] overflow-y-auto">
          {/* Creator */}
          <div className="rounded-2xl border border-line bg-gradient-to-br from-sunken to-raised p-4 flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-xs font-black text-primary-foreground">
              {creatorInitial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-black text-content truncate">
                {creatorName}
              </div>
              <div className="flex items-center gap-2 mt-1">
                <Badge className={cn("h-5 rounded-full border-0 px-2 text-[11px] font-black", roleUpper === "OWNER" ? "bg-primary text-primary-foreground" : roleUpper === "MANAGER" ? "bg-accent/15 text-content-accent" : "bg-sunken text-content-secondary")}>
                  {creatorRole}
                </Badge>
                <span className="text-[11px] font-bold text-content-secondary flex items-center gap-1"><Clock size={10} /><DateText value={viewItem.created_at as string} /></span>
              </div>
            </div>
            <div className="text-[12px] font-black text-content-secondary">{t("expenses.creatorLabel")}</div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-sunken border border-line p-4 min-w-0">
              <div className="text-[11px] font-black text-content-secondary mb-1">{t("expenses.amountLabel")}</div>
              <div className="text-lg font-black text-content truncate"><CurrencyText value={viewItem.amount} /></div>
              <div className="text-[11px] font-bold text-content-secondary truncate">{paymentMethodLabel(t, viewItem.payment_method)}</div>
            </div>
            <div className="rounded-2xl bg-sunken border border-line p-4">
              <div className="text-[11px] font-black text-content-secondary mb-1">{t("expenses.categoryLabel")}</div>
              <div className="text-sm font-black text-content flex items-center gap-2">
                <span className="h-7 w-7 rounded-lg flex items-center justify-center text-white text-xs" style={{ backgroundColor: categoryColor(viewItem.category, categoryLabels?.[viewItem.category ?? ""]) }}>{String(viewItem.category || "?")[0]}</span>
                {categoryLabel(t, viewItem.category, categoryLabels?.[viewItem.category ?? ""])}
              </div>
              {viewItem.recipient_name ? <div className="text-[11px] font-bold text-content-secondary mt-1 truncate">{t("expenses.recipientLabel")} {String(viewItem.recipient_name)}</div> : null}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-raised border border-line p-3 min-w-0">
              <div className="text-[11px] font-black text-content-secondary uppercase">{t("expenses.dateLabel")}</div>
              <div className="font-black text-content mt-1 flex items-center gap-1.5"><Calendar size={12} /><DateText value={viewItem.expense_date as string} /></div>
            </div>
            <div className="rounded-xl bg-raised border border-line p-3">
              <div className="text-[11px] font-black text-content-secondary uppercase">{t("expenses.paymentMethodLabel")}</div>
              <div className="font-black text-content mt-1">{paymentMethodLabel(t, viewItem.payment_method)}</div>
            </div>
          </div>

          {/* Reference + Cashbox linkage */}
          {(viewItem.reference_type || viewItem.reference_id) && (
            <div className="space-y-2 rounded-2xl border border-info-line bg-info-soft/50 p-4">
              <div className="flex items-center gap-2 text-[12px] font-black text-info-content"><ArrowUpRight size={12} aria-hidden="true" /> {t("expenses.linkedTo")}</div>
              <div className="flex items-center gap-2">
                <Badge className="rounded-full border border-info-line bg-info-soft text-[12px] font-black text-info-content">{String(viewItem.reference_type)}</Badge>
                <span className="text-sm font-black tabular-nums text-content">#{String(viewItem.reference_id)}</span>
                <button onClick={() => {
                  const ty = String(viewItem.reference_type);
                  const id = String(viewItem.reference_id);
                  if (ty === "payroll") onNavigate(`/owner/payroll?employeeId=${id}`);
                  else if (ty === "invoice") onNavigate(`/invoices`);
                  else if (ty === "product") onNavigate(`/inventory`);
                  else if (ty === "booking") onNavigate(`/bookings`);
                }} className="me-auto inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-black text-info-content hover:bg-info/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/40">{t("expenses.openReference")}</button>
              </div>
            </div>
          )}
          <div className="rounded-xl border border-line bg-sunken/30 p-3 flex items-center gap-2">
            <Wallet size={14} className="text-content-secondary" />
            <span className="text-xs font-bold text-content-secondary">{t("expenses.cashboxMovement")}</span>
            <span className="font-black text-xs text-content">EXP-{String(viewItem.id)}</span>
            <button onClick={() => onNavigate("/owner/cashbox")} className="me-auto inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-black text-accent hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40">{t("expenses.viewInCashbox")}</button>
          </div>

          {viewItem.description ? (
            <div className="space-y-2">
              <div className="text-[12px] font-black text-content-secondary">{t("expenses.descriptionLabel")}</div>
              <div className="rounded-2xl border border-line bg-sunken/50 p-4">
                <p className="text-sm font-bold leading-relaxed text-content whitespace-pre-wrap">{String(viewItem.description)}</p>
              </div>
            </div>
          ) : null}
          {viewItem.internal_notes ? (
            <div className="space-y-2">
              <div className="text-[12px] font-black text-warning-content flex items-center gap-1"><ShieldCheck size={12} /> {t("expenses.internalNotesLabel")}</div>
              <div className="rounded-2xl border border-warning/30 bg-warning-soft p-4">
                <p className="text-sm font-bold leading-relaxed text-warning-content whitespace-pre-wrap">{String(viewItem.internal_notes)}</p>
              </div>
            </div>
          ) : null}
          {viewItem.invoice_image_url ? (
            <div className="space-y-2">
              <div className="text-[12px] font-black text-content-secondary">{t("expenses.invoiceLabel")}</div>
              {invoiceLoading ? (
                <p role="status" className="rounded-2xl border border-line bg-sunken p-4 text-xs font-bold text-content-secondary">
                  {t("expenses.invoiceLoading")}
                </p>
              ) : invoiceError || !invoiceUrl ? (
                <div className="rounded-2xl border border-danger-line bg-danger-soft p-4">
                  <p className="text-xs font-bold text-danger-content">{t("expenses.invoiceUnavailable")}</p>
                  <Button type="button" variant="outline" size="sm" onClick={retryInvoice} className="mt-2 min-h-11">
                    {t("expenses.retry")}
                  </Button>
                </div>
              ) : (
                <>
                  {invoiceIsPdf ? (
                    <a href={invoiceUrl} target="_blank" rel="noreferrer" className="flex min-h-28 items-center gap-3 rounded-2xl border border-line bg-sunken p-4 transition-colors hover:border-accent/40">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-danger-line bg-danger-soft text-danger-content"><FileText size={22} aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-black text-content">{t("expenses.pdfInvoice")}</span>
                        <span className="mt-1 block text-[11px] font-bold text-content-secondary">{t("expenses.openInvoiceNewTab")}</span>
                      </span>
                      <ArrowUpRight size={16} aria-hidden="true" className="text-content-tertiary" />
                    </a>
                  ) : (
                    <a href={invoiceUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-2xl border border-line transition-opacity hover:opacity-90">
                      <img src={invoiceUrl} alt={t("expenses.invoicePreview", { title: viewItem.title || "" })} className="max-h-64 w-full object-contain bg-sunken" onError={(event) => { event.currentTarget.style.display = "none"; }} />
                    </a>
                  )}
                  <a href={invoiceUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-xl px-3 text-xs font-black text-accent hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40">
                    {t("expenses.openInvoiceNewTab")}
                  </a>
                </>
              )}
            </div>
          ) : null}
          {viewItem.receipt_text ? (
            <div className="space-y-2">
              <div className="text-[12px] font-black text-content-secondary flex items-center gap-1"><FileText size={12} /> {t("expenses.receiptTextLabel")}</div>
              <p dir="auto" className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-line bg-sunken p-4 text-xs font-bold leading-relaxed text-content-secondary">{String(viewItem.receipt_text)}</p>
            </div>
          ) : null}
          <div className="rounded-2xl bg-warning-soft border border-warning-line p-3 flex gap-3">
            <div className="h-8 w-8 rounded-lg border border-warning-line bg-warning-soft text-warning-content flex items-center justify-center shrink-0"><Eye size={14} aria-hidden="true" /></div>
            <p className="text-[11px] font-bold leading-relaxed text-warning-content">{t("expenses.readOnlyEditNote", { edit: t("expenses.edit") })}</p>
          </div>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="h-11 rounded-xl px-4 font-black" onClick={handlePrintVoucher} title={t("expenses.printVoucher")} aria-label={t("expenses.printVoucher")}>
              <Printer size={15} />
            </Button>
            <Button variant="outline" className="flex-1 h-11 rounded-xl font-black" onClick={onClose}>{t("expenses.close")}</Button>
            {canEdit && <Button className="h-11 flex-1 rounded-xl font-black shadow-accent" onClick={() => { onClose(); onEdit(viewItem); }}>{t("expenses.edit")} <FileText size={14} className="me-2" aria-hidden="true" /></Button>}
          </div>
        </div>
      ) : null}
    </>
  );
}
