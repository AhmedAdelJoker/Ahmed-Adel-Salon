import {
  useQuery,
  useMutation,
  useQueryClient,
  type UseQueryOptions,
  type UseMutationOptions,
} from "@tanstack/react-query";
import { api } from "@/services/api";
import {
  normalizeListResponse,
  normalizeItemResponse,
} from "@/services/apiAdapter";
import type { PaginatedParams, PaginatedResult } from "@/types/common";
import type {
  ApproveSettlementResult,
  CashSettlementArchiveRead,
  CashSettlementRead,
  CashSettlementShiftRead,
  ReopenSettlementResult,
  SettleShiftResult,
} from "@/features/daily-summary/types";

const queryKeys = {
  employees: ["employees"],
  employeesArchive: ["employees", "archive"],
  employeeStats: ["employees", "stats"],
  employeePerformance: ["reports", "employee-performance"],
  dailySummary: ["reports", "daily-summary"],
  products: ["products"],
  inventoryLogs: ["products", "logs"],
  invoices: ["invoices"],
  services: ["services"],
  businessSettings: ["businessSettings"],
  customers: ["customers"],
  expenses: ["expenses"],
} as const;

 
type AnyRecord = Record<string, any>;

function fetchEmployeesArchive(params?: PaginatedParams): Promise<PaginatedResult<AnyRecord>> {
  return api.get("/employees/archive", { params }).then((r) => normalizeListResponse(r));
}

function fetchEmployeeStats(): Promise<AnyRecord> {
  return api.get("/employees/stats").then((r) => r.data);
}

function fetchProducts(params?: PaginatedParams): Promise<unknown> {
  return api.get("/products", { params }).then((r) => r.data);
}

function fetchInvoices(params?: PaginatedParams): Promise<PaginatedResult<AnyRecord>> {
  return api.get("/invoices", { params }).then((r) => normalizeListResponse(r));
}

function fetchServices(params?: PaginatedParams): Promise<unknown> {
  return api.get("/services", { params }).then((r) => r.data);
}

function fetchBusinessSettings(): Promise<unknown> {
  return api.get("/business-settings").then((r) => normalizeItemResponse(r));
}

function fetchCustomers(params?: PaginatedParams): Promise<PaginatedResult<AnyRecord>> {
  return api
    .get("/customers", { params })
    .then((r) => normalizeListResponse(r));
}

function fetchExpenses(params?: PaginatedParams): Promise<unknown> {
  // /expenses now answers the unified envelope ({items,total,total_amount});
  // callers of this hook expect the rows array, so unwrap it here.
  return api
    .get("/expenses", { params })
    .then((r) => normalizeListResponse(r).items);
}

function fetchEmployeePerformance(params: {
  from_date: string;
  to_date: string;
  page?: number;
  page_size?: number;
  search?: string;
}): Promise<any> {
  return api.get("/reports/employee-performance", { params }).then((r) => r.data);
}

export interface InventoryLogsParams {
  type?: string;
  product_id?: number;
  q?: string;
  from_date?: string;
  to_date?: string;
  page?: number;
  page_size?: number;
}

function fetchInventoryLogs(params: InventoryLogsParams): Promise<any> {
  return api.get("/products/logs/all", { params }).then((r) => r.data);
}

function fetchDailySummary(date: string): Promise<any> {
  return api.get("/pos-shifts/daily-summary", { params: { date_str: date } }).then(
    (r) => r.data,
  );
}

function fetchDailySummaryArchive(
  startDate: string,
  endDate: string,
  limit: number,
): Promise<any[]> {
  return api
    .get("/pos-shifts/daily-summary-archive", {
      params: { start_date: startDate, end_date: endDate, limit },
    })
    .then((r) => r.data);
}

type QueryOpts<T> = Omit<UseQueryOptions<T>, "queryKey" | "queryFn">;

export function useEmployeeStats<T = AnyRecord>(
  options: QueryOpts<T> = {},
) {
  return useQuery<T>({
    queryKey: [...queryKeys.employeeStats],
    queryFn: () => fetchEmployeeStats() as Promise<T>,
    staleTime: 30_000,
    ...options,
  });
}

