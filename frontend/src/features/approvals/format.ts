import type { TFunction } from "i18next";

import { formatCurrency } from "@/lib/core/utils";
import { parseServerStamp } from "@/lib/format/salonTime";
import { expenseCatLabelFor } from "@/features/financial-reports/utils";

import type {
  AdjustmentRow,
  ApprovalRow,
  DiscountRow,
  ExpenseEditRow,
  ExpenseRow,
  PayrollRow,
  QueueId,
  QueueRow,
} from "./types";

/** Matches the backend SLA sweep (`approval_sla_service.STALE_HOURS`). */
export const SLA_HOURS = 48;
/** From here on the age chip turns amber, before the SLA is actually breached. */
export const WARN_HOURS = 12;

export type AgeTone = "normal" | "warn" | "late";

export function formatDateTime(
  value: string | null | undefined,
  locale: string,
  includeTime = false,
): string {
  if (!value) return "—";
  const parsed = parseServerStamp(value);
  if (!parsed) return String(value);
  return includeTime
    ? parsed.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })
    : parsed.toLocaleDateString(locale);
}

export function ageInHours(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = parseServerStamp(value);
  if (!parsed) return null;
  return Math.max(0, (Date.now() - parsed.getTime()) / 3_600_000);
}

export function ageOf(
  value: string | null | undefined,
  t: TFunction,
): { text: string; hours: number; tone: AgeTone } | null {
  const hours = ageInHours(value);
  if (hours === null) return null;

  const minutes = Math.floor(hours * 60);
  let text: string;
  if (minutes < 60) {
    text = t("approvals.ageMinutes", { count: Math.max(1, minutes) });
  } else if (hours < 24) {
    text = t("approvals.ageHours", { count: Math.floor(hours) });
  } else {
    text = t("approvals.ageDays", { count: Math.floor(hours / 24) });
  }

  const tone: AgeTone = hours >= SLA_HOURS ? "late" : hours >= WARN_HOURS ? "warn" : "normal";
  return { text, hours, tone };
}

export function monthName(value: number | string | undefined, t: TFunction): string {
  const month = Number(value);
  if (value === undefined || value === null || Number.isNaN(month)) return "—";
  return month >= 1 && month <= 12 ? t(`payroll.months.m${month}`) : String(value);
}

export function statusLabel(status: string | null | undefined, t: TFunction): string {
  const s = String(status || "").toLowerCase();
  if (s === "paid") return t("payroll.statusPaid");
  if (s === "cancelled") return t("payroll.statusCancelled");
  if (s === "audited") return t("payroll.statusAudited");
  if (s === "calculated") return t("payroll.statusCalculated");
  if (s === "draft") return t("approvals.statusDraft");
  if (s === "pending" || s === "processing") return t("approvals.statusPending");
  if (s === "pending_manager") return t("approvals.stagePendingManager");
  if (s === "pending_owner") return t("approvals.stagePendingOwner");
  if (s === "approved") return t("approvals.statusApproved");
  if (s === "rejected") return t("approvals.statusRejected");
  return s ? s : t("approvals.statusCancelled");
}

export function rowStatusLabel(
  queue: QueueId,
  status: string | null | undefined,
  t: TFunction,
): string {
  const s = String(status || "").toLowerCase();
  if (queue === "expenses") {
    if (s === "pending_audit") return t("approvals.statusPending");
    if (s === "approved") return t("approvals.statusApproved");
    if (s === "rejected") return t("approvals.statusRejected");
    return s ? s : t("approvals.statusCancelled");
  }
  return statusLabel(s, t);
}

export function stageLabel(status: string | null | undefined, t: TFunction): string | null {
  const s = String(status || "").toLowerCase();
  if (s === "pending_owner") return t("approvals.stagePendingOwner");
  if (s === "pending_manager" || s === "pending") return t("approvals.stagePendingManager");
  return null;
}

export function typeLabel(type: string | null | undefined, t: TFunction): string {
  if (type === "discount") return t("approvals.typeDiscount");
  if (type === "payment_method") return t("approvals.typePaymentMethod");
  if (type === "void") return t("approvals.typeVoid");
  return type || "—";
}

export function queueLabel(queue: QueueId, t: TFunction): string {
  if (queue === "adjustments") return t("approvals.tabAdjustments");
  if (queue === "expenses") return t("approvals.tabExpenses");
  if (queue === "payroll") return t("approvals.tabPayroll");
  if (queue === "discounts") return t("approvals.tabDiscounts");
  return t("approvals.tabExpenseEdits");
}

