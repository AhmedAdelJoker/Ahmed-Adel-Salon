import { useState } from "react";
import { CheckCircle2, Clock3, LockKeyhole, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import type { ExpenseEditRequest, LockedExpenseMonth } from "@/features/expenses/hooks/useExpensesData";

interface ExpenseApprovalsPanelProps {
  requests: ExpenseEditRequest[];
  lockedMonths: LockedExpenseMonth[];
  reviewBusy: number | string | null;
  canReview: boolean;
  onDecide: (id: number | string, approve: boolean, note?: string) => void;
  onApproveMonth: (year: number, month: number) => void;
  onReopenMonth: (year: number, month: number) => void;
}

const fieldLabels: Record<string, string> = {
  title: "title",
  amount: "amount",
  category: "category",
  description: "description",
  recipient_name: "recipient_name",
  payment_method: "payment_method",
  expense_date: "expense_date",
  invoice_image_url: "invoice_image_url",
  internal_notes: "internal_notes",
};

function displayValue(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 100 ? formatCurrency(value) : formatNumber(value);
  }
  return String(value);
}

/** Approval surface for expense edits + month immutability.
 *  Modern card-based layout, token-driven, responsive. */
export function ExpenseApprovalsPanel({
  requests,
  lockedMonths,
  reviewBusy,
  canReview,
  onDecide,
  onApproveMonth,
  onReopenMonth,
}: ExpenseApprovalsPanelProps) {
  const { t } = useTranslation("owner");
  const [monthDraft, setMonthDraft] = useState(() => {
    // Only ended months can be approved — default to the previous month.
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const maxMonth = (() => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  })();

  if (!canReview && requests.length === 0 && lockedMonths.length === 0) return null;

  const approveMonth = () => {
    const [y, m] = monthDraft.split("-").map(Number);
    if (y && m >= 1 && m <= 12) onApproveMonth(y, m);
  };

  return (
    <section className="space-y-4" aria-label={t("expenses.editRequestsTitle")}>
      {/* Pending edit requests */}
      <div className="overflow-hidden rounded-[1.75rem] border border-line bg-raised shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle bg-gradient-to-br from-accent/10 via-raised to-raised p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-content-accent">
              <ShieldCheck size={20} />
            </span>
            <div>
              <h2 className="flex items-center gap-2 text-sm font-black text-content">
                {t("expenses.editRequestsTitle")}
                {requests.length > 0 && (
                  <Badge className="rounded-full bg-warning-soft text-warning-content text-[9px] font-black">
                    {formatNumber(requests.length)}
                  </Badge>
                )}
              </h2>
              <p className="mt-0.5 text-[11px] font-bold text-content-tertiary">{t("expenses.editRequestsSubtitle")}</p>
            </div>
          </div>
          <Badge variant="outline" className="rounded-full gap-1.5 text-[10px] font-black text-content-secondary">
            <Clock3 size={12} /> {formatNumber(requests.length)}
          </Badge>
        </div>

        {requests.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <CheckCircle2 size={26} className="text-success/60" />
            <p className="text-xs font-black text-content-tertiary">{t("expenses.noEditRequests")}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 p-4 lg:grid-cols-2">
            {requests.map((req) => {
              const changes = Object.keys(req.requested_values || {}).filter((k) => k in fieldLabels);
              const busy = reviewBusy === req.id;
              return (
                <article key={req.id} className="rounded-2xl border border-line bg-sunken/30 p-4 transition-all hover:border-accent/40 hover:shadow-soft">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-content">{req.expense_title || `#${req.expense_id}`}</p>
                      <p className="mt-0.5 text-[10px] font-bold text-content-tertiary">
                        {t("expenses.editRequestedBy")}: <span className="text-content">{req.requested_by_name || `#${req.requested_by_user_id}`}</span>
                      </p>
                    </div>
                    <Badge variant="outline" className="rounded-full text-[9px] font-black">#{req.id}</Badge>
                  </div>

                  <div className="mt-3 rounded-xl border border-warning-line bg-warning-soft/60 p-3">
                    <p className="text-[9px] font-black uppercase tracking-widest text-warning-content">{t("expenses.editReasonLabel")}</p>
                    <p className="mt-1 text-xs font-bold leading-relaxed text-content">{req.reason}</p>
                    {req.notes && <p className="mt-1 text-[10px] font-bold text-content-tertiary">{req.notes}</p>}
                  </div>

                  {changes.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {changes.map((key) => (
                        <div key={key} className="flex items-center justify-between gap-2 rounded-lg bg-raised px-3 py-1.5 text-[11px]">
                          <span className="font-black text-content-secondary">{fieldLabels[key]}</span>
                          <span className="flex items-center gap-2 font-bold">
                            <span className="text-danger line-through">{displayValue(req.old_values?.[key])}</span>
                            <span className="text-muted">→</span>
                            <span className="text-success">{displayValue(req.requested_values?.[key])}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {canReview && (
                    <div className="mt-4 flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => onDecide(req.id, false)}
                        className="h-9 flex-1 rounded-xl border-danger-line font-black text-danger hover:bg-danger-soft/50"
                      >
                        {busy ? <RefreshCw size={12} className="animate-spin" /> : <XCircle size={12} />} {t("expenses.rejectEdit")}
                      </Button>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => onDecide(req.id, true)}
                        className="h-9 flex-1 rounded-xl font-black text-success-foreground"
                      >
                        {busy ? <RefreshCw size={12} className="animate-spin" /> : <CheckCircle2 size={12} />} {t("expenses.approveEdit")}
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Month approval / immutability */}
      <div className="overflow-hidden rounded-[1.75rem] border border-line bg-raised shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle bg-gradient-to-br from-info/10 via-raised to-raised p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-info/25 bg-info/10 text-info">
              <LockKeyhole size={20} />
            </span>
            <div>
              <h2 className="text-sm font-black text-content">{t("expenses.monthsTitle")}</h2>
              <p className="mt-0.5 text-[11px] font-bold text-content-tertiary">{t("expenses.monthsSubtitle")}</p>
            </div>
          </div>
        </div>
        <div className="p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex-1 space-y-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-content-tertiary">{t("expenses.approveMonth")}</span>
              <input
                type="month"
                value={monthDraft}
                max={maxMonth}
                onChange={(e) => setMonthDraft(e.target.value)}
                className="h-11 w-full rounded-xl border border-line bg-sunken px-3 text-sm font-black text-content outline-none focus:border-accent"
              />
            </label>
            {canReview && (
              <Button onClick={approveMonth} disabled={!!reviewBusy} className="h-11 rounded-xl px-5 font-black">
                <LockKeyhole size={14} className="me-1.5" /> {t("expenses.approveMonth")}
              </Button>
            )}
          </div>

          <div className="mt-4">
            <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-content-tertiary">{t("expenses.lockedMonths")}</p>
            {lockedMonths.length === 0 ? (
              <p className="text-xs font-bold text-content-tertiary">{t("expenses.noLockedMonths")}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {lockedMonths.map((m) => (
                  <div key={m.key} className={cn("flex items-center gap-2 rounded-full border border-line bg-sunken px-3 py-1.5 text-[11px] font-black text-content")}>
                    <LockKeyhole size={11} className="text-danger" />
                    {m.key}
                    {canReview && (
                      <button
                        type="button"
                        onClick={() => onReopenMonth(m.year, m.month)}
                        disabled={!!reviewBusy}
                        className="ms-1 text-[9px] font-black text-accent hover:underline"
                        aria-label={t("expenses.reopenMonth")}
                      >
                        {t("expenses.reopenMonth")}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export default ExpenseApprovalsPanel;
