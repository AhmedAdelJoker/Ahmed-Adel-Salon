/**
 * Operational reports — pure aggregation.
 *
 * These functions are deliberately free of React and of the network. They take
 * the rows the API returned and produce the numbers the page renders, which
 * makes every financial rule in this feature testable with a fixture instead
 * of a running server.
 *
 * The two rules that matter most:
 *  - `revenue` is the invoice total (net of discount, including tax), and the
 *    same total is allocated across its lines so the staff table reconciles
 *    with the sales KPI;
 *  - products are not services, and a line's `employee_id` is the performer —
 *    the invoice barber is only a fallback when the line does not name one.
 */

import type {
  AppointmentSummary,
  CashDay,
  CashSummary,
  InvoiceSummary,
  LedgerRow,
  ServiceRank,
  StaffRank,
} from "@/features/operational-reports/types";
import {
  appointmentBucket,
  dayKeys,
  invoiceLineId,
  invoiceLineKind,
  invoicePaymentSplits,
  isInternalTransfer,
  isManualDeposit,
  isManualWithdraw,
  isSalaryAdvanceReversal,
  isVoidedInvoice,
  isVoidedTxn,
  itemQuantity,
  itemRevenue,
  normalizeServiceName,
  parseHourOfDay,
  paymentMethodKey,
  safeNum,
  salonDayKey,
  salonTime,
  shortDayLabel,
  transactionTypeKey,
} from "@/features/operational-reports/utils";

export interface RangeLike {
  from: string;
  to: string;
}

export interface InvoiceFetchResult {
  items: Array<Record<string, unknown>>;
  total: number;
  truncated: boolean;
}

export interface CashFetchResult {
  items: Array<Record<string, unknown>>;
  total: number;
  truncated: boolean;
}

/** True when the stamp falls on a day inside the range. */
export function withinRange(dayKey: string, range: RangeLike): boolean {
  if (!dayKey) return false;
  return dayKey >= range.from && dayKey <= range.to;
}

/**
 * Cashbox movements → operating money, a daily series, a cost split and a
 * ledger.
 *
 * Internal movements are reported, never earned:
 *  - owner deposits/withdrawals are shown as `ownerDeposits`/`ownerWithdrawals`;
 *  - opening balances and settlements are shown as `internalNet`;
 *  - a salary-advance reversal reduces expenses (it is the return of an
 *    outflow that was counted when the advance was created).
 */
