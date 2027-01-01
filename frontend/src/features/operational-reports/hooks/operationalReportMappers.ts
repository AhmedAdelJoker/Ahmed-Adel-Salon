/**
 * Pure payload → view-model mappers for the operational reports hook.
 *
 * Extracted verbatim from `useOperationalReports.ts` (same behaviour) so the
 * most behavior-sensitive transforms live in one dependency-free module that
 * is exercised end-to-end by `operationalReportsHook.test.tsx`.
 */
import {
  EMPTY_APPOINTMENTS,
  EMPTY_CASH,
  EMPTY_INVOICES,
} from "@/features/operational-reports/types";
import type {
  OperationalAppointmentsSectionDto,
  OperationalCashSectionDto,
  OperationalInvoicesSectionDto,
  OperationalLedgerRowDto,
  OperationalNamedAmountDto,
  OperationalTargetDto,
} from "@/features/operational-reports/apiTypes";
import type {
  AppointmentSummary,
  CashSummary,
  InvoiceSummary,
  LedgerRow,
  NamedAmount,
} from "@/features/operational-reports/types";
import { shortDayLabel } from "@/features/operational-reports/utils";

/** A number the server may omit/null on a degraded section: never NaN. */
export function n(value: number | null | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mapNamedAmounts(rows: OperationalNamedAmountDto[] | undefined): NamedAmount[] {
  return (rows ?? []).map((row) => {
    const labelKey = row.label_key || row.key || "";
    return { key: labelKey, labelKey, value: n(row.value) };
  });
}

export interface OperationalTarget {
  monthlyTarget: number;
  rangeRevenue: number;
  pct: number | null;
  expectedPct: number | null;
  paceDeltaPct: number | null;
  inSingleMonth: boolean;
}

export function mapTarget(row: OperationalTargetDto | null | undefined): OperationalTarget | null {
  if (!row) return null;
  const monthlyTarget = n(row.monthly_target);
  if (monthlyTarget <= 0) return null;
  return {
    monthlyTarget,
    rangeRevenue: n(row.range_revenue),
    pct: row.pct === null || row.pct === undefined ? null : Number(row.pct),
    expectedPct: row.expected_pct === null || row.expected_pct === undefined ? null : Number(row.expected_pct),
    paceDeltaPct:
      row.pace_delta_pct === null || row.pace_delta_pct === undefined ? null : Number(row.pace_delta_pct),
    inSingleMonth: Boolean(row.in_single_month),
  };
}

export function mapLedgerRow(entry: OperationalLedgerRowDto): LedgerRow {
  return {
    id: entry.id,
    date: entry.date,
    time: entry.time,
    note: entry.note,
    category: entry.category,
    type: entry.type,
    typeLabelKey: entry.type_label_key || entry.category,
    direction: entry.direction === "in" ? "in" : "out",
    amount: n(entry.amount),
    method: entry.method,
    methodLabelKey: entry.method_label_key,
    referenceNo: entry.reference_no,
    voided: Boolean(entry.voided),
  };
}

export function mapCash(row: OperationalCashSectionDto | null | undefined): CashSummary {
  if (!row) return { ...EMPTY_CASH };
  return {
    income: n(row.income),
    expenses: n(row.expenses),
    net: n(row.net),
    marginPct: n(row.margin_pct),
    ownerDeposits: n(row.owner_deposits),
    ownerWithdrawals: n(row.owner_withdrawals),
    internalNet: n(row.internal_net),
    voidedCount: n(row.voided_count),
    voidedValue: n(row.voided_value),
    timeline: (row.timeline ?? []).map((day) => ({
      date: day.date,
      label: day.label || shortDayLabel(day.date),
      income: n(day.income),
      expenses: n(day.expenses),
      net: n(day.net),
    })),
    categories: mapNamedAmounts(row.categories),
    methods: mapNamedAmounts(row.methods),
    rows: (row.rows ?? []).map(mapLedgerRow),
    truncated: Boolean(row.truncated),
    fetched: n(row.fetched),
    total: n(row.total),
  };
}

export function mapInvoices(row: OperationalInvoicesSectionDto | null | undefined): InvoiceSummary {
  if (!row) return { ...EMPTY_INVOICES };
  return {
    count: n(row.count),
    revenue: n(row.revenue),
    grossRevenue: n(row.gross_revenue),
    discount: n(row.discount),
    tax: n(row.tax),
    productCount: n(row.product_count),
    productRevenue: n(row.product_revenue),
    unattributedRevenue: n(row.unattributed_revenue),
    bridgeDifference: n(row.bridge_difference),
    avgTicket: n(row.avg_ticket),
    customers: n(row.customers),
    services: n(row.services),
    voided: n(row.voided),
    voidedValue: n(row.voided_value),
    timeline: (row.timeline ?? []).map((day) => ({
      date: day.date,
      label: day.label || shortDayLabel(day.date),
      revenue: n(day.revenue),
      count: n(day.count),
    })),
    serviceRanking: (row.service_ranking ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      count: n(item.count),
      revenue: n(item.revenue),
    })),
    staffRanking: (row.staff_ranking ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      revenue: n(item.revenue),
      services: n(item.services),
      invoices: n(item.invoices),
      commission: n(item.commission),
      avgTicket: n(item.avg_ticket),
    })),
    paymentMethods: mapNamedAmounts(row.payment_methods),
    truncated: Boolean(row.truncated),
    fetched: n(row.fetched),
    total: n(row.total),
  };
}

export function mapAppointments(
  row: OperationalAppointmentsSectionDto | null | undefined,
): AppointmentSummary {
  if (!row) return { ...EMPTY_APPOINTMENTS };
  return {
    booked: n(row.booked),
    completed: n(row.completed),
    cancelled: n(row.cancelled),
    noShow: n(row.no_show),
    scheduled: n(row.scheduled),
    completionPct: n(row.completion_pct),
    attendancePct: n(row.attendance_pct),
    cancelledPct: n(row.cancelled_pct),
    noShowPct: n(row.no_show_pct),
    byHour: (row.by_hour ?? []).map((item) => ({ hour: item.hour, count: n(item.count) })),
    byStatus: (row.by_status ?? []).map((item) => ({ status: item.status, count: n(item.count) })),
    truncated: Boolean(row.truncated),
  };
}
