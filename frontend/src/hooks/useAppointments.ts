import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { isServiceProviderJobTitle } from "@/features/hr/utils/helpers";

interface AppointmentParams {
  dateFilter?: string;
  startDate?: string;
  endDate?: string;
  enabled?: boolean;
}

interface WaitlistParams {
  target_date?: string;
  status_filter?: string;
  [key: string]: unknown;
}

interface AppointmentResponse {
  data: unknown;
  total?: number;
}

// ═══════════════════════════════════════════════════════════════
// QUERY KEYS — Single Source of Truth for React Query
// ═══════════════════════════════════════════════════════════════

export const QUERY_KEYS = {
  appointments: ["appointments"],
  appointmentAnalytics: (params) => ["appointments", "analytics", params],
  appointmentSummary: (params) => ["appointments", "summary", params],
  appointmentTemplates: ["appointments", "templates"],
  appointmentDetail: (id) => ["appointments", id],
  appointmentsByDate: (dateFilter, startDate, endDate) => [
    "appointments",
    { dateFilter, startDate, endDate },
  ],
  customers: ["customers"],
  customersPaginated: (params) => ["customers", "paginated", params],
  customerDetail: (id) => ["customers", id],
  customerStats: ["customers", "stats"],
  customerActivityLogs: (id) => ["customers", "activity-logs", id],
  customerInvoices: (id) => ["customers", "invoices", id],
  employees: ["employees"],
  services: ["services"],
  serviceCategories: ["service-categories"],
  waitlist: ["waitlist"],
};

// ═══════════════════════════════════════════════════════════════
// APPOINTMENTS HOOKS
// ═══════════════════════════════════════════════════════════════

const APPOINTMENTS_PAGE_SIZE = 500;
const APPOINTMENTS_MAX_FETCH = 5000;

/**
 * Fetch the full appointments list for a range, page by page.
 *
 * The board filters client-side, so it needs the whole range — but the old
 * single `limit: 1000` request silently truncated wider ranges (adaptList
 * dropped the total, so nothing noticed). The backend reports the true
 * total in X-Total-Count; page until it is collected, bounded by
 * APPOINTMENTS_MAX_FETCH with a console warning instead of silent loss.
 */
export async function fetchAllAppointments(
  params: Pick<AppointmentParams, "dateFilter" | "startDate" | "endDate"> = {},
): Promise<any[]> {
  const { dateFilter = "today", startDate, endDate } = params;
  const base: Record<string, unknown> = {
    date_filter: dateFilter,
    limit: APPOINTMENTS_PAGE_SIZE,
    // Opt into the envelope contract; the backend still sends the legacy
    // X-Total-Count headers either way for clients that have not migrated.
    envelope: true,
  };
  if (dateFilter === "custom" && startDate && endDate) {
    base.start_date = startDate;
    base.end_date = endDate;
  }
  const all: any[] = [];
  let skip = 0;
  let total = Number.POSITIVE_INFINITY;
  while (all.length < total && all.length < APPOINTMENTS_MAX_FETCH) {
    const res = await api.get("/appointments", { params: { ...base, skip } });
    const envelopeTotal = Number(
      (res.data as { total?: number } | undefined)?.total ??
        res.headers?.["x-total-count"],
    );
    if (Number.isFinite(envelopeTotal)) total = envelopeTotal;
    const page = Array.isArray(res.data)
      ? adaptList(res)
      : (res.data?.items ?? []);
    if (page.length === 0) break;
    all.push(...page);
    skip += page.length;
    if (!Number.isFinite(envelopeTotal)) break;
  }
  if (Number.isFinite(total) && all.length < total) {
    console.warn(
      `[appointments] fetched ${all.length} of ${total} for dateFilter=${dateFilter} (safety cap ${APPOINTMENTS_MAX_FETCH})`,
    );
  }
  return all;
}

export interface AppointmentAnalytics {
  total: number;
  by_status: Record<string, number>;
  completed: number;
  cancelled: number;
  no_show: number;
  no_show_rate: number;
  estimated_revenue: string | number;
  peak_hours: { hour: number; count: number }[];
  top_services: { name: string; count: number }[];
  barber_load: { name: string; count: number }[];
}

/** GET /appointments/summary - server-authoritative board KPIs (APPT-11). */
export interface AppointmentSummary {
  total: number;
  by_status: Record<string, number>;
  online: number;
  waiting: number;
  at_reception: number;
  cancelled: number;
  late: number;
  /** Chair-minutes for a concrete day; null for "all" or multi-day ranges. */
  capacity_minutes: number | null;
  booked_minutes: number | null;
  utilization_percent: number | null;
}