export function aggregateCash(
  items: Array<Record<string, unknown>>,
  range: RangeLike,
): CashSummary {
  const timeline = new Map<string, { income: number; expenses: number }>();
  const categoryTotals = new Map<string, number>();
  const methodTotals = new Map<string, number>();
  const rows: LedgerRow[] = [];

  let income = 0;
  let expenses = 0;
  let ownerDeposits = 0;
  let ownerWithdrawals = 0;
  let internalNet = 0;
  let voidedCount = 0;
  let voidedValue = 0;

  items.forEach((item) => {
    const day = salonDayKey(item.transaction_date || item.created_at);
    if (!withinRange(day, range)) return;

    const voided = isVoidedTxn(item);
    const amount = safeNum(item.amount);
    const direction = item.direction === "in" ? "in" : "out";
    const typeKey = transactionTypeKey(item.type);
    const methodKey = paymentMethodKey(item.payment_method);

    rows.push({
      id: String(item.id ?? ""),
      date: day,
      time: salonTime(item.created_at),
      note: String(item.notes ?? item.reference_no ?? "").trim(),
      category: typeKey,
      type: String(item.type ?? ""),
      typeLabelKey: typeKey,
      direction,
      amount,
      method: String(item.payment_method ?? ""),
      methodLabelKey: methodKey,
      referenceNo: String(item.reference_no ?? ""),
      voided,
    });

    if (voided) {
      voidedCount += 1;
      voidedValue += amount;
      return;
    }

    // A deleted salary advance returns money: it offsets the original cost.
    if (isSalaryAdvanceReversal(item.type)) {
      const signed = direction === "in" ? -amount : amount;
      expenses += signed;
      const bucket = timeline.get(day) ?? { income: 0, expenses: 0 };
      bucket.expenses += signed;
      timeline.set(day, bucket);
      categoryTotals.set(typeKey, (categoryTotals.get(typeKey) ?? 0) + signed);
      return;
    }

    // Owner money and balance movements: reported separately, never income.
    if (isManualDeposit(item.type)) {
      ownerDeposits += amount;
      return;
    }
    if (isManualWithdraw(item.type)) {
      ownerWithdrawals += amount;
      return;
    }
    if (isInternalTransfer(item.type)) {
      internalNet += direction === "in" ? amount : -amount;
      return;
    }

    const bucket = timeline.get(day) ?? { income: 0, expenses: 0 };
    if (direction === "in") {
      income += amount;
      bucket.income += amount;
      // The collection mix is an inflow question; counting outflows made the
      // "how money arrived" panel add expenses to the total.
      methodTotals.set(methodKey, (methodTotals.get(methodKey) ?? 0) + amount);
    } else {
      expenses += amount;
      bucket.expenses += amount;
      categoryTotals.set(typeKey, (categoryTotals.get(typeKey) ?? 0) + amount);
    }
    timeline.set(day, bucket);
  });

  const series: CashDay[] = dayKeys(range.from, range.to).map((day) => {
    const bucket = timeline.get(day) ?? { income: 0, expenses: 0 };
    return {
      date: day,
      label: shortDayLabel(day),
      income: bucket.income,
      expenses: bucket.expenses,
      net: bucket.income - bucket.expenses,
    };
  });

  const net = income - expenses;

  return {
    income,
    expenses,
    net,
    marginPct: income > 0 ? (net / income) * 100 : 0,
    ownerDeposits,
    ownerWithdrawals,
    internalNet,
    voidedCount,
    voidedValue,
    timeline: series,
    categories: Array.from(categoryTotals.entries())
      .map(([key, value]) => ({ key, labelKey: key, value }))
      .sort((a, b) => b.value - a.value),
    methods: Array.from(methodTotals.entries())
      .map(([key, value]) => ({ key, labelKey: key, value }))
      .sort((a, b) => b.value - a.value),
    rows: rows.sort((a, b) =>
      a.date === b.date ? b.time.localeCompare(a.time) : b.date.localeCompare(a.date),
    ),
    truncated: false,
    fetched: items.length,
    total: rows.length,
  };
}

/** Split a net invoice total across its lines, in proportion to line gross. */
function allocateInvoiceTotal(lines: Array<Record<string, unknown>>, invoiceTotal: number): number[] {
  const gross = lines.map((line) => Math.max(0, itemRevenue(line)));
  const totalGross = gross.reduce((sum, value) => sum + value, 0);
  if (!lines.length) return [];
  if (totalGross <= 0) {
    return lines.map((_, index) => (index === 0 ? invoiceTotal : 0));
  }
  let allocatedSoFar = 0;
  return lines.map((line, index) => {
    if (index === lines.length - 1) return invoiceTotal - allocatedSoFar;
    const share = invoiceTotal * (gross[index] / totalGross);
    allocatedSoFar += share;
    return share;
  });
}

/**
 * Invoices → net sales, a revenue bridge, a service ranking and a staff table.
 *
 * Every invoice-level total is allocated across its lines, so
 * `sum(staff.revenue) + unattributedRevenue === revenue` by construction.
 * Products are excluded from both service quantity and staff revenue.
 */
