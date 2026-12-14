import { getIntlLocale } from "@/lib/format/locale";
import { longDayLabel, salonTime } from "@/lib/format/salonTime";
import {
  buildA4Sheet,
  escapeHtml,
  printA4Document,
  printQty,
} from "@/lib/print/a4";
import { formatMoneyExact } from "@/lib/core/utils";
import type { DailySummaryLabels } from "./labels";
import {
  getSettlementApprovalStatus,
  getSettlementStatus,
  formatSettlementVariance,
  settlementApprovalLabel,
  settlementStatusLabel,
} from "./settlement";
import type { CashSettlementRead, CashSettlementShiftRead } from "./types";

interface SettlementPrintOptions {
  locale: string;
  direction: "rtl" | "ltr";
  typeLabel: (type: string) => string;
}

const SHEET_CSS = `
body{font-size:10px}
h2{letter-spacing:.06em;color:var(--print-muted)}
.money{direction:ltr;unicode-bidi:isolate;text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}
tr{break-inside:avoid}
.note{white-space:pre-wrap;min-width:120px}
`;

function auditActor(shift: CashSettlementShiftRead, approved = false): string {
  const audit = approved ? shift.approval_audit : shift.settlement_audit;
  return audit?.created_by_name || audit?.created_by_username || "—";
}