export function useEmployeesArchive<T = AnyRecord>(
  params: PaginatedParams = {},
  options: QueryOpts<PaginatedResult<T>> = {},
) {
  return useQuery<PaginatedResult<T>>({
    queryKey: [...queryKeys.employeesArchive, params],
    queryFn: () => fetchEmployeesArchive(params) as Promise<PaginatedResult<T>>,
    staleTime: 60_000,
    ...options,
  });
}

export function useProducts<T = unknown>(
  params: PaginatedParams = {},
  options: QueryOpts<T> = {},
) {
  return useQuery<T>({
    queryKey: [...queryKeys.products, params],
    queryFn: () => fetchProducts(params) as Promise<T>,
    staleTime: 60_000,
    ...options,
  });
}

export function useInvoices(
  params: PaginatedParams = {},
  options: QueryOpts<PaginatedResult<AnyRecord>> = {},
) {
  return useQuery({
    queryKey: [...queryKeys.invoices, params],
    queryFn: () => fetchInvoices(params),
    staleTime: 30_000,
    ...options,
  });
}

export function useServices<T = unknown>(
  params: PaginatedParams = {},
  options: QueryOpts<T> = {},
) {
  return useQuery<T>({
    queryKey: [...queryKeys.services, params],
    queryFn: () => fetchServices(params) as Promise<T>,
    staleTime: 60_000,
    ...options,
  });
}

export function useBusinessSettings<T = unknown>(options: QueryOpts<T> = {}) {
  return useQuery<T>({
    queryKey: queryKeys.businessSettings,
    queryFn: fetchBusinessSettings as () => Promise<T>,
    staleTime: 120_000,
    ...options,
  });
}

export function useCustomers(
  params: PaginatedParams = { page: 1, page_size: 20 },
  options: QueryOpts<PaginatedResult<AnyRecord>> = {},
) {
  return useQuery({
    queryKey: [...queryKeys.customers, params],
    queryFn: () => fetchCustomers(params),
    staleTime: 30_000,
    ...options,
  });
}

export function useExpenses<T = unknown>(
  params: PaginatedParams = { page: 1, page_size: 20 },
  options: QueryOpts<T> = {},
) {
  return useQuery<T>({
    queryKey: [...queryKeys.expenses, params],
    queryFn: () => fetchExpenses(params) as Promise<T>,
    staleTime: 30_000,
    ...options,
  });
}

export function useEmployeePerformance(
  params: {
    from_date: string;
    to_date: string;
    page?: number;
    page_size?: number;
    search?: string;
  },
  options: QueryOpts<any> = {},
) {
  return useQuery({
    queryKey: [...queryKeys.employeePerformance, params],
    queryFn: () => fetchEmployeePerformance(params),
    staleTime: 30_000,
    placeholderData: (previousData) => previousData, // keepPreviousData equivalent
    ...options,
  });
}

export function useInventoryLogs(
  params: InventoryLogsParams = {},
  options: QueryOpts<any> = {},
) {
  return useQuery({
    queryKey: [...queryKeys.inventoryLogs, params],
    queryFn: () => fetchInventoryLogs(params),
    staleTime: 30_000,
    placeholderData: (previousData) => previousData, // keepPreviousData equivalent
    ...options,
  });
}

export function useDailySummary(date: string, options: QueryOpts<any> = {}) {
  return useQuery({
    queryKey: [...queryKeys.dailySummary, date],
    queryFn: () => fetchDailySummary(date),
    staleTime: 30_000,
    placeholderData: (previousData) => previousData, // keepPreviousData equivalent
    ...options,
  });
}

export function useDailySummaryArchive(
  startDate: string,
  endDate: string,
  limit = 30,
  options: QueryOpts<any[]> = {},
) {
  return useQuery({
    queryKey: [...queryKeys.dailySummary, "archive", startDate, endDate, limit],
    queryFn: () => fetchDailySummaryArchive(startDate, endDate, limit),
    staleTime: 30_000,
    placeholderData: (previousData) => previousData,
    ...options,
  });
}

