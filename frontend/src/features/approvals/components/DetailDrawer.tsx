import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Check, Clock, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { normalizeRole, roleTranslationKey } from "@/lib/access/roles";
import { cn } from "@/lib/core/utils";

import {
  ageOf,
  formatDateTime,
  queueLabel,
  rowStatusLabel,
  statusTone,
  typeLabel,
} from "@/features/approvals/format";
import type {
  AdjustmentRow,
  ApprovalEvent,
  DiscountRow,
  ExpenseEditRow,
  ExpenseRow,
  PayrollRow,
  QueueRow,
} from "@/features/approvals/types";

interface DetailDrawerProps {
  row: QueueRow | null;
  onClose: () => void;
  onApprove: (row: QueueRow) => void;
  onReject: (row: QueueRow) => void;
  canDecide: (row: QueueRow) => boolean;
  blockedReason: (row: QueueRow) => string;
  actionable: (row: QueueRow) => boolean;
  timeline: ApprovalEvent[] | null;
  timelineLoading: boolean;
  t: TFunction;
  locale: string;
}

function eventActionLabel(action: string, t: TFunction): string {
  const labels: Record<string, string> = {
    approve: t("approvals.eventApprove"),
    reject: t("approvals.eventReject"),
    audit: t("approvals.eventAudit"),
    cancel: t("approvals.eventCancel"),
    manager_approve: t("approvals.eventManagerApprove"),
    manager_reject: t("approvals.eventManagerReject"),
    owner_approve: t("approvals.eventOwnerApprove"),
    owner_reject: t("approvals.eventOwnerReject"),
  };
  return labels[action] ?? action;
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function detailFields(row: QueueRow, t: TFunction, locale: string, tCommon: TFunction): Array<[string, string]> {
  const { raw } = row;
  const date = formatDateTime(row.createdAt, locale, true);

  if (row.queue === "adjustments") {
    const r = raw as AdjustmentRow;
    return [
      [t("approvals.detailsRequestNo"), row.reference],
      [t("approvals.thInvoice"), r.invoice_no ? `#${r.invoice_no}` : "—"],
      [t("approvals.thType"), typeLabel(r.request_type, t)],
      [t("approvals.thAmount"), row.amountText],
      [t("approvals.detailsRequestedBy"), r.requested_by_name || "—"],
      [t("approvals.thStatus"), row.statusLabel],
      [t("approvals.detailsDate"), date],
      [t("approvals.detailsApprovedBy"), r.approved_by_name || "—"],
    ];
  }

  if (row.queue === "discounts") {
    const r = raw as DiscountRow;
    return [
      [t("approvals.detailsRequestNo"), row.reference],
      [t("approvals.thInvoice"), r.invoice_no ? `#${r.invoice_no}` : "—"],
      [t("approvals.thAmount"), row.amountText],
      [t("approvals.editRequestedBy"), r.requested_by_name || "—"],
      [t("approvals.thStatus"), row.statusLabel],
      [t("approvals.detailsDate"), date],
      [
        t("approvals.detailsApprovedBy"),
        r.approved_by_name
          ? `${r.approved_by_name} · ${formatDateTime(r.approved_at, locale, true)}`
          : "—",
      ],
    ];
  }

  if (row.queue === "expenses") {
    const r = raw as ExpenseRow;
    return [
      [t("approvals.detailsRequestNo"), row.reference],
      [t("approvals.thEmployee"), r.recipient_name || "—"],
      [t("approvals.thAmount"), row.amountText],
      [t("approvals.detailsReason"), r.category || "—"],
      [t("approvals.thStatus"), row.statusLabel],
      [t("approvals.detailsDate"), formatDateTime(r.expense_date || row.createdAt, locale, true)],
    ];
  }

  if (row.queue === "payroll") {
    const r = raw as PayrollRow;
    return [
      [t("approvals.detailsRequestNo"), row.reference],
      [t("approvals.thEmployee"), r.employee_name || "—"],
      [t("approvals.thPeriod"), row.context],
      [t("approvals.thNetSalary"), row.amountText],
      [t("approvals.thStatus"), row.statusLabel],
      [t("approvals.detailsDate"), date],
    ];
  }

  const r = raw as ExpenseEditRow;
  const role = r.requested_by_role
    ? tCommon(roleTranslationKey(normalizeRole(r.requested_by_role)))
    : null;
  return [
    [t("approvals.detailsRequestNo"), row.reference],
    [t("approvals.thExpense"), r.expense_title || `#${r.expense_id}`],
    [t("approvals.editRequestedBy"), [r.requested_by_name, role].filter(Boolean).join(" · ") || "—"],
    [t("approvals.thStage"), row.stageLabel || row.statusLabel],
    [t("approvals.thManagerReview"), r.manager_reviewed_by_name || "—"],
    [t("approvals.detailsDate"), date],
  ];
}

function DiffBlock({ oldValues, newValues, t }: { oldValues?: Record<string, unknown> | null; newValues?: Record<string, unknown> | null; t: TFunction }) {
  const keys = Array.from(new Set([...Object.keys(oldValues || {}), ...Object.keys(newValues || {})]));
  if (!keys.length) return null;

  return (
    <section className="mt-5">
      <h3 className="text-[11px] font-bold text-content-tertiary">{t("approvals.thChanges")}</h3>
      <div className="mt-2 overflow-hidden rounded-xl border border-line-subtle">
        {keys.map((key) => {
          const before = displayValue(oldValues?.[key]);
          const after = displayValue(newValues?.[key]);
          const changed = before !== after;
          return (
            <div
              key={key}
              className={cn(
                "grid grid-cols-[minmax(0,7.5rem)_1fr] gap-2 px-3 py-2 text-xs",
                changed ? "bg-warning-bg/40" : "bg-raised",
              )}
            >
              <span dir="ltr" className="truncate text-start font-mono text-[11px] font-bold text-content-tertiary">
                {key}
              </span>
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="max-w-full break-words rounded bg-danger/10 px-1.5 py-0.5 font-bold text-danger line-through">
                  {before}
                </span>
                <span aria-hidden="true" className="text-content-tertiary">
                  ←
                </span>
                <span className="max-w-full break-words rounded bg-success/10 px-1.5 py-0.5 font-bold text-success">
                  {after}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function DetailDrawer({
  row,
  onClose,
  onApprove,
  onReject,
  canDecide,
  blockedReason,
  actionable,
  timeline,
  timelineLoading,
  t,
  locale,
}: DetailDrawerProps) {
  const { t: tCommon } = useTranslation("common");
  const open = row !== null;
  const decidable = row ? canDecide(row) : false;
  const canAct = row ? actionable(row) : false;
  const reason = row && canAct && !decidable ? blockedReason(row) : "";
  const age = row ? ageOf(row.createdAt, t) : null;
  const fields = row ? detailFields(row, t, locale, tCommon) : [];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in" />
        <DialogPrimitive.Content className="fixed inset-y-0 end-0 z-50 flex h-full w-full max-w-xl flex-col border-s border-line bg-overlay text-content shadow-elev4 outline-none data-[state=open]:animate-in data-[state=open]:fade-in">
          {row && (
            <>
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-content-tertiary">
                    <span>{queueLabel(row.queue, t)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{row.reference}</span>
                  </div>
                  <DialogPrimitive.Title className="mt-1 truncate text-lg font-black text-content">
                    {row.subject}
                  </DialogPrimitive.Title>
                  <DialogPrimitive.Description className="mt-0.5 truncate text-xs font-bold text-content-secondary">
                    {row.context}
                  </DialogPrimitive.Description>
                </div>
                <DialogPrimitive.Close asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 min-h-0 shrink-0" aria-label={t("approvals.closeDetails")}>
                    <X size={16} aria-hidden="true" />
                  </Button>
                </DialogPrimitive.Close>
              </header>

              <div className="flex-1 overflow-y-auto px-5 py-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-line-subtle bg-sunken px-2 py-0.5 text-[11px] font-bold text-content-secondary">
                    <span className={cn("h-1.5 w-1.5 rounded-full", statusTone(row.status))} aria-hidden="true" />
                    {row.statusLabel}
                  </span>
                  {row.stageLabel && (
                    <span className="rounded-full border border-warning-line bg-warning-bg px-2 py-0.5 text-[11px] font-bold text-warning-content">
                      {row.stageLabel}
                    </span>
                  )}
                  {age && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 text-[11px] font-bold",
                        age.tone === "late" ? "text-danger" : age.tone === "warn" ? "text-warning-content" : "text-content-tertiary",
                      )}
                    >
                      {age.tone === "late" ? <AlertTriangle size={12} aria-hidden="true" /> : <Clock size={12} aria-hidden="true" />}
                      {age.text}
                    </span>
                  )}
                </div>

                <dl className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {fields.map(([label, value]) => (
                    <div key={label} className="min-w-0 rounded-xl border border-line-subtle bg-sunken/60 px-3 py-2.5">
                      <dt className="text-[11px] font-bold text-content-tertiary">{label}</dt>
                      <dd className="mt-0.5 break-words text-sm font-bold tabular-nums text-content">{value}</dd>
                    </div>
                  ))}
                </dl>

                {(row.queue === "adjustments" || row.queue === "expenseEdits") && (
                  <DiffBlock
                    oldValues={(row.raw as AdjustmentRow | ExpenseEditRow).old_values}
                    newValues={(row.raw as AdjustmentRow | ExpenseEditRow).requested_values}
                    t={t}
                  />
                )}

                {row.raw.reason && (
                  <section className="mt-5">
                    <h3 className="text-[11px] font-bold text-content-tertiary">{t("approvals.thReason")}</h3>
                    <p className="mt-1.5 whitespace-pre-wrap text-sm font-bold leading-relaxed text-content">
                      {row.raw.reason}
                    </p>
                  </section>
                )}

                {(row.raw.notes || row.raw.description) && (
                  <section className="mt-5">
                    <h3 className="text-[11px] font-bold text-content-tertiary">{t("approvals.detailsNotes")}</h3>
                    <p className="mt-1.5 whitespace-pre-wrap text-sm font-bold leading-relaxed text-content">
                      {row.raw.notes || row.raw.description}
                    </p>
                  </section>
                )}

                {row.queue === "expenseEdits" && (row.raw as ExpenseEditRow).manager_decision_note && (
                  <section className="mt-5 rounded-xl border border-line-subtle bg-sunken/60 px-3 py-2.5">
                    <h3 className="text-[11px] font-bold text-content-tertiary">{t("approvals.thManagerReview")}</h3>
                    <p className="mt-1 text-sm font-bold text-content">
                      {(row.raw as ExpenseEditRow).manager_reviewed_by_name || "—"}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-xs font-bold leading-relaxed text-content-secondary">
                      {(row.raw as ExpenseEditRow).manager_decision_note}
                    </p>
                  </section>
                )}

                {row.queue === "payroll" && (
                  <p className="mt-5 rounded-xl border border-info-line bg-info-bg px-3 py-2.5 text-xs font-bold leading-relaxed text-info-content">
                    {t("approvals.payrollDecisionHint")}
                  </p>
                )}

                {row.queue === "expenses" && (
                  <p className="mt-5 rounded-xl border border-warning-line bg-warning-bg px-3 py-2.5 text-xs font-bold leading-relaxed text-warning-content">
                    {t("approvals.confirmNoteExpense")}
                  </p>
                )}

                <section className="mt-5">
                  <h3 className="text-[11px] font-bold text-content-tertiary">
                    {t("approvals.timelineTitle")}
                  </h3>
                  {timelineLoading ? (
                    <div className="mt-2 space-y-2" aria-busy="true">
                      {[1, 2].map((key) => (
                        <div key={key} className="h-14 animate-pulse rounded-xl bg-sunken" />
                      ))}
                    </div>
                  ) : timeline && timeline.length > 0 ? (
                    <ol className="mt-2 space-y-2">
                      {timeline.map((event) => (
                        <li
                          key={event.id}
                          className="rounded-xl border border-line-subtle bg-sunken/50 px-3 py-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                            <span className="text-content">
                              {eventActionLabel(event.action, t)}
                            </span>
                            <span className="tabular-nums text-content-tertiary">
                              {formatDateTime(event.created_at, locale, true)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] font-bold text-content-secondary">
                            <span>{event.actor_name || "—"}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {event.from_status
                                ? rowStatusLabel(row.queue, event.from_status, t)
                                : "—"}{" "}
                              ← {rowStatusLabel(row.queue, event.to_status, t)}
                            </span>
                          </div>
                          {event.note && (
                            <p className="mt-1 whitespace-pre-wrap text-xs font-bold leading-relaxed text-content">
                              {event.note}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="mt-2 text-xs font-bold text-content-tertiary">
                      {t("approvals.timelineEmpty")}
                    </p>
                  )}
                </section>
              </div>

              <footer className="shrink-0 border-t border-line bg-sunken/60 px-5 py-4">
                {reason && <p className="mb-2 text-xs font-bold leading-relaxed text-danger">{reason}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  {canAct && decidable && (
                    <>
                      <Button size="sm" onClick={() => onApprove(row)}>
                        <Check size={14} aria-hidden="true" />
                        {t("approvals.btnApprove")}
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => onReject(row)}>
                        <X size={14} aria-hidden="true" />
                        {row.queue === "payroll" ? t("approvals.btnCancelPayroll") : t("approvals.btnReject")}
                      </Button>
                    </>
                  )}
                  <Button variant="outline" size="sm" className="ms-auto" onClick={onClose}>
                    {t("approvals.btnCancel")}
                  </Button>
                </div>
              </footer>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
