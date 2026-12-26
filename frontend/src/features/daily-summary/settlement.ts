import { formatMoneyExact } from "@/lib/core/utils";
import type { DailySummaryLabels } from "./labels";
import { csvCell, csvRawNumber } from "./utils";
import type {
  CashSettlementAudit,
  CashSettlementRead,
  CashSettlementShiftRead,
} from "./types";

export type SettlementStatus = "unsettled" | "shortage" | "overage" | "settled";
export type SettlementStatusFilter = "all" | SettlementStatus;
export type SettlementSort = "latest" | "shortage" | "overage";
export type SettlementApprovalStatus = "not_counted" | "pending" | "approved";

export const SETTLEMENT_TOLERANCE = 0.01;

/** Cash denominations the counter offers (EGP notes + common coins). */
export const SETTLEMENT_DENOMINATIONS = [200, 100, 50, 20, 10, 5, 1, 0.5, 0.25];

export function settlementNumber(value: unknown): number {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

export function formatSettlementVariance(value: unknown): string {
  return formatMoneyExact(value);
}

export function isWithinSettlementTolerance(value: unknown): boolean {
  return Math.abs(settlementNumber(value)) <= SETTLEMENT_TOLERANCE + 1e-9;
}

export function isShiftCounted(shift: CashSettlementShiftRead): boolean {
  return shift.actual_closing_cash !== null && shift.actual_closing_cash !== undefined;
}

export function getSettlementStatus(shift: CashSettlementShiftRead): SettlementStatus {
  if (!isShiftCounted(shift)) return "unsettled";
  const variance = settlementNumber(shift.variance);
  if (variance > SETTLEMENT_TOLERANCE + 1e-9) return "shortage";
  if (variance < -SETTLEMENT_TOLERANCE - 1e-9) return "overage";
  return "settled";
}

/**
 * Aggregate day status from counted shifts only. A zero total variance with
 * nothing counted is "unsettled", never a false "settled".
 */
export function aggregateSettlementStatus(
  shifts: CashSettlementShiftRead[],
  totalVariance: unknown,
): SettlementStatus {
  if (!shifts.some(isShiftCounted)) return "unsettled";
  const variance = settlementNumber(totalVariance);
  if (variance > SETTLEMENT_TOLERANCE + 1e-9) return "shortage";
  if (variance < -SETTLEMENT_TOLERANCE - 1e-9) return "overage";
  return "settled";
}

export function getSettlementApprovalStatus(
  shift: CashSettlementShiftRead,
): SettlementApprovalStatus {
  if (!isShiftCounted(shift)) return "not_counted";
  return shift.approval_audit ? "approved" : "pending";
}

export function settlementApprovalLabel(
  status: SettlementApprovalStatus,
  labels: DailySummaryLabels,
): string {
  if (status === "approved") return labels.settlementApproved;
  if (status === "pending") return labels.settlementPendingApproval;
  return labels.settlementUnsettled;
}

export function settlementApprovalTone(
  status: SettlementApprovalStatus,
): "success" | "warning" | "outline" {
  if (status === "approved") return "success";
  if (status === "pending") return "warning";
  return "outline";
}

export function countSettlementApprovals(shifts: CashSettlementShiftRead[]) {
  let approved = 0;
  let pending = 0;
  for (const shift of shifts) {
    const status = getSettlementApprovalStatus(shift);
    if (status === "approved") approved += 1;
    if (status === "pending") pending += 1;
  }
  return { approved, pending };
}

export function settlementApprovalRequiresNote(shift: CashSettlementShiftRead): boolean {
  return Math.abs(settlementNumber(shift.variance)) > SETTLEMENT_TOLERANCE + 1e-9;
}

export function settlementStatusLabel(
  status: SettlementStatus,
  labels: DailySummaryLabels,
): string {
  if (status === "shortage") return labels.settlementShortage;
  if (status === "overage") return labels.settlementOverage;
  if (status === "settled") return labels.settlementSettled;
  return labels.settlementUnsettled;
}

export function settlementStatusTone(
  status: SettlementStatus,
): "danger" | "warning" | "success" | "outline" {
  if (status === "shortage") return "danger";
  if (status === "overage") return "warning";
  if (status === "settled") return "success";
  return "outline";
}

export function countSettlementStatuses(shifts: CashSettlementShiftRead[]) {
  const counts: Record<SettlementStatus, number> = {
    unsettled: 0,
    shortage: 0,
    overage: 0,
    settled: 0,
  };
  for (const shift of shifts) counts[getSettlementStatus(shift)] += 1;
  return counts;
}

export function settlementProgress(shifts: CashSettlementShiftRead[]) {
  const counted = shifts.filter(isShiftCounted).length;
  const total = shifts.length;
  return {
    counted,
    total,
    percent: total > 0 ? Math.round((counted / total) * 100) : 0,
  };
}

function searchText(shift: CashSettlementShiftRead): string {
  return [
    shift.id,
    shift.user?.full_name,
    shift.user?.username,
    ...shift.movements.flatMap((movement) => [
      movement.type,
      movement.reference_type,
      movement.reference_id,
      movement.reference_no,
      movement.notes,
    ]),
  ]
    .filter((value) => value !== null && value !== undefined)
    .join(" ")
    .toLocaleLowerCase();
}

export function buildSettlementSearchIndex(
  shifts: CashSettlementShiftRead[],
): Map<number, string> {
  return new Map(shifts.map((shift) => [shift.id, searchText(shift)]));
}

export function filterSettlementShifts(
  shifts: CashSettlementShiftRead[],
  query: string,
  status: SettlementStatusFilter,
  searchIndex?: Map<number, string>,
): CashSettlementShiftRead[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return shifts.filter((shift) => {
    if (status !== "all" && getSettlementStatus(shift) !== status) return false;
    if (!normalizedQuery) return true;
    const text = searchIndex?.get(shift.id) ?? searchText(shift);
    return text.includes(normalizedQuery);
  });
}

export function sortSettlementShifts(
  shifts: CashSettlementShiftRead[],
  sort: SettlementSort,
): CashSettlementShiftRead[] {
  const timestamp = (value?: string | null) => {
    const parsed = value ? new Date(value).getTime() : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return [...shifts].sort((a, b) => {
    if (sort === "shortage") {
      return settlementNumber(b.variance) - settlementNumber(a.variance);
    }
    if (sort === "overage") {
      return settlementNumber(a.variance) - settlementNumber(b.variance);
    }
    return timestamp(b.closed_at) - timestamp(a.closed_at) || b.id - a.id;
  });
}

export function projectedSettlementVariance(
  expected: unknown,
  counted: unknown,
): number | null {
  if (counted === "" || counted === null || counted === undefined) return null;
  const amount = Number(counted);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Number((settlementNumber(expected) - amount).toFixed(10));
}

const rawNumber = csvRawNumber;

function auditActor(audit?: CashSettlementAudit | null): string {
  return audit?.created_by_name || audit?.created_by_username || "";
}

export function buildCashSettlementCsv(
  data: CashSettlementRead,
  labels: DailySummaryLabels,
  typeLabel: (type: string) => string,
): string {
  const summary = data.summary;
  const rows: unknown[][] = [
    [labels.settlementDate, data.date],
    [labels.settlementExpected, rawNumber(summary.total_expected)],
    [labels.settlementExpectedCounted, rawNumber(summary.total_expected_counted ?? summary.total_expected)],
    [labels.settlementActual, rawNumber(summary.total_actual)],
    [labels.settlementVariance, rawNumber(summary.total_variance)],
    [labels.settlementCashIn, rawNumber(summary.total_in)],
    [labels.settlementCashOut, rawNumber(summary.total_out)],
    [labels.settlementNetFlow, rawNumber(summary.net_flow)],
    [labels.shiftDetailsTitle, summary.shift_count],
    [],
    [
      labels.settlementDate,
      labels.settlementShiftId,
      labels.settlementEmployee,
      labels.settlementOpened,
      labels.settlementClosed,
      labels.settlementStatus,
      labels.settlementApproval,
      labels.settlementSettledBy,
      labels.settlementSettledAt,
      labels.settlementApprovedBy,
      labels.settlementApprovedAt,
      labels.settlementNote,
      labels.settlementApprovalNote,
      labels.settlementExpected,
      labels.settlementActual,
      labels.settlementVariance,
      labels.settlementSales,
      labels.settlementInvoices,
      labels.discountTotal,
      labels.settlementCashIn,
      labels.settlementCashOut,
      labels.settlementNetFlow,
      labels.settlementMovementType,
      labels.settlementDirection,
      labels.settlementMovementAmount,
      labels.settlementMethod,
      labels.settlementReference,
      labels.settlementNotes,
    ],
  ];

  for (const shift of data.shifts) {
    const movements = shift.movements.length > 0 ? shift.movements : [null];
    for (const [movementIndex, movement] of movements.entries()) {
      const firstRow = movementIndex === 0;
      rows.push([
        data.date,
        shift.id,
        shift.user?.full_name || shift.user?.username || "",
        shift.opened_at || "",
        shift.closed_at || "",
        settlementStatusLabel(getSettlementStatus(shift), labels),
        settlementApprovalLabel(getSettlementApprovalStatus(shift), labels),
        auditActor(shift.settlement_audit),
        shift.settlement_audit?.created_at || "",
        auditActor(shift.approval_audit),
        shift.approval_audit?.created_at || "",
        shift.settlement_audit?.note || "",
        shift.approval_audit?.note || "",
        firstRow ? rawNumber(shift.expected_closing_cash) : "",
        firstRow ? rawNumber(shift.actual_closing_cash) : "",
        firstRow ? rawNumber(shift.variance) : "",
        firstRow ? rawNumber(shift.total_sales) : "",
        firstRow ? shift.invoice_count : "",
        firstRow ? rawNumber(shift.discount_total) : "",
        firstRow ? rawNumber(shift.cash_in_total) : "",
        firstRow ? rawNumber(shift.cash_out_total) : "",
        firstRow ? rawNumber(shift.net_cash_flow) : "",
        movement ? typeLabel(movement.type) : "",
        movement?.direction === "in"
          ? labels.settlementMoveIn
          : movement?.direction === "out"
            ? labels.settlementMoveOut
            : "",
        rawNumber(movement?.amount),
        movement?.payment_method || "",
        movement?.reference_no ||
          (movement?.reference_type
            ? `${movement.reference_type}${movement.reference_id != null ? ` #${movement.reference_id}` : ""}`
            : ""),
        movement?.notes || "",
      ]);
    }
  }

  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
