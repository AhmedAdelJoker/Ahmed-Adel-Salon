import { escapeHtml, printMoney, printQty } from "@/lib/print/a4";
import type { PayrollRecord } from "@/types/payroll";
import { toNumber } from "./payrollMath";

/** Everything the printed document needs to say, already translated. */
export interface PayrollPrintLabels {
  title: string;
  period: string;
  generatedAt: string;
  filters: string;
  records: string;
  employee: string;
  base: string;
  commission: string;
  extras: string;
  deductions: string;
  advances: string;
  net: string;
  status: string;
  total: string;
  paid: string;
  remaining: string;
  statusLabels: Record<string, string>;
}

/**
 * The printable payroll sheet.
 *
 * The app chrome, the sidebar and the filters are not part of a payslip run,
 * and the live page is laid out for a browser window rather than for A4 — so
 * the sheet is a document of its own.
 *
 * The shell, the theme and the escaping belong to the shared A4 engine: this
 * function only says what the sheet shows — the columns, the rows and the
 * totals. The engine prints it from a hidden iframe, never from the live page.
 */
export function buildPayrollPrintBody(rows: PayrollRecord[], labels: PayrollPrintLabels): string {
  const totals = rows.reduce<{
    base: number;
    commission: number;
    bonus: number;
    deductions: number;
    advances: number;
    net: number;
    paid: number;
  }>(
    (acc, row) => {
      acc.base += toNumber(row.base_salary);
      acc.commission += toNumber(row.commission_amount);
      acc.bonus += toNumber(row.bonus_amount);
      acc.deductions += toNumber(row.deduction_amount);
      acc.advances += toNumber(row.advance_amount);
      acc.net += toNumber(row.net_salary);
      if (row.status === "paid") acc.paid += toNumber(row.net_salary);
      return acc;
    },
    { base: 0, commission: 0, bonus: 0, deductions: 0, advances: 0, net: 0, paid: 0 },
  );

  const bodyRows = rows
    .map((row) => {
      const status = String(row.status || "draft");
      return [
        "<tr>",
        `<td>${escapeHtml(row.employee_name_snapshot)}</td>`,
        `<td class="num" dir="ltr">${escapeHtml(printMoney(row.base_salary))}</td>`,
        `<td class="num" dir="ltr">${escapeHtml(printMoney(row.commission_amount))}</td>`,
        `<td class="num" dir="ltr">${escapeHtml(printMoney(row.bonus_amount))}</td>`,
        `<td class="num" dir="ltr">${escapeHtml(printMoney(row.deduction_amount))}</td>`,
        `<td class="num" dir="ltr">${escapeHtml(printMoney(row.advance_amount))}</td>`,
        `<td class="num" dir="ltr"><strong>${escapeHtml(printMoney(row.net_salary))}</strong></td>`,
        `<td>${escapeHtml(labels.statusLabels[status] || status)}</td>`,
        "</tr>",
      ].join("");
    })
    .join("");

  const stat = (label: string, value: string) =>
    `<div class="stat"><div class="stat-label">${escapeHtml(
      label,
    )}</div><div class="stat-value" dir="ltr">${escapeHtml(value)}</div></div>`;

  return `<div class="stats">
${stat(labels.total, printMoney(totals.net))}
${stat(labels.paid, printMoney(totals.paid))}
${stat(labels.remaining, printMoney(totals.net - totals.paid))}
${stat(labels.deductions, printMoney(totals.deductions))}
${stat(labels.advances, printMoney(totals.advances))}
${stat(labels.records, printQty(rows.length))}
</div>
<table><thead><tr>
<th>${escapeHtml(labels.employee)}</th>
<th class="num">${escapeHtml(labels.base)}</th>
<th class="num">${escapeHtml(labels.commission)}</th>
<th class="num">${escapeHtml(labels.extras)}</th>
<th class="num">${escapeHtml(labels.deductions)}</th>
<th class="num">${escapeHtml(labels.advances)}</th>
<th class="num">${escapeHtml(labels.net)}</th>
<th>${escapeHtml(labels.status)}</th>
</tr></thead><tbody>${bodyRows}</tbody>
<tfoot><tr>
<td>${escapeHtml(labels.total)}</td>
<td class="num" dir="ltr">${escapeHtml(printMoney(totals.base))}</td>
<td class="num" dir="ltr">${escapeHtml(printMoney(totals.commission))}</td>
<td class="num" dir="ltr">${escapeHtml(printMoney(totals.bonus))}</td>
<td class="num" dir="ltr">${escapeHtml(printMoney(totals.deductions))}</td>
<td class="num" dir="ltr">${escapeHtml(printMoney(totals.advances))}</td>
<td class="num" dir="ltr">${escapeHtml(printMoney(totals.net))}</td>
<td></td>
</tr></tfoot></table>`;
}

/**
 * The sheet's own rules.
 *
 * The shared engine styles the paper; the money columns are the sheet's own,
 * so they keep their own alignment — a number is read left to right whatever
 * the interface language is.
 */
export const PAYROLL_PRINT_CSS = `.num{direction:ltr;text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}`;
