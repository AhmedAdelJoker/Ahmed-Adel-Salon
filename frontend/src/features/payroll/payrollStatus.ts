import { BadgeCheck, Ban, Calculator, FileClock, ShieldCheck, type LucideIcon } from "lucide-react";

/**
 * One vocabulary for the payroll statuses.
 *
 * The label keys, colours and icons were copied into several files — the
 * table, the insights panel, the archive page and the print sheet — and the
 * copies had already drifted (the archive coloured "calculated" amber while
 * the table coloured it blue; "audited" wore the accent dot in one place and
 * the info dot in another). Every status now names its label key, badge
 * variant, dot colour and icon in one place.
 *
 * The icon is not decoration: colour alone cannot carry the status for
 * colour-blind users, so each badge pairs its tint with a distinct glyph
 * (draft = clock/file, calculated = calculator, audited = shield,
 * paid = badge-check, cancelled = ban) and always renders the text label.
 * Colours stay semantic tokens — a raw value here would ignore the theme.
 */

export type PayrollStatusVariant = "success" | "danger" | "info" | "secondary" | "warning";

export interface PayrollStatusStyle {
  /** The locale key of the status label. */
  labelKey: string;
  /** The badge variant the status wears. */
  variant: PayrollStatusVariant;
  /** The dot colour — a semantic token, never a raw value. */
  dot: string;
  /** The glyph that keeps the status readable without colour. */
  icon: LucideIcon;
}

export const PAYROLL_STATUS: Record<string, PayrollStatusStyle> = {
  draft: { labelKey: "statusDraft", variant: "secondary", dot: "bg-neutral", icon: FileClock },
  calculated: { labelKey: "statusCalculatedBadge", variant: "warning", dot: "bg-warning", icon: Calculator },
  audited: { labelKey: "statusAuditedLong", variant: "info", dot: "bg-info", icon: ShieldCheck },
  paid: { labelKey: "statusPaidLong", variant: "success", dot: "bg-success", icon: BadgeCheck },
  cancelled: { labelKey: "statusCancelledShort", variant: "danger", dot: "bg-danger", icon: Ban },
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

/** The icon of a status — the non-colour cue every badge renders. */
export function statusIcon(status: string): LucideIcon | undefined {
  return PAYROLL_STATUS[String(status || "").toLowerCase()]?.icon;
}