export function statusTone(status: string | null | undefined): string {
  const s = String(status || "").toLowerCase();
  if (["approved", "paid", "audited"].includes(s)) return "bg-success";
  if (["rejected", "cancelled"].includes(s)) return "bg-danger";
  if (["pending", "pending_manager", "pending_owner", "pending_audit", "processing"].includes(s)) {
    return "bg-accent";
  }
  return "bg-neutral";
}

/** The first value that is actually a number; strings like "cash" are skipped. */
export function firstFiniteNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function isPendingStage(queue: QueueId, status: string | null | undefined): boolean {
  const s = String(status || "").toLowerCase();
  if (queue === "adjustments") return s === "pending";
  if (queue === "expenses") return s === "pending_audit";
  if (queue === "payroll") return s === "draft";
  if (queue === "discounts") return s === "pending";
  return ["pending", "pending_manager", "pending_owner"].includes(s);
}

export function toQueueRow(queue: QueueId, row: ApprovalRow, t: TFunction): QueueRow {
  const base = {
    key: `${queue}:${row.id}`,
    queue,
    id: row.id,
    status: String(row.status || ""),
    statusLabel: rowStatusLabel(queue, row.status, t),
    createdAt: row.created_at ?? null,
    raw: row,
  };

  if (queue === "adjustments") {
    const r = row as AdjustmentRow;
    const amount = firstFiniteNumber(
      r.requested_values?.new_value,
      r.requested_values?.amount,
      r.requested_discount_amount,
    );
    return {
      ...base,
      reference: `#${r.id}`,
      subject: r.invoice_no ? t("approvals.invoiceSubject", { no: r.invoice_no }) : `#${r.id}`,
      context: [typeLabel(r.request_type, t), r.requested_by_name].filter(Boolean).join(" · "),
      amount,
      amountText: amount === null ? "—" : formatCurrency(amount),
      stageLabel: null,
    };
  }

  if (queue === "expenses") {
    const r = row as ExpenseRow;
    const amount = firstFiniteNumber(r.amount);
    return {
      ...base,
      reference: `#${r.id}`,
      subject: r.recipient_name || expenseCatLabelFor(r.category, t),
      context: expenseCatLabelFor(r.category, t),
      amount,
      amountText: amount === null ? "—" : formatCurrency(amount),
      stageLabel: null,
    };
  }

  if (queue === "payroll") {
    const r = row as PayrollRow;
    const amount = firstFiniteNumber(r.net_salary);
    return {
      ...base,
      reference: `#${r.id}`,
      subject: r.employee_name || `#${r.id}`,
      context: `${monthName(r.period_month, t)} ${r.period_year ?? ""}`.trim(),
      amount,
      amountText: amount === null ? "—" : formatCurrency(amount),
      stageLabel: null,
    };
  }

  if (queue === "discounts") {
    const r = row as DiscountRow;
    const amount = firstFiniteNumber(r.requested_discount_amount);
    return {
      ...base,
      reference: `#${r.id}`,
      subject: r.invoice_no ? t("approvals.invoiceSubject", { no: r.invoice_no }) : `#${r.id}`,
      context: [typeLabel("discount", t), r.requested_by_name].filter(Boolean).join(" · "),
      amount,
      amountText: amount === null ? "—" : formatCurrency(amount),
      stageLabel: null,
    };
  }

  const r = row as ExpenseEditRow;
  const amount = firstFiniteNumber(r.requested_values?.amount);
  const changes = Object.keys(r.requested_values || {}).length;
  return {
    ...base,
    reference: `#${r.id}`,
    subject: r.expense_title || `#${r.expense_id}`,
    context: [r.requested_by_name, t("approvals.changesCount", { count: changes })]
      .filter(Boolean)
      .join(" · "),
    amount,
    amountText: amount === null ? "—" : formatCurrency(amount),
    stageLabel: stageLabel(r.status, t),
  };
}

export function rowSearchText(row: QueueRow): string {
  return [
    row.reference,
    row.subject,
    row.context,
    row.statusLabel,
    row.stageLabel ?? "",
    row.amountText,
    JSON.stringify(row.raw),
  ]
    .join(" ")
    .toLowerCase();
}

export function createdTime(value: string | null | undefined): number {
  if (!value) return 0;
  return parseServerStamp(value)?.getTime() ?? 0;
}
