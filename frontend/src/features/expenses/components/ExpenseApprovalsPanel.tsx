import { useState } from "react";
import { CheckCircle2, Clock3, LockKeyhole, RefreshCw, ShieldCheck, XCircle, UnlockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DateText } from "@/components/shared/DisplayComponents";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import type { ExpenseEditRequest, LockedExpenseMonth } from "@/features/expenses/hooks/useExpensesData";
import { parseDayKey, parseServerStamp, salonDayKey, toDayKey } from "@/lib/format/salonTime";

interface ExpenseApprovalsPanelProps {
  requests: ExpenseEditRequest[];
  lockedMonths: LockedExpenseMonth[];
  /** A failed load, shown instead of a misleading "nothing here". */
  requestsError?: string | null;
  lockedMonthsError?: string | null;
  reviewBusy: number | string | null;
  canReview: boolean;
  currentRole?: string;
  canReopen: boolean;
  currentUserId?: number | string;
  onDecide: (id: number | string, approve: boolean, note?: string) => void;
  onApproveMonth: (year: number, month: number) => void;
  onReopenMonth: (year: number, month: number, reason: string) => Promise<boolean> | void;
}

const fieldLabels: Record<string, string> = {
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

function displayValue(value: unknown, key: string): string {
  if (value == null || value === "") return "—";
  if (key === "amount") {
    const amount = Number(value);
    if (Number.isFinite(amount)) return formatCurrency(amount);
  }
  if (typeof value === "number") return formatNumber(value);
  return String(value);
}

function reopenWindowOpen(month: LockedExpenseMonth): boolean {
  const deadline = parseServerStamp(month.reopen_deadline);
  return month.reopen_allowed !== false && deadline !== null && deadline.getTime() > Date.now();
}

function reopenDaysLeft(month: LockedExpenseMonth): number | null {
  const deadline = parseServerStamp(month.reopen_deadline);
  if (!deadline) return null;
  const remaining = deadline.getTime() - Date.now();
  if (remaining <= 0) return 0;
  return Math.ceil(remaining / 86_400_000);
}

/** Approval surface for expense edits + month immutability.
 *  Modern card-based layout, token-driven, responsive. */
export function ExpenseApprovalsPanel({
  requests,
  lockedMonths,
  requestsError,
  lockedMonthsError,
  reviewBusy,
  canReview,
  currentRole = "",
  canReopen,
  currentUserId,
  onDecide,
  onApproveMonth,
  onReopenMonth,
}: ExpenseApprovalsPanelProps) {
  const { t } = useTranslation("owner");
  const previousSalonMonth = () => {
    const date = parseDayKey(`${salonDayKey(new Date()).slice(0, 7)}-01`);
    date.setMonth(date.getMonth() - 1);
    return toDayKey(date).slice(0, 7);
  };
  const [monthDraft, setMonthDraft] = useState(previousSalonMonth);
  const maxMonth = previousSalonMonth();
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [reopenTarget, setReopenTarget] = useState<LockedExpenseMonth | null>(null);
  const [reopenReason, setReopenReason] = useState("");
  const [reopening, setReopening] = useState(false);
  const role = currentRole.toUpperCase();
  const isOwnerRole = role === "OWNER" || role === "ADMIN";
  const isManagerRole = role === "MANAGER" || role === "ADMIN";

  const reviewability = (req: ExpenseEditRequest): { allowed: boolean; reason?: string } => {
    if (currentUserId != null && String(req.requested_by_user_id) === String(currentUserId)) {
      return { allowed: false, reason: t("expenses.cannotReviewOwnRequest") };
    }
    const managerStage = req.status === "pending" || req.status === "pending_manager";
    if (managerStage && !isManagerRole) return { allowed: false, reason: t("expenses.managerStageRequired") };
    if (!managerStage && req.status !== "pending_owner") return { allowed: false };
    if (!managerStage && !isOwnerRole) return { allowed: false, reason: t("expenses.ownerStageRequired") };
    if (!managerStage && currentUserId != null && String(req.manager_reviewed_by_user_id) === String(currentUserId)) {
      return { allowed: false, reason: t("expenses.distinctReviewerRequired") };
    }
    return { allowed: true };
  };

  const stageLabel = (status: string) => status === "pending_owner"
    ? t("expenses.stageOwner")
    : t("expenses.stageManager");

  const confirmReopen = async () => {
    if (!reopenTarget || reopenReason.trim().length < 3 || !reopenWindowOpen(reopenTarget)) return;
    setReopening(true);
    const succeeded = await onReopenMonth(reopenTarget.year, reopenTarget.month, reopenReason.trim());
    setReopening(false);
    if (succeeded !== false) {
      setReopenTarget(null);
      setReopenReason("");
    }
  };

  if (!canReview && requests.length === 0 && lockedMonths.length === 0) return null;

  const approveMonth = () => {
    const [y, m] = monthDraft.split("-").map(Number);
    if (y && m >= 1 && m <= 12) onApproveMonth(y, m);
  };

  return (
    <section className="space-y-4" aria-label={t("expenses.editRequestsTitle")}>
      {/* Pending edit requests */}
      <div className="overflow-hidden rounded-[1.75rem] border border-line bg-raised shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-gradient-to-br from-accent/10 via-raised to-raised p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-content-accent">
              <ShieldCheck size={20} />
            </span>
            <div>
              <h2 className="flex items-center gap-2 text-sm font-black text-content">
                {t("expenses.editRequestsTitle")}
                {requests.length > 0 && (
                  <Badge className="rounded-full bg-warning-soft text-warning-content text-[11px] font-black">
                    {formatNumber(requests.length)}
                  </Badge>
                )}
              </h2>
              <p className="mt-0.5 text-[11px] font-bold text-content-tertiary">{t("expenses.editRequestsSubtitle")}</p>
            </div>
          </div>
          <Badge variant="outline" className="rounded-full gap-1.5 text-[12px] font-black text-content-secondary">
            <Clock3 size={12} /> {formatNumber(requests.length)}
          </Badge>
        </div>

        {requests.length === 0 ? (
          requestsError ? (
            <p role="alert" className="mx-4 my-4 rounded-xl border border-danger-line bg-danger-bg px-3 py-2 text-[11px] font-bold text-danger-content">
              {requestsError}
            </p>
          ) : (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <CheckCircle2 size={26} className="text-success/60" />
              <p className="text-xs font-black text-content-tertiary">{t("expenses.noEditRequests")}</p>
            </div>
          )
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
                      <p className="mt-0.5 text-[12px] font-bold text-content-tertiary">
                        {t("expenses.editRequestedBy")}: <span className="text-content">{req.requested_by_name || `#${req.requested_by_user_id}`}</span>
                        {req.requested_by_role && <span className="ms-1 rounded-full bg-sunken px-1.5 py-0.5 text-[11px] text-content-secondary">{req.requested_by_role}</span>}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant="outline" className="rounded-full text-[11px] font-black">{stageLabel(req.status)}</Badge>
                    <Badge variant="outline" className="rounded-full text-[11px] font-black">#{req.id}</Badge>
                  </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-warning-line bg-warning-soft/60 p-3">
                    <p className="text-[11px] font-black text-warning-content">{t("expenses.editReasonLabel")}</p>
                    <p className="mt-1 text-xs font-bold leading-relaxed text-content">{req.reason}</p>
                    {req.notes && <p className="mt-1 text-[12px] font-bold text-content-tertiary">{req.notes}</p>}
                  </div>

                  {changes.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {changes.map((key) => (
                        <div key={key} className="flex min-w-0 flex-col gap-1 rounded-lg bg-raised px-3 py-2 text-[11px] sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                          <span className="shrink-0 font-black text-content-secondary">{t(`expenses.editFields.${fieldLabels[key]}`)}</span>
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-bold [overflow-wrap:anywhere]">
                            <span className="min-w-0 text-danger line-through">{displayValue(req.old_values?.[key], key)}</span>
                            <span className="text-content-secondary">→</span>
                            <span className="min-w-0 text-success">{displayValue(req.requested_values?.[key], key)}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

              {req.manager_reviewed_by_name && (
                <div className="mt-3 rounded-xl border border-info-line bg-info-soft/40 p-3 text-[12px] font-bold text-info-content">
                  <p>{t("expenses.managerReviewComplete")}: <span className="text-content">{req.manager_reviewed_by_name}</span></p>
                  {req.manager_reviewed_at && <p className="mt-1 text-content-secondary"><DateText value={parseServerStamp(req.manager_reviewed_at)} withTime /></p>}
                  {req.manager_decision_note && <p className="mt-1 leading-relaxed text-content-secondary">{req.manager_decision_note}</p>}
                </div>
              )}

              {(() => {
                const access = canReview ? reviewability(req) : { allowed: false };
                const note = decisionNotes[String(req.id)] || "";
                if (!access.allowed) return access.reason ? <p className="mt-3 text-[12px] font-bold text-content-tertiary">{access.reason}</p> : null;
                return (
                  <div className="mt-4 space-y-2">
                    <label className="block text-[12px] font-black text-content-tertiary" htmlFor={`decision-note-${req.id}`}>
                      {t("expenses.decisionNoteLabel")}
                    </label>
                    <textarea
                      id={`decision-note-${req.id}`}
                      value={note}
                      onChange={(event) => setDecisionNotes((previous) => ({ ...previous, [String(req.id)]: event.target.value }))}
                      placeholder={t("expenses.decisionNotePlaceholder")}
                      rows={2}
                      className="w-full resize-none rounded-xl border border-line bg-raised px-3 py-2 text-xs font-bold text-content outline-none focus:border-accent"
                    />
                    <p className="text-[12px] font-bold text-content-tertiary">
                      {req.status === "pending_owner" ? t("expenses.finalApprovalNote") : t("expenses.managerApprovalNote")}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || note.trim().length < 3}
                        onClick={() => onDecide(req.id, false, note.trim())}
                        className="h-11 flex-1 rounded-xl border-danger-line font-black text-danger hover:bg-danger-soft/50"
                      >
                        {busy ? <RefreshCw size={12} className="animate-spin" /> : <XCircle size={12} />} {t("expenses.rejectEdit")}
                      </Button>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => onDecide(req.id, true, note.trim() || undefined)}
                        className="h-11 flex-1 rounded-xl font-black text-primary-foreground"
                      >
                        {busy ? <RefreshCw size={12} className="animate-spin" /> : <CheckCircle2 size={12} />} {req.status === "pending_owner" ? t("expenses.finalApproveEdit") : t("expenses.managerApproveEdit")}
                      </Button>
                    </div>
                  </div>
                );
              })()}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Month approval / immutability */}
      <div className="overflow-hidden rounded-[1.75rem] border border-line bg-raised shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-gradient-to-br from-info/10 via-raised to-raised p-5">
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
              <span className="text-[12px] font-black text-content-tertiary">{t("expenses.approveMonth")}</span>
              <input
                type="month"
                value={monthDraft}
                max={maxMonth}
                onChange={(e) => setMonthDraft(e.target.value)}
                className="h-11 w-full rounded-xl border border-line bg-sunken px-3 text-sm font-black text-content outline-none focus:border-accent"
              />
            </label>
            {canReopen && (
              <Button onClick={approveMonth} disabled={!!reviewBusy} className="h-11 rounded-xl px-5 font-black">
                <LockKeyhole size={14} className="me-1.5" /> {t("expenses.approveMonth")}
              </Button>
            )}
          </div>

          <div className="mt-4">
            <p className="mb-2 text-[12px] font-black text-content-tertiary">{t("expenses.lockedMonths")}</p>
            {lockedMonths.length === 0 ? (
              lockedMonthsError ? (
                <p role="alert" className="rounded-xl border border-danger-line bg-danger-bg px-3 py-2 text-[11px] font-bold text-danger-content">
                  {lockedMonthsError}
                </p>
              ) : (
                <p className="text-xs font-bold text-content-tertiary">{t("expenses.noLockedMonths")}</p>
              )
            ) : (
              <div className="flex flex-wrap gap-2">
                {lockedMonths.map((m) => (
                  <div key={m.key} className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-sunken px-3 py-2 text-[11px] font-black text-content">
                    <LockKeyhole size={11} className="text-danger" aria-hidden="true" />
                    <span>{m.key}</span>
                    {m.reopen_deadline && (
                      <span className={cn("text-[11px]", m.reopen_allowed === false ? "text-danger" : "text-content-tertiary")}>
                        {m.reopen_allowed === false ? t("expenses.reopenExpired") : `${t("expenses.reopenDeadline")}: `}
                        {m.reopen_allowed !== false && <DateText value={parseServerStamp(m.reopen_deadline)} withTime />}
                      </span>
                    )}
                    {canReopen && (
                      <button
                        type="button"
                        onClick={() => { setReopenTarget(m); setReopenReason(""); }}
                        disabled={!!reviewBusy || !reopenWindowOpen(m)}
                        className="ms-1 inline-flex min-h-11 items-center rounded-lg px-2 text-[12px] font-black text-accent hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label={t("expenses.reopenMonth")}
                      >
                        <UnlockKeyhole size={11} className="me-1" aria-hidden="true" />{t("expenses.reopenMonth")}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <Dialog open={!!reopenTarget} onOpenChange={(open) => { if (!open && !reopening) { setReopenTarget(null); setReopenReason(""); } }}>
        <DialogContent className="rounded-3xl border-line bg-raised">
          <DialogHeader>
            <DialogTitle className="text-base font-black">{t("expenses.reopenMonthTitle", { month: reopenTarget?.key || "" })}</DialogTitle>
            <DialogDescription className="text-xs font-bold leading-relaxed text-content-secondary">{t("expenses.reopenMonthPolicy")}</DialogDescription>
          </DialogHeader>
          {reopenTarget?.reopen_deadline && (
            <p className="rounded-xl border border-info-line bg-info-soft p-3 text-[11px] font-black text-info-content">
              {t("expenses.reopenDeadline")}: <DateText value={parseServerStamp(reopenTarget.reopen_deadline)} withTime />
            </p>
          )}
          {reopenTarget && !reopenWindowOpen(reopenTarget) && (
            <p role="status" className="rounded-xl border border-danger-line bg-danger-soft p-3 text-[11px] font-black text-danger">
              {t("expenses.reopenExpired")}
            </p>
          )}
          <label className="space-y-2 text-[11px] font-black text-content-secondary" htmlFor="expense-reopen-reason">
            {t("expenses.reopenReasonLabel")}
            <textarea
              id="expense-reopen-reason"
              value={reopenReason}
              onChange={(event) => setReopenReason(event.target.value)}
              rows={3}
              maxLength={1000}
              placeholder={t("expenses.reopenReasonPlaceholder")}
              className="w-full resize-none rounded-xl border border-line bg-sunken px-3 py-2 text-sm font-bold text-content outline-none focus:border-accent"
            />
          </label>
          <DialogFooter>
            <Button variant="outline" disabled={reopening} onClick={() => { setReopenTarget(null); setReopenReason(""); }} className="h-11 rounded-xl font-black">{t("expenses.cancel")}</Button>
            <Button onClick={confirmReopen} disabled={reopening || reopenReason.trim().length < 3 || !reopenTarget || !reopenWindowOpen(reopenTarget)} className="h-11 rounded-xl font-black">
              {reopening ? <RefreshCw size={14} className="me-1.5 animate-spin" /> : <UnlockKeyhole size={14} className="me-1.5" />}{t("expenses.confirmReopenMonth")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default ExpenseApprovalsPanel;
