import type { TFunction } from "i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/core/utils";

import { queueLabel } from "@/features/approvals/format";
import type { DecisionAction, QueueRow } from "@/features/approvals/types";

interface DecisionDialogProps {
  open: boolean;
  action: DecisionAction;
  rows: QueueRow[];
  note: string;
  onNoteChange: (note: string) => void;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  submitting: boolean;
  t: TFunction;
}

export function DecisionDialog({
  open,
  action,
  rows,
  note,
  onNoteChange,
  onOpenChange,
  onConfirm,
  submitting,
  t,
}: DecisionDialogProps) {
  const rejecting = action === "reject";
  const multiple = rows.length > 1;
  const single = rows[0];
  const cancellingPayroll =
    rejecting && rows.length > 0 && rows.every((row) => row.queue === "payroll");
  const total = rows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const hasAmount = rows.some((row) => row.amount !== null);

  const title = cancellingPayroll
    ? multiple
      ? t("approvals.cancelPayrollBulkTitle", { count: rows.length })
      : t("approvals.cancelPayrollTitle")
    : multiple
      ? rejecting
        ? t("approvals.confirmBulkRejectTitle", { count: rows.length })
        : t("approvals.confirmBulkApproveTitle", { count: rows.length })
      : rejecting
        ? t("approvals.confirmRejectTitle")
        : t("approvals.confirmApproveTitle");

  const stage =
    single?.queue === "expenseEdits" ? String(single.status).toLowerCase() : "";
  const description = cancellingPayroll
    ? t("approvals.cancelPayrollDesc")
    : multiple
      ? t("approvals.confirmBulkNote")
      : single?.queue === "expenseEdits"
        ? stage === "pending_owner"
          ? t("approvals.confirmOwnerStageNote")
          : t("approvals.confirmManagerStageNote")
        : single?.queue === "expenses"
          ? t("approvals.confirmNoteExpense")
          : single?.queue === "payroll"
            ? t("approvals.payrollDecisionHint")
            : t("approvals.confirmNote");

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-w-lg rounded-2xl">
        <DialogHeader className="text-start">
          <DialogTitle className="text-xl font-extrabold">{title}</DialogTitle>
          <DialogDescription className="text-xs font-bold leading-relaxed text-content-secondary">
            {description}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 overflow-y-auto px-5 py-5 sm:px-8">
          <dl className="overflow-hidden rounded-xl border border-line-subtle bg-sunken/60 text-xs">
            <div className="flex items-center justify-between gap-3 border-b border-line-subtle px-3 py-2">
              <dt className="font-bold text-content-tertiary">{t("approvals.thOperation")}</dt>
              <dd className="truncate font-extrabold text-content">
                {single ? queueLabel(single.queue, t) : "—"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-line-subtle px-3 py-2">
              <dt className="font-bold text-content-tertiary">{t("approvals.requestsCount")}</dt>
              <dd className="font-mono font-extrabold tabular-nums text-content">{rows.length}</dd>
            </div>
            {hasAmount && (
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="font-bold text-content-tertiary">{t("approvals.totalAmount")}</dt>
                <dd className="font-mono font-extrabold tabular-nums text-content">
                  {formatCurrency(total)}
                </dd>
              </div>
            )}
          </dl>

          {multiple && (
            <ul className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-line-subtle p-2">
              {rows.map((row) => (
                <li key={row.key} className="flex items-center justify-between gap-2 px-1 text-[11px] font-bold">
                  <span className="min-w-0 truncate text-content">
                    <span className="font-mono text-content-tertiary">{row.reference}</span> {row.subject}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-content-secondary">{row.amountText}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="space-y-2">
            <label htmlFor="approval-decision-note" className="block text-sm font-bold text-content">
              {cancellingPayroll
                ? t("approvals.cancelPayrollReasonLabel")
                : rejecting
                  ? t("approvals.rejectReasonLabel")
                  : t("approvals.detailsDecisionNote")}
              {rejecting && <span className="text-danger" aria-hidden="true"> *</span>}
            </label>
            <textarea
              id="approval-decision-note"
              value={note}
              onChange={(event) => onNoteChange(event.target.value)}
              placeholder={
                cancellingPayroll
                  ? t("approvals.cancelPayrollReasonPlaceholder")
                  : rejecting
                    ? t("approvals.rejectReasonPlaceholder")
                    : t("approvals.decisionNotePlaceholder")
              }
              rows={3}
              maxLength={2000}
              required={rejecting}
              aria-required={rejecting}
              aria-describedby="approval-decision-note-hint"
              disabled={submitting}
              className="w-full resize-none rounded-xl border border-line bg-raised px-3 py-2 text-sm font-bold text-content outline-none transition-colors placeholder:text-content-tertiary focus:border-accent focus:ring-2 focus:ring-accent/10 disabled:opacity-60"
            />
            <p id="approval-decision-note-hint" className="text-[11px] font-bold leading-relaxed text-content-secondary">
              {cancellingPayroll
                ? t("approvals.cancelPayrollReasonHint")
                : rejecting
                  ? t("approvals.rejectReasonRequired")
                  : t("approvals.decisionNoteHint")}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            {t("approvals.btnCancel")}
          </Button>
          <Button
            variant={rejecting ? "danger" : "primary"}
            onClick={onConfirm}
            loading={submitting}
            disabled={rejecting && !note.trim()}
          >
            {cancellingPayroll
              ? multiple
                ? t("approvals.btnConfirmCancelPayrollMany", { count: rows.length })
                : t("approvals.btnConfirmCancelPayroll")
              : multiple
                ? rejecting
                  ? t("approvals.btnConfirmRejectMany", { count: rows.length })
                  : t("approvals.btnConfirmApproveMany", { count: rows.length })
                : rejecting
                  ? t("approvals.btnConfirmReject")
                  : t("approvals.btnConfirmApprove")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
