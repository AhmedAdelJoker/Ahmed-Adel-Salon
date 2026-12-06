/**
 * Payroll domain types.
 *
 * Field names are snake_case because `payrollService` normalizes the Pydantic
 * camelCase aliases at the service boundary.
 */

export interface PayrollRecord {
  id?: number | string;
  employee_id?: number | string;
  employeeId?: number | string;
  employee_name_snapshot?: string;
  role_snapshot?: string;
  net_salary?: number;
  base_salary?: number;
  commission_amount?: number;
  bonus_amount?: number;
  deduction_amount?: number;
  advance_amount?: number;
  payment_method?: string | null;
  payment_date?: string | null;
  expense_id?: number | null;
  notes?: string | null;
  status?: string;
  period_month?: number;
  period_year?: number;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

export interface AdvanceRecord {
  id?: number | string;
  employee_id?: number | string;
  employee_name?: string;
  amount?: number;
  description?: string;
  advance_date?: string;
  is_deducted?: boolean;
  payroll_record_id?: number | null;
  created_at?: string;
  [key: string]: unknown;
}

export interface PayrollSummary {
  month?: number;
  year?: number;
  total_base_salary?: number;
  total_commissions?: number;
  total_bonuses?: number;
  total_deductions?: number;
  total_advances?: number;
  total_net_salary?: number;
  paid_total?: number;
  unpaid_total?: number;
  employees_count?: number;
  paid_count?: number;
  unpaid_count?: number;
  cancelled_count?: number;
  average_net_salary?: number;
  total_payroll?: number;
  total_employees?: number;
  [key: string]: unknown;
}

export interface PayrollStatusSlice {
  status: string;
  count: number;
  amount: number;
}

export interface PayrollTopEarner {
  employee_id: number;
  name: string;
  role?: string | null;
  net_salary: number;
  status: string;
}

export interface PayrollPaymentMethodSlice {
  method: string;
  count: number;
  amount: number;
}

export interface PayrollAdvanceAgingBucket {
  bucket: string;
  count: number;
  amount: number;
}

export interface PayrollComposition {
  base: number;
  commissions: number;
  bonuses: number;
  deductions: number;
  advances: number;
  gross: number;
  net: number;
}

export interface PayrollInsights {
  month: number;
  year: number;
  status_mix: PayrollStatusSlice[];
  top_earners: PayrollTopEarner[];
  payment_methods: PayrollPaymentMethodSlice[];
  advance_aging: PayrollAdvanceAgingBucket[];
  composition: PayrollComposition;
  pending_advances: number;
  pending_advances_count: number;
  average_net: number;
  median_net: number;
  headcount: number;
  paid_count: number;
  unpaid_count: number;
  cancelled_count: number;
}

export interface ExpectedNetData {
  employee_id?: number;
  employee_name?: string;
  employment_type?: string;
  base_salary_config?: number;
  earned_base_salary?: number;
  commission_amount?: number;
  attendance_bonus?: number;
  discipline_bonus?: number;
  fixed_deductions?: number;
  social_insurance_amount?: number;
  income_tax_amount?: number;
  auto_deduction?: number;
  late_penalties?: number;
  absence_penalties?: number;
  advance_amount?: number;
  net_salary?: number;
  metrics?: {
    expected_days?: number;
    actual_days?: number;
    missed_days?: number;
    attendance_percent?: number;
  };
}

export interface Period {
  month: number;
  year: number;
}

export interface PayData {
  payment_method: string;
  notes: string;
}

export interface AdvanceData {
  employee_id: string;
  amount: string;
  description: string;
  advance_date: string;
}

export interface EditData {
  base_salary: number;
  commission_amount: number;
  bonus_amount: number;
  deduction_amount: number;
  advance_amount: number;
  payment_method: string;
  notes: string;
}

export type PayrollSortKey = "net" | "name" | "base" | "status" | "payment_date";

/** Monthly Egyptian-style discharge: one sheet per month + employee. */
export interface SalaryDischargeItem {
  id: number;
  payroll_record_id: number | null;
  employee_id: number;
  employee_name_snapshot: string;
  role_snapshot: string | null;
  base_salary: number;
  commission_amount: number;
  bonus_amount: number;
  deduction_amount: number;
  advance_amount: number;
  net_salary: number;
  departure_day: number | null;
  days_worked_in_month: number;
  payroll_record_status: string | null;
  created_at: string;
}

export type SalaryDischargeStatus = "draft" | "approved" | "paid" | "cancelled";

export interface SalaryDischarge {
  id: number;
  month: number;
  year: number;
  status: SalaryDischargeStatus;
  notes?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  items: SalaryDischargeItem[];
  total_net_salary: number;
}

export interface SalaryDischargePayOutcome {
  discharge_id: number;
  paid_count: number;
  total_amount: number;
}

export interface SalaryDischargeCreatePayload {
  month: number;
  year: number;
  employee_ids?: number[];
  notes?: string;
}