export function buildCashSettlementPrintHtml(
  data: CashSettlementRead,
  labels: DailySummaryLabels,
  options: SettlementPrintOptions,
): string {
  const summary = data.summary;
  const day = longDayLabel(data.date);
  const stats: [string, string][] = [
    [labels.settlementExpected, formatMoneyExact(summary.total_expected)],
    [labels.settlementExpectedCounted, formatMoneyExact(summary.total_expected_counted ?? summary.total_expected)],
    [labels.settlementActual, formatMoneyExact(summary.total_actual)],
    [labels.settlementVariance, formatSettlementVariance(summary.total_variance)],
    [labels.settlementNetFlow, formatMoneyExact(summary.net_flow)],
    [labels.shiftDetailsTitle, printQty(summary.shift_count)],
    [
      labels.settlementApproval,
      `${printQty(summary.approved_count)} / ${printQty(summary.approved_count + summary.pending_approval_count)}`,
    ],
  ];

  const shiftRows = data.shifts
    .map((shift) => {
      const status = getSettlementStatus(shift);
      return `<tr><td>${escapeHtml(shift.user?.full_name || shift.user?.username || "—")}</td><td>${escapeHtml(
        labels.settlementShift(shift.id),
      )}</td><td class="money">${escapeHtml(salonTime(shift.opened_at))}</td><td class="money">${escapeHtml(
        salonTime(shift.closed_at),
      )}</td><td class="money">${escapeHtml(formatMoneyExact(shift.expected_closing_cash))}</td><td class="money">${escapeHtml(
        shift.actual_closing_cash == null ? "—" : formatMoneyExact(shift.actual_closing_cash),
      )}</td><td class="money">${escapeHtml(
        shift.variance == null ? "—" : formatSettlementVariance(shift.variance),
      )}</td><td>${escapeHtml(settlementStatusLabel(status, labels))}</td><td>${escapeHtml(
        settlementApprovalLabel(getSettlementApprovalStatus(shift), labels),
      )}</td></tr>`;
    })
    .join("");

  const movementRows = data.shifts
    .flatMap((shift: CashSettlementShiftRead) =>
      shift.movements.map((movement) => {
        const reference =
          movement.reference_no ||
          (movement.reference_type
            ? `${movement.reference_type}${movement.reference_id != null ? ` #${movement.reference_id}` : ""}`
            : "—");
        return `<tr><td>${escapeHtml(labels.settlementShift(shift.id))}</td><td class="money">${escapeHtml(
          salonTime(movement.transaction_date),
        )}</td><td>${escapeHtml(options.typeLabel(movement.type))}</td><td>${escapeHtml(
          movement.direction === "in" ? labels.settlementMoveIn : labels.settlementMoveOut,
        )}</td><td class="money">${escapeHtml(formatMoneyExact(movement.amount))}</td><td>${escapeHtml(
          movement.payment_method || "—",
        )}</td><td>${escapeHtml(reference)}</td><td class="note">${escapeHtml(movement.notes || "—")}</td></tr>`;
      }),
    )
    .join("");

  const auditRows = data.shifts
    .filter((shift) => shift.actual_closing_cash !== null && shift.actual_closing_cash !== undefined)
    .map((shift) => {
      const settlement = shift.settlement_audit;
      const approval = shift.approval_audit;
      const notes = [settlement?.note, approval?.note].filter(Boolean).join(" · ");
      return `<tr><td>${escapeHtml(labels.settlementShift(shift.id))}</td><td>${escapeHtml(
        auditActor(shift),
      )}</td><td class="money">${escapeHtml(settlement?.created_at ? salonTime(settlement.created_at) : "—")}</td><td>${escapeHtml(
        auditActor(shift, true),
      )}</td><td class="money">${escapeHtml(approval?.created_at ? salonTime(approval.created_at) : "—")}</td><td class="note">${escapeHtml(
        notes || (settlement ? "—" : labels.settlementLegacyAudit),
      )}</td></tr>`;
    })
    .join("");

  const body = `<div class="stats">${stats
    .map(
      ([label, value]) =>
        `<div class="stat"><div class="stat-label">${escapeHtml(label)}</div><div class="stat-value" dir="ltr">${escapeHtml(value)}</div></div>`,
    )
    .join("")}</div>
<h2>${escapeHtml(labels.shiftDetailsTitle)}</h2>
<table><thead><tr><th>${escapeHtml(labels.settlementEmployee)}</th><th>${escapeHtml(
    labels.settlementShiftId,
  )}</th><th>${escapeHtml(labels.settlementOpened)}</th><th>${escapeHtml(
    labels.settlementClosed,
  )}</th><th>${escapeHtml(labels.settlementExpected)}</th><th>${escapeHtml(
    labels.settlementActual,
  )}</th><th>${escapeHtml(labels.settlementVariance)}</th><th>${escapeHtml(
    labels.settlementStatus,
  )}</th><th>${escapeHtml(labels.settlementApproval)}</th></tr></thead><tbody>${shiftRows}</tbody></table>
<h2>${escapeHtml(labels.settlementAuditTitle)}</h2>
<table><thead><tr><th>${escapeHtml(labels.settlementShiftId)}</th><th>${escapeHtml(
    labels.settlementSettledBy,
  )}</th><th>${escapeHtml(labels.settlementSettledAt)}</th><th>${escapeHtml(
    labels.settlementApprovedBy,
  )}</th><th>${escapeHtml(labels.settlementApprovedAt)}</th><th>${escapeHtml(
    labels.settlementNotes,
  )}</th></tr></thead><tbody>${auditRows}</tbody></table>
<h2>${escapeHtml(labels.settlementMovements)}</h2>
<table><thead><tr><th>${escapeHtml(labels.settlementShiftId)}</th><th>${escapeHtml(
    labels.settlementMovementTime,
  )}</th><th>${escapeHtml(labels.settlementMovementType)}</th><th>${escapeHtml(
    labels.settlementDirection,
  )}</th><th>${escapeHtml(labels.settlementMovementAmount)}</th><th>${escapeHtml(
    labels.settlementMethod,
  )}</th><th>${escapeHtml(labels.settlementReference)}</th><th>${escapeHtml(
    labels.settlementNotes,
  )}</th></tr></thead><tbody>${movementRows}</tbody></table>
<div class="sig"><div class="sig-block"><div class="sig-line">${escapeHtml(
    labels.settlementPreparedBy,
  )}</div></div><div class="sig-block"><div class="sig-line">${escapeHtml(
    labels.settlementApprovedBy,
  )}</div></div></div>`;

  return buildA4Sheet({
    title: labels.settlementPrintTitle(day),
    subtitle: labels.settlementTitle,
    meta: `${labels.settlementGeneratedAt}: ${new Date().toLocaleString(getIntlLocale(options.locale))}`,
    body,
    locale: options.locale,
    direction: options.direction,
    extraCss: SHEET_CSS,
    footer: labels.settlementPrintFooter,
  });
}

export function printCashSettlement(
  data: CashSettlementRead,
  labels: DailySummaryLabels,
  options: SettlementPrintOptions,
): void {
  printA4Document(buildCashSettlementPrintHtml(data, labels, options), {
    settleMs: 120,
  });
}
