import type { TranslateFn } from "@/i18n";
/**
 * Shared formatters for the payroll archive.
 *
 * The label functions take the translator as an argument so they can live
 * outside the page (the page keeps short local aliases over them).
 */

type Translator = TranslateFn;

/** Finite number or 0 - archive rows are loosely typed. */
export const toNum = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Month number -> localized month name. */
export function archiveMonthLabel(t: Translator, v: unknown): string {
  const n = Number(v);
  return n >= 1 && n <= 12 ? t(`payroll.months.m${n}`) : String(v ?? "");
}

/** Payment method code -> localized label. */
export function archiveMethodLabel(t: Translator, v: unknown): string {
  const k = String(v || "").trim().toLowerCase();
  if (k === "cash") return t("payrollArch.methodCash");
  if (k === "card") return t("payrollArch.methodCard");
  if (k === "bank_transfer") return t("payrollArch.methodBankTransfer");
  if (k === "wallet") return t("payrollArch.methodWallet");
  return k ? k : "—";
}

/** Payroll status code -> localized short label. */
export function archiveStatusLabel(t: Translator, s: string): string {
  if (s === "paid") return t("payrollArch.statusPaid");
  if (s === "cancelled") return t("payrollArch.statusCancelled");
  if (s === "calculated") return t("payrollArch.statusCalculatedShort");
  if (s === "audited") return t("payrollArch.statusAudited");
  return s ? s : t("payrollArch.statusDraft");
}
