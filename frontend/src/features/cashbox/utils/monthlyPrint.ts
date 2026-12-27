/**
 * The monthly statement's print sheet.
 *
 * A pure function over the report - no React, no state - so it lives outside
 * the component: `CashboxMonthlyReport` builds the sheet and hands it to the
 * print engine. The HTML is identical to the version that lived in the
 * component. Money renders through `formatMoneyExact` (2 decimals) so the
 * printed statement matches the on-screen monthly figures cent-for-cent
 * (CBX-013) — `printQty`/`escapeHtml` stay with the print engine.
 */
import { buildA4Sheet, escapeHtml, printQty } from "@/lib/print/a4";
import { formatMoneyExact } from "@/lib/core/utils";
import {
  formatSalonDateTime,
  getPaymentLabel,
  getTypeLabel,
} from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxMonthReport } from "@/types/cashbox";
import type { TranslateFn } from "@/i18n";

type Translator = TranslateFn;

export function buildMonthlySheet({
  report, official, monthLabel, locale, isRtl, t,
}: {
  report: CashboxMonthReport; official: CashboxMonthReport["closure"]; monthLabel: string; locale: string; isRtl: boolean; t: Translator;
}): string {
  const snapshot = official?.snapshot ?? null;
  const inValue = official?.total_in ?? report.total_in;
  const outValue = official?.total_out ?? report.total_out;
  const opening = official?.opening_balance ?? report.opening_balance;
  const remaining = official?.closing_balance ?? report.closing_balance;
  const count = official?.transaction_count ?? report.transaction_count;
  const breakdownIn = snapshot?.breakdown_in ?? report.breakdown_in;
  const breakdownOut = snapshot?.breakdown_out ?? report.breakdown_out;
  const methodIn = snapshot?.by_method_in ?? report.by_method_in;
  const methodOut = snapshot?.by_method_out ?? report.by_method_out;
  const approved = Boolean(official);
  const printedAt = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date());
  const stat = (label: string, value: string) => `<div class="stat"><div class="stat-label">${escapeHtml(label)}</div><div class="stat-value">${escapeHtml(value)}</div></div>`;
  const rows = (list: Array<{ label: string; value: number; count: number }>) => list.map((row) => `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(printQty(row.count))}</td><td>${escapeHtml(formatMoneyExact(row.value))}</td></tr>`).join("");
  const body = `
<div class="stats">
  ${stat(t("cashbox.monthlyOpening"), formatMoneyExact(opening))}
  ${stat(t("cashbox.monthlyIn"), formatMoneyExact(inValue))}
  ${stat(t("cashbox.monthlyOut"), formatMoneyExact(outValue))}
  ${stat(t("cashbox.monthlyRemaining"), formatMoneyExact(remaining))}
</div>
<p><b>${escapeHtml(t("cashbox.monthlyMovements", { count }))}</b> · ${approved ? escapeHtml(t("cashbox.monthlyApproved")) : escapeHtml(t("cashbox.monthlyNotApproved"))}</p>
<h2>${escapeHtml(t("cashbox.distribution"))}</h2>
<table><thead><tr><th>${escapeHtml(t("cashbox.typeLabel"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead><tbody>${rows(breakdownIn.map((row) => ({ label: getTypeLabel(row.type, t), value: row.value, count: row.count })))}</tbody><tfoot><tr><td>${escapeHtml(t("cashbox.tabIn"))}</td><td></td><td>${escapeHtml(formatMoneyExact(inValue))}</td></tr></tfoot></table>
<table><thead><tr><th>${escapeHtml(t("cashbox.typeLabel"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead><tbody>${rows(breakdownOut.map((row) => ({ label: getTypeLabel(row.type, t), value: row.value, count: row.count })))}</tbody><tfoot><tr><td>${escapeHtml(t("cashbox.tabOut"))}</td><td></td><td>${escapeHtml(formatMoneyExact(outValue))}</td></tr></tfoot></table>
<h2>${escapeHtml(t("cashbox.distributionMethods"))}</h2>
<table><thead><tr><th>${escapeHtml(t("cashbox.tabIn"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead><tbody>${rows(methodIn.map((row) => ({ label: getPaymentLabel(row.method, t), value: row.value, count: row.count })))}</tbody></table>
<table><thead><tr><th>${escapeHtml(t("cashbox.tabOut"))}</th><th>${escapeHtml(t("cashbox.monthlyCount"))}</th><th>${escapeHtml(t("cashbox.amount"))}</th></tr></thead><tbody>${rows(methodOut.map((row) => ({ label: getPaymentLabel(row.method, t), value: row.value, count: row.count })))}</tbody></table>
${official?.notes ? `<p><b>${escapeHtml(t("cashbox.notes"))}:</b> ${escapeHtml(official.notes)}</p>` : ""}
${official ? `<p><b>${escapeHtml(t("cashbox.monthlyApprovedBy"))}:</b> ${escapeHtml(official.approved_by_name || "—")} · ${escapeHtml(formatSalonDateTime(official.approved_at))}</p>` : ""}
<div class="sig"><div class="sig-block"><div class="sig-line">${escapeHtml(t("cashbox.monthlySignatureOwner"))}</div></div><div class="sig-block"><div class="sig-line">${escapeHtml(t("cashbox.monthlySignatureAccountant"))}</div></div></div>`;
  return buildA4Sheet({ title: `${t("cashbox.monthlyPrintTitle")} — ${monthLabel}`, meta: `${monthLabel} · ${report.start_date} — ${report.end_date} · ${printedAt}`, body, locale, direction: isRtl ? "rtl" : "ltr", footer: t("cashbox.monthlyPrintFooter") });
}
