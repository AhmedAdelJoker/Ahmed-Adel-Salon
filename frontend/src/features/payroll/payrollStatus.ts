/**
 * One vocabulary for the payroll statuses.
 *
 * The label keys and the dot colours were copied into three files — the
 * table, the insights panel and the print sheet — and the copies had already
 * drifted. Every status now names its label key, its badge variant and its
 * dot colour in one place, and the colours are semantic tokens: a raw colour
 * here would ignore the theme.
 */

export type PayrollStatusVariant = "success" | "danger" | "info" | "secondary" | "warning";

export interface PayrollStatusStyle {
  /** The locale key of the status label. */
  labelKey: string;
  /** The badge variant the status wears. */
  variant: PayrollStatusVariant;
  /** The dot colour — a semantic token, never a raw value. */
  dot: string;
}

export const PAYROLL_STATUS: Record<string, PayrollStatusStyle> = {
  draft: { labelKey: "statusDraft", variant: "secondary", dot: "bg-neutral" },
  calculated: { labelKey: "statusCalculatedBadge", variant: "secondary", dot: "bg-info" },
  audited: { labelKey: "statusAuditedLong", variant: "info", dot: "bg-accent-400" },
  paid: { labelKey: "statusPaidLong", variant: "success", dot: "bg-success" },
  cancelled: { labelKey: "statusCancelledShort", variant: "danger", dot: "bg-danger" },
};

/**
 * The locale key of a status label.
 *
 * `unknownStatus` is the fallback the locale already carries.
 */
export function statusLabelKey(status: string): string {
  return PAYROLL_STATUS[String(status || "").toLowerCase()]?.labelKey ?? "unknownStatus";
}

/** The dot colour of a status — a semantic token. */
export function statusDot(status: string): string {
  return PAYROLL_STATUS[String(status || "").toLowerCase()]?.dot ?? "bg-neutral";
}