export function aggregateInvoices(
  result: InvoiceFetchResult,
  range: RangeLike,
  employeeNames: Map<number, string>,
  serviceFallback = "Service",
): InvoiceSummary {
  const customers = new Set<string>();
  const serviceMap = new Map<string, ServiceRank>();
  const staffMap = new Map<number, StaffRank>();
  const methodTotals = new Map<string, number>();
  const dayMap = new Map<string, { revenue: number; count: number }>();

  let count = 0;
  let revenue = 0;
  let grossRevenue = 0;
  let discount = 0;
  let tax = 0;
  let productCount = 0;
  let productRevenue = 0;
  let services = 0;
  let voided = 0;
  let voidedValue = 0;

  result.items.forEach((invoice) => {
    const day = salonDayKey(invoice.created_at);
    if (!withinRange(day, range)) return;

    const invoiceTotal = safeNum(invoice.total_amount ?? invoice.total ?? invoice.net_total);

    if (isVoidedInvoice(invoice)) {
      voided += 1;
      voidedValue += invoiceTotal;
      return;
    }

    count += 1;
    revenue += invoiceTotal;

    const customerId = invoice.customer_id ?? invoice.customerId;
    if (customerId !== null && customerId !== undefined && String(customerId).trim() !== "") {
      customers.add(String(customerId));
    }

    const invoiceItems = Array.isArray(invoice.items)
      ? (invoice.items as Array<Record<string, unknown>>)
      : [];
    const lineGross = invoiceItems.map((line) => Math.max(0, itemRevenue(line)));
    const grossTotal = lineGross.reduce((sum, value) => sum + value, 0);

    discount += safeNum(invoice.discount_amount);
    tax += safeNum(invoice.tax_amount);
    // An invoice without lines still contributes its total to the bridge.
    grossRevenue += invoiceItems.length ? grossTotal : invoiceTotal;

    const dayBucket = dayMap.get(day) ?? { revenue: 0, count: 0 };
    dayBucket.revenue += invoiceTotal;
    dayBucket.count += 1;
    dayMap.set(day, dayBucket);

    invoicePaymentSplits(invoice).forEach((split) => {
      const key = paymentMethodKey(split.method);
      methodTotals.set(key, (methodTotals.get(key) ?? 0) + split.amount);
    });

    const invoiceBarberId = Number(invoice.barber_id);
    const invoiceBarberName = String(invoice.barber_name ?? "").trim();
    const performers = new Set<number>();

    if (!invoiceItems.length) {
      if (Number.isFinite(invoiceBarberId) && invoiceBarberId > 0) {
        const staff = ensureStaff(staffMap, employeeNames, invoiceBarberId, invoiceBarberName);
        staff.revenue += invoiceTotal;
        staff.services += 1;
        performers.add(invoiceBarberId);
      }
    } else {
      const allocations = allocateInvoiceTotal(invoiceItems, invoiceTotal);
      invoiceItems.forEach((line, index) => {
        const allocated = allocations[index] ?? 0;
        const quantity = itemQuantity(line);
        const kind = invoiceLineKind(line);
        const rawName = String(line.service_name ?? line.name ?? "").trim();

        if (kind === "product") {
          productCount += quantity;
          productRevenue += allocated;
          return;
        }

        services += quantity;

        const id = invoiceLineId(line);
        const name = rawName || serviceFallback;
        const key = id ? `s:${id}` : `n:${normalizeServiceName(name) || "unknown"}`;
        const current = serviceMap.get(key) ?? { id, name, count: 0, revenue: 0 };
        // Prefer a real name over the fallback if a later line has one.
        if (current.name === serviceFallback && rawName) current.name = rawName;
        current.count += quantity;
        current.revenue += allocated;
        serviceMap.set(key, current);

        // The line knows who performed it; the invoice only knows the barber.
        const performerId = Number(line.employee_id ?? invoice.barber_id);
        if (!Number.isFinite(performerId) || performerId <= 0) return;

        const staff = ensureStaff(staffMap, employeeNames, performerId, invoiceBarberName);
        staff.revenue += allocated;
        staff.services += quantity;
        staff.commission += safeNum(line.commission_amount);
        performers.add(performerId);
      });
    }

    performers.forEach((id) => {
      const staff = staffMap.get(id);
      if (staff) staff.invoices += 1;
    });
  });

  const staffRanking = Array.from(staffMap.values())
    .map((staff) => ({
      ...staff,
      avgTicket: staff.invoices > 0 ? staff.revenue / staff.invoices : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const staffRevenue = staffRanking.reduce((sum, staff) => sum + staff.revenue, 0);

  return {
    count,
    revenue,
    grossRevenue,
    discount,
    tax,
    productCount,
    productRevenue,
    unattributedRevenue: Math.max(0, revenue - staffRevenue),
    bridgeDifference: grossRevenue - discount + tax - revenue,
    avgTicket: count > 0 ? revenue / count : 0,
    customers: customers.size,
    services,
    voided,
    voidedValue,
    timeline: dayKeys(range.from, range.to).map((day) => {
      const bucket = dayMap.get(day) ?? { revenue: 0, count: 0 };
      return {
        date: day,
        label: shortDayLabel(day),
        revenue: bucket.revenue,
        count: bucket.count,
      };
    }),
    serviceRanking: Array.from(serviceMap.values()).sort(
      (a, b) => b.count - a.count || b.revenue - a.revenue,
    ),
    staffRanking,
    paymentMethods: Array.from(methodTotals.entries())
      .map(([key, value]) => ({ key, labelKey: key, value }))
      .sort((a, b) => b.value - a.value),
    truncated: result.truncated,
    fetched: result.items.length,
    total: result.total,
  };
}

function ensureStaff(
  staffMap: Map<number, StaffRank>,
  employeeNames: Map<number, string>,
  id: number,
  invoiceBarberName: string,
): StaffRank {
  const existing = staffMap.get(id);
  if (existing) return existing;
  const staff: StaffRank = {
    id,
    name: employeeNames.get(id) ?? (invoiceBarberName || `#${id}`),
    revenue: 0,
    services: 0,
    invoices: 0,
    commission: 0,
    avgTicket: 0,
  };
  staffMap.set(id, staff);
  return staff;
}

/** Appointments → completion, cancellations, no-shows and real demand by hour. */
export function aggregateAppointments(
  items: Array<Record<string, unknown>>,
): AppointmentSummary {
  const hourCounts = new Map<number, number>();
  const statusCounts = new Map<string, number>();

  let booked = 0;
  let completed = 0;
  let cancelled = 0;
  let noShow = 0;
  let scheduled = 0;

  items.forEach((appointment) => {
    booked += 1;
    const bucket = appointmentBucket(appointment.status);
    if (bucket === "completed") completed += 1;
    else if (bucket === "cancelled") cancelled += 1;
    else if (bucket === "noShow") noShow += 1;
    else scheduled += 1;

    const status = String(appointment.status ?? "unknown");
    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);

    const hour = parseHourOfDay(appointment.appointment_time);
    if (hour !== null) {
      hourCounts.set(hour, (hourCounts.get(hour) ?? 0) + 1);
    }
  });

  const live = Math.max(0, booked - cancelled);

  return {
    booked,
    completed,
    cancelled,
    noShow,
    scheduled,
    completionPct: booked > 0 ? (completed / booked) * 100 : 0,
    attendancePct: live > 0 ? (completed / live) * 100 : 0,
    cancelledPct: booked > 0 ? (cancelled / booked) * 100 : 0,
    noShowPct: booked > 0 ? (noShow / booked) * 100 : 0,
    byHour: Array.from({ length: 24 }, (_, hour) => ({
      hour: `${String(hour).padStart(2, "0")}:00`,
      count: hourCounts.get(hour) ?? 0,
    })),
    byStatus: Array.from(statusCounts.entries())
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count),
    truncated: false,
  };
}

export const EMPTY_CASH: CashSummary = {
  income: 0,
  expenses: 0,
  net: 0,
  marginPct: 0,
  ownerDeposits: 0,
  ownerWithdrawals: 0,
  internalNet: 0,
  voidedCount: 0,
  voidedValue: 0,
  timeline: [],
  categories: [],
  methods: [],
  rows: [],
  truncated: false,
  fetched: 0,
  total: 0,
};

export const EMPTY_INVOICES: InvoiceSummary = {
  count: 0,
  revenue: 0,
  grossRevenue: 0,
  discount: 0,
  tax: 0,
  productCount: 0,
  productRevenue: 0,
  unattributedRevenue: 0,
  bridgeDifference: 0,
  avgTicket: 0,
  customers: 0,
  services: 0,
  voided: 0,
  voidedValue: 0,
  timeline: [],
  serviceRanking: [],
  staffRanking: [],
  paymentMethods: [],
  truncated: false,
  fetched: 0,
  total: 0,
};

export const EMPTY_APPOINTMENTS: AppointmentSummary = {
  booked: 0,
  completed: 0,
  cancelled: 0,
  noShow: 0,
  scheduled: 0,
  completionPct: 0,
  attendancePct: 0,
  cancelledPct: 0,
  noShowPct: 0,
  byHour: [],
  byStatus: [],
  truncated: false,
};