export function fetchCashSettlement(
  date: string,
  detail: "summary" | "full" = "full",
): Promise<CashSettlementRead> {
  return api
    .get("/pos-shifts/cash-settlement", { params: { date_str: date, detail } })
    .then((r) => r.data);
}

export function useCashSettlement(
  date: string,
  detail: "summary" | "full" = "summary",
  options: QueryOpts<CashSettlementRead> = {},
) {
  return useQuery({
    queryKey: [...queryKeys.dailySummary, "settlement", date, detail],
    queryFn: () => fetchCashSettlement(date, detail),
    staleTime: 30_000,
    placeholderData: (previousData) => previousData,
    ...options,
  });
}

export function fetchCashSettlementShiftDetail(
  shiftId: number,
): Promise<CashSettlementShiftRead> {
  return api
    .get(`/pos-shifts/cash-settlement/shifts/${shiftId}/detail`)
    .then((r) => r.data);
}

export function useCashSettlementShiftDetail(shiftId: number | null) {
  return useQuery({
    queryKey: [...queryKeys.dailySummary, "settlement-detail", shiftId],
    queryFn: () => fetchCashSettlementShiftDetail(shiftId as number),
    enabled: shiftId != null,
    staleTime: 30_000,
  });
}

export function fetchCashSettlementArchive(
  startDate: string,
  endDate: string,
): Promise<CashSettlementArchiveRead> {
  return api
    .get("/pos-shifts/cash-settlement/archive", {
      params: { start_date: startDate, end_date: endDate },
    })
    .then((r) => r.data);
}

export function useCashSettlementArchive(
  startDate: string,
  endDate: string,
  options: QueryOpts<CashSettlementArchiveRead> = {},
) {
  return useQuery({
    queryKey: [...queryKeys.dailySummary, "settlement-archive", startDate, endDate],
    queryFn: () => fetchCashSettlementArchive(startDate, endDate),
    staleTime: 30_000,
    placeholderData: (previousData) => previousData,
    ...options,
  });
}

export function settleShift(
  shiftId: number,
  payload: {
    counted_cash: number;
    settlement_note?: string;
    variance_reason?: string;
    denominations_json?: string;
    discrepancy_note?: string;
  },
): Promise<SettleShiftResult> {
  return api.post(`/pos-shifts/${shiftId}/settle`, payload).then((r) => r.data);
}

export function approveCashSettlement(
  shiftId: number,
  payload: { review_note?: string },
): Promise<ApproveSettlementResult> {
  return api.post(`/pos-shifts/${shiftId}/settlement/approve`, payload).then((r) => r.data);
}

export function reopenCashSettlement(
  shiftId: number,
  payload: { reason: string },
): Promise<ReopenSettlementResult> {
  return api.post(`/pos-shifts/${shiftId}/settlement/reopen`, payload).then((r) => r.data);
}

export function fetchCashSettlementExport(date: string): Promise<Blob> {
  return api
    .get("/pos-shifts/cash-settlement/export.xlsx", {
      params: { date_str: date },
      responseType: "blob",
    })
    .then((r) => r.data);
}

export function useInvalidateEmployees(): () => void {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKeys.employees });
  };
}

export function useInvalidateProducts(): () => void {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKeys.products });
  };
}

export function useInvalidateInventoryLogs(): () => void {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKeys.inventoryLogs });
  };
}

export function useInvalidateInvoices(): () => void {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKeys.invoices });
  };
}

export function useInvalidateServices(): () => void {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKeys.services });
  };
}

export function useInvalidateBusinessSettings(): () => void {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKeys.businessSettings });
  };
}

export function useInvalidateCustomers(): () => void {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKeys.customers });
  };
}

export function useInvalidateExpenses(): () => void {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: queryKeys.expenses });
  };
}

// Re-export for callers that import useMutation patterns from here
export { useMutation, useQueryClient };
export type { UseMutationOptions };