/**
 * One aggregate behind the board's KPI strip and capacity gauge.
 *
 * The numbers used to be recounted in the browser from whichever list page
 * was loaded, so the strip could disagree with the tabs, the board and the
 * server after pagination or the fetch cap. This reads the server aggregate
 * for the same date range (and optional barber) the board is showing.
 */
export function useAppointmentSummary({
  dateFilter = "today",
  startDate,
  endDate,
  barberId,
  enabled = true,
}: AppointmentParams & { barberId?: number | string | null } = {}) {
  const scopedBarberId =
    barberId && barberId !== "all" ? Number(barberId) : undefined;
  const params = {
    dateFilter,
    startDate: dateFilter === "custom" ? startDate : undefined,
    endDate: dateFilter === "custom" ? endDate : undefined,
    barberId:
      scopedBarberId !== undefined && Number.isFinite(scopedBarberId)
        ? scopedBarberId
        : undefined,
  };
  return useQuery({
    queryKey: QUERY_KEYS.appointmentSummary(params),
    queryFn: async () => {
      const res = await api.get("/appointments/summary", {
        params: {
          date_filter: dateFilter,
          ...(params.startDate && params.endDate
            ? { start_date: params.startDate, end_date: params.endDate }
            : {}),
          ...(params.barberId ? { barber_id: params.barberId } : {}),
        },
      });
      return res.data as AppointmentSummary;
    },
    enabled,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
}

/**
 * Range-scoped operational analytics (no-show rate, peak hours, service
 * popularity, barber load) from the server aggregate.
 */
export function useAppointmentAnalytics({
  dateFilter = "today",
  startDate,
  endDate,
}: AppointmentParams = {}) {
  const params = {
    dateFilter,
    startDate: dateFilter === "custom" ? startDate : undefined,
    endDate: dateFilter === "custom" ? endDate : undefined,
  };
  return useQuery({
    queryKey: QUERY_KEYS.appointmentAnalytics(params),
    queryFn: async () => {
      const res = await api.get("/appointments/analytics", {
        params: {
          date_filter: dateFilter,
          ...(params.startDate && params.endDate
            ? { start_date: params.startDate, end_date: params.endDate }
            : {}),
        },
      });
      return res.data as AppointmentAnalytics;
    },
    staleTime: 60_000,
  });
}

/**
 * Hook to fetch appointments with filters.
 * Uses React Query for automatic caching and refetching.
 */
export function useAppointments({
  dateFilter = "today",
  startDate,
  endDate,
  enabled = true,
}: AppointmentParams = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.appointmentsByDate(dateFilter, startDate, endDate),
    queryFn: () => fetchAllAppointments({ dateFilter, startDate, endDate }),
    enabled,
    staleTime: 30_000, // 30 seconds
    refetchOnWindowFocus: false,
  });
}

/**
 * Hook to fetch a single appointment by ID.
 */
export function useAppointment(appointmentId) {
  return useQuery({
    queryKey: QUERY_KEYS.appointmentDetail(appointmentId),
    queryFn: async () => {
      const res = await api.get(`/appointments/${appointmentId}`);
      return res.data;
    },
    enabled: !!appointmentId,
    staleTime: 30_000,
  });
}

/**
 * Hook to create a new appointment.
 */
export function useCreateAppointment() {
  const queryClient = useQueryClient();

  return useMutation<unknown, Error, Record<string, unknown>>({
    mutationFn: async (data) => {
      const res = await api.post("/appointments", data);
      return res.data;
    },
    onSuccess: () => {
      // Invalidate all appointment queries to refetch
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
    },
  });
}

/**
 * Hook to update an appointment (full update).
 */
export function useUpdateAppointment() {
  const queryClient = useQueryClient();

  return useMutation<unknown, Error, { id: number | string; data: Record<string, unknown> }>({
    mutationFn: async ({ id, data }) => {
      const res = await api.put(`/appointments/${id}`, data);
      return res.data;
    },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.appointmentDetail(id),
      });
    },
  });
}

/**
 * Hook to partially update an appointment (PATCH).
 */
export function usePatchAppointment() {
  const queryClient = useQueryClient();

  return useMutation<unknown, Error, { id: number | string; data: Record<string, unknown> }>({
    mutationFn: async ({ id, data }) => {
      const res = await api.patch(`/appointments/${id}`, data);
      return res.data;
    },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.appointmentDetail(id),
      });
    },
  });
}

/**
 * Hook to update appointment status.
 */
