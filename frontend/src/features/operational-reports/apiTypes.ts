/**
 * The wire shape of `/reports/operational` and its sub-resources.
 *
 * Mirrors the Pydantic models in backend/app/schemas/report.py
 * (OperationalReportRead, OperationalLedgerRead, …). snake_case is the only
 * spelling the server speaks: a rename must fail the TypeScript build here
 * instead of silently rendering a zero on screen.
 */

export interface OperationalRangeDto {
  from: string;
  to: string;
}

export interface OperationalNamedAmountDto {
  key: string;
  label_key: string;
  value: number;
}

export interface OperationalCashDayDto {
  date: string;
  label: string;
  income: number;
  expenses: number;
  net: number;
}

export interface OperationalLedgerRowDto {
  id: number | string;
  date: string;
  time: string;
  note: string;
  category: string;
  type: string;
  type_label_key: string;
  direction: string;
  amount: number;
  method: string;
  method_label_key: string;
  reference_no: string;
  voided: boolean;
}

export interface OperationalCashSectionDto {
  income: number;
  expenses: number;
  net: number;
  margin_pct: number;
  owner_deposits: number;
  owner_withdrawals: number;
  internal_net: number;
  voided_count: number;
  voided_value: number;
  timeline: OperationalCashDayDto[];
  categories: OperationalNamedAmountDto[];
  methods: OperationalNamedAmountDto[];
  rows: OperationalLedgerRowDto[];
  truncated: boolean;
  fetched: number;
  total: number;
}

export interface OperationalInvoiceDayDto {
  date: string;
  label: string;
  revenue: number;
  count: number;
}

export interface OperationalServiceRankDto {
  id: number | null;
  name: string;
  count: number;
  revenue: number;
}

export interface OperationalStaffRankDto {
  id: number | null;
  name: string;
  revenue: number;
  services: number;
  invoices: number;
  commission: number;
  avg_ticket: number;
}

export interface OperationalInvoicesSectionDto {
  count: number;
  revenue: number;
  gross_revenue: number;
  discount: number;
  tax: number;
  product_count: number;
  product_revenue: number;
  unattributed_revenue: number;
  bridge_difference: number;
  avg_ticket: number;
  customers: number;
  services: number;
  voided: number;
  voided_value: number;
  timeline: OperationalInvoiceDayDto[];
  service_ranking: OperationalServiceRankDto[];
  staff_ranking: OperationalStaffRankDto[];
  payment_methods: OperationalNamedAmountDto[];
  truncated: boolean;
  fetched: number;
  total: number;
}

export interface OperationalHourCountDto {
  hour: string;
  count: number;
}

export interface OperationalStatusCountDto {
  status: string;
  count: number;
}

export interface OperationalAppointmentsSectionDto {
  booked: number;
  completed: number;
  cancelled: number;
  no_show: number;
  scheduled: number;
  completion_pct: number;
  attendance_pct: number;
  cancelled_pct: number;
  no_show_pct: number;
  by_hour: OperationalHourCountDto[];
  by_status: OperationalStatusCountDto[];
  truncated: boolean;
}

export interface OperationalPreviousDto {
  cash: OperationalCashSectionDto | null;
  invoices: OperationalInvoicesSectionDto | null;
}

export interface OperationalTargetDto {
  monthly_target: number;
  range_revenue: number;
  pct: number | null;
  expected_pct: number | null;
  pace_delta_pct: number | null;
  in_single_month: boolean;
}

export interface OperationalFailuresDto {
  cash?: boolean;
  invoices?: boolean;
  appointments?: boolean;
  previous_cash?: boolean;
  previous_invoices?: boolean;
}

export interface OperationalReportPayload {
  range: OperationalRangeDto;
  previous_range: OperationalRangeDto | null;
  cash: OperationalCashSectionDto | null;
  invoices: OperationalInvoicesSectionDto | null;
  appointments: OperationalAppointmentsSectionDto | null;
  previous: OperationalPreviousDto | null;
  target: OperationalTargetDto;
  failures: OperationalFailuresDto;
}

export interface OperationalLedgerPayload {
  items: OperationalLedgerRowDto[];
  total: number;
  page: number;
  page_size: number;
  voided_count: number;
  voided_value: number;
}

export interface DemandHeatmapPayload {
  invoices: number[][];
  appointments: number[][];
}

export interface DataQualityCheckDto {
  key: string;
  count: number;
  severity: string;
}

export interface DataQualityPayload {
  checks: DataQualityCheckDto[];
  total_issues: number;
}

export interface CustomerCohortDto {
  /** Salon month (YYYY-MM) of the cohort members' first real invoice. */
  cohort: string;
  size: number;
  /** Share (%) of the cohort with an invoice n months later; index 0 = 100. */
  retention: number[];
}

export interface CustomerCohortsPayload {
  cohorts: CustomerCohortDto[];
}
