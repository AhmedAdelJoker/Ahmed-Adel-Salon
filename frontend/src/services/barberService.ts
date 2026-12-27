import { api } from "@/services/api";
import { normalizeListResponse, normalizeItemResponse } from "@/services/apiAdapter";

/**
 * Barber Operational Service: Real-time queue and productivity management.
 */
export const barberService = {
  getStats: async (period = "today") => {
    const response = await api.get("/barber/stats", {
      params: { period },
    });
    return normalizeItemResponse(response);
  },

  getQueue: async () => {
    const response = await api.get("/barber/queue");
    return normalizeListResponse(response);
  },

  /**
   * Today / week / month commission plus the real payment breakdown.
   *
   * The dashboard calls this because `/barber/stats` is scoped to today and
   * carries no weekly figure — without it the "this week" card could only ever
   * repeat today's commission.
   */
  getEarningsSummary: async () => {
    const response = await api.get("/barber/earnings-summary");
    return normalizeItemResponse(response);
  },

  updateStatus: async (appointmentId, status) => {
    const response = await api.post(
      `/barber/update-status/${appointmentId}`,
      null,
      {
        params: { status },
      },
    );
    return normalizeItemResponse(response);
  },

  list: async (params?: { limit?: number; offset?: number; search?: string }) => {
    const response = await api.get("/barbers", { params });
    return normalizeListResponse(response);
  },

  getById: async (barberId) => {
    const response = await api.get(`/barbers/${barberId}`);
    return normalizeItemResponse(response);
  },

  create: async (payload) => {
    const response = await api.post("/barbers", payload);
    return normalizeItemResponse(response);
  },

  update: async (barberId, payload) => {
    const response = await api.put(`/barbers/${barberId}`, payload);
    return normalizeItemResponse(response);
  },

  remove: async (barberId) => {
    const response = await api.delete(`/barbers/${barberId}`);
    return normalizeItemResponse(response);
  },

  // Calendar view
  getCalendar: async (month = null) => {
    const params = month ? { month } : {};
    const response = await api.get("/barber/calendar", { params });
    return normalizeItemResponse(response);
  },

  // Performance data for charts
  getPerformance: async (days = 7) => {
    const response = await api.get("/barber/performance", { params: { days } });
    return normalizeItemResponse(response);
  },

  // Schedule for a specific date
  getSchedule: async (date = null) => {
    const params = date ? { date } : {};
    const response = await api.get("/barber/schedule", { params });
    return normalizeItemResponse(response);
  },

  getAppointmentById: async (id) => {
    const response = await api.get(`/barber/appointments/${id}`);
    return normalizeItemResponse(response);
  },

  /** The tip already recorded for an appointment (0 when none). */
  getTip: async (appointmentId) => {
    const response = await api.get(`/barber/appointments/${appointmentId}/tip`);
    return normalizeItemResponse(response);
  },

  /** Record or correct the tip: one row per appointment, never appended. */
  saveTip: async (appointmentId, amount) => {
    const response = await api.post(
      `/barber/appointments/${appointmentId}/tip`,
      { amount },
    );
    return normalizeItemResponse(response);
  },

  /**
   * Freeze the service timer server-side. A pause used to live only in the
   * browser, so a reload mid-cut restarted the clock from `started_at` and
   * the pause was forgotten.
   */
  pauseTimer: async (appointmentId) => {
    const response = await api.post(
      `/barber/appointments/${appointmentId}/timer/pause`,
    );
    return normalizeItemResponse(response);
  },

  /** Resume a paused timer; the pause duration is banked server-side. */
  resumeTimer: async (appointmentId) => {
    const response = await api.post(
      `/barber/appointments/${appointmentId}/timer/resume`,
    );
    return normalizeItemResponse(response);
  },
};

export const barbersService = barberService;