export function useUpdateAppointmentStatus() {
  const queryClient = useQueryClient();

  return useMutation<unknown, Error, { id: number | string; status: string; cancellation_reason?: string; version?: number }>({
    mutationFn: async ({ id, status, cancellation_reason, version }) => {
      const res = await api.patch(`/appointments/${id}/status`, {
        status,
        cancellation_reason,
        version,
      });
      return res.data;
    },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.appointmentDetail(id),
      });
    },
  });
}

/**
 * Hook to assign a barber to an appointment.
 */
export function useAssignBarber() {
  const queryClient = useQueryClient();

  return useMutation<unknown, Error, { appointmentId: number | string; employeeId: number | string; version?: number }>({
    mutationFn: async ({ appointmentId, employeeId, version }) => {
      const res = await api.patch(
        `/appointments/${appointmentId}/assign-barber`,
        {
          employee_id: employeeId,
          version,
        },
      );
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
    },
  });
}

/**
 * Hook to execute bulk actions on multiple appointments.
 */
export function useBulkAction() {
  const queryClient = useQueryClient();

  return useMutation<unknown, Error, Record<string, unknown>>({
    mutationFn: async (payload) => {
      const res = await api.post("/appointments/bulk-action", payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
    },
  });
}

// ═══════════════════════════════════════════════════════════════
// REFERENCE DATA HOOKS
// ═══════════════════════════════════════════════════════════════

/**
 * Hook to fetch customers list.
 */
export function useCustomers() {
  return useQuery({
    queryKey: QUERY_KEYS.customers,
    queryFn: async () => {
      const res = await api.get("/customers", { params: { limit: 1000 } });
      return adaptList(res);
    },
    staleTime: 5 * 60_000, // 5 minutes
  });
}

/**
 * Hook to fetch paginated customers with search.
 */
export function useCustomersPaginated({
  page = 1,
  pageSize = 10,
  q = "",
} = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.customersPaginated({ page, pageSize, q }),
    queryFn: async () => {
      const skip = (page - 1) * pageSize;
      const res = await api.get("/customers", {
        params: { skip, limit: pageSize, q: q || undefined },
      });
      const data = res.data;
      return {
        items: data.items || data.data || data || [],
        total: data.total ?? (Array.isArray(data) ? data.length : 0),
      };
    },
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
}

/**
 * Hook to fetch customer stats.
 */
export function useCustomerStats() {
  return useQuery({
    queryKey: QUERY_KEYS.customerStats,
    queryFn: async () => {
      const res = await api.get("/customers/stats");
      return res.data;
    },
    staleTime: 60_000,
  });
}

/**
 * Hook to fetch activity logs for a specific customer.
 */
export function useCustomerActivityLogs(customerId, enabled = false) {
  return useQuery({
    queryKey: QUERY_KEYS.customerActivityLogs(customerId),
    queryFn: async () => {
      const res = await api.get("/activity-logs", {
        params: { entity_type: "customer", entity_id: customerId, limit: 30 },
      });
      return res.data?.items || [];
    },
    enabled: !!customerId && enabled,
    staleTime: 30_000,
  });
}

/**
 * Hook to create a new customer.
 */
export function useCreateCustomerMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const res = await api.post("/customers", payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.customers });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.customerStats });
    },
  });
}

/**
 * Hook to update a customer.
 */
export function useUpdateCustomerMutation() {
  const queryClient = useQueryClient();
  return useMutation<unknown, Error, { id: number | string; data: Record<string, unknown> }>({
    mutationFn: async ({ id, data }) => {
      const res = await api.put(`/customers/${id}`, data);
      return res.data;
    },
    onSuccess: (data) => {
      const updated = data as { customer_id?: string | number; id?: string | number } | null;
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.customers });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.customerDetail(updated?.customer_id || updated?.id),
      });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.customerStats });
    },
  });
}

/**
 * Hook to delete a customer (soft delete).
 */
export function useDeleteCustomerMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (customerId) => {
      await api.delete(`/customers/${customerId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.customers });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.customerStats });
    },
  });
}

/**
 * Hook to fetch employees list.
 *
 * Only service providers are useful to appointment surfaces: the server now
 * refuses to assign a booking to a cashier/accountant/admin, so offering
 * them in a barber picker could only end in a 400 (REC-10). Rows without a
 * job title are kept so an older payload never empties the list.
 */
export function useEmployees() {
  return useQuery({
    queryKey: QUERY_KEYS.employees,
    queryFn: async () => {
      // /employees/active (not /employees): the payroll-bearing roster is
      // manage-employees-only, so cashiers got 403 here. The board needs
      // every assignable staff member, without POS-visibility filtering.
      const res = await api.get("/employees/active", {
        params: { limit: 1000 },
      });
      const list = adaptList(res) as Array<Record<string, unknown>>;
      return list.filter((employee) => {
        const title = employee.job_title ?? employee.jobTitle;
        return !title || isServiceProviderJobTitle(title);
      });
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Hook to fetch services list.
 */
export function useServices() {
  return useQuery({
    queryKey: QUERY_KEYS.services,
    queryFn: async () => {
      const res = await api.get("/services", { params: { limit: 1000 } });
      return adaptList(res);
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Hook to fetch service categories.
 */
export function useServiceCategories() {
  return useQuery({
    queryKey: QUERY_KEYS.serviceCategories,
    queryFn: async () => {
      const res = await api.get("/service-categories");
      return adaptList(res);
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Hook to fetch waitlist entries.
 */
export function useWaitlist(targetDate?: string, statusFilter?: string) {
  return useQuery({
    queryKey: [...QUERY_KEYS.waitlist, { targetDate, statusFilter }],
    queryFn: async () => {
      const params: WaitlistParams = {};
      if (targetDate) params.target_date = targetDate;
      if (statusFilter) params.status_filter = statusFilter;
      const res = await api.get("/waitlist", { params });
      return res.data;
    },
    staleTime: 30_000,
  });
}

/**
 * Convert one waitlist entry into a real appointment.
 *
 * The backend creates the appointment and its service rows from the entry's
 * snapshot, so the caller only supplies the slot it was promised.
 */
export function useConvertWaitlistEntry() {
  const queryClient = useQueryClient();
  return useMutation<
    unknown,
    Error,
    {
      id: number | string;
      payload: {
        barber_id: number;
        appointment_date: string;
        appointment_time: string;
      };
    }
  >({
    mutationFn: async ({ id, payload }) => {
      const res = await api.post(`/waitlist/${id}/convert`, payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.waitlist });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
    },
  });
}

export function useDeleteWaitlistEntry() {
  const queryClient = useQueryClient();
  return useMutation<unknown, Error, number | string>({
    mutationFn: async (id) => {
      await api.delete(`/waitlist/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.waitlist });
    },
  });
}

export interface AppointmentTemplate {
  id: string;
  name: string;
  service_ids: number[];
  notes?: string | null;
}

export interface AppointmentTemplateList {
  items: AppointmentTemplate[];
  /** Content hash returned by the server; sent back on save to detect a
   *  concurrent edit (409 TEMPLATE_VERSION_CONFLICT) instead of silently
   *  dropping someone else's bundle. */
  version?: string;
}

/** Saved service bundles, shared by every staff member. */
export function useAppointmentTemplates() {
  return useQuery({
    queryKey: QUERY_KEYS.appointmentTemplates,
    queryFn: async () => {
      const res = await api.get("/appointments/templates");
      const payload = res.data as Partial<AppointmentTemplateList> | null;
      return {
        items: payload?.items ?? [],
        version: payload?.version,
      } satisfies AppointmentTemplateList;
    },
    staleTime: 60_000,
  });
}

export function useReplaceAppointmentTemplates() {
  const queryClient = useQueryClient();
  return useMutation<
    unknown,
    Error,
    { items: AppointmentTemplate[]; version?: string | null }
  >({
    mutationFn: async ({ items, version }) => {
      const res = await api.put("/appointments/templates", {
        items,
        ...(version ? { version } : {}),
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.appointmentTemplates,
      });
    },
    // A version conflict leaves this tab stale: refetch so the next save
    // carries the current hash.
    onError: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.appointmentTemplates,
      });
    },
  });
}

// ═══════════════════════════════════════════════════════════════
// CUSTOM HOOK: useBookingData
// ═══════════════════════════════════════════════════════════════
/**
 * Combined hook that fetches all data needed for booking pages.
 * Replaces the old BookingContext pattern.
 */
export function useBookingData({
  dateFilter = "today",
  startDate,
  endDate,
}: AppointmentParams = {}) {
  const appointments = useAppointments({ dateFilter, startDate, endDate });
  const customers = useCustomers();
  const employees = useEmployees();
  const services = useServices();
  const categories = useServiceCategories();

  return {
    // Data
    bookings: appointments.data || [],
    customers: customers.data || [],
    employees: employees.data || [],
    services: services.data || [],
    categories: categories.data || [],

    // Loading states
    loading:
      appointments.isLoading ||
      customers.isLoading ||
      employees.isLoading ||
      services.isLoading ||
      categories.isLoading,

    // Refetch functions
    refetchBookings: appointments.refetch,
    refetchAll: () => {
      appointments.refetch();
      customers.refetch();
      employees.refetch();
      services.refetch();
      categories.refetch();
    },
  };
}
