import { api } from "@/services/api";
import { fetchAllAppointments } from "@/hooks/useAppointments";

export const scheduleService = {
  // Page-by-page fetch of the whole range (X-Total-Count driven): the old
  // single limit:1000 silently truncated a busy week at the cap.
  listAppointments: async (params?: {
    startDate?: string;
    endDate?: string;
  }) => {
    return fetchAllAppointments(
      params
        ? { dateFilter: "custom", startDate: params.startDate, endDate: params.endDate }
        : {},
    );
  },

  listBarbers: async () => {
    const response = await api.get("/barbers");
    return Array.isArray(response.data) ? response.data : [];
  },

  // يحتاج endpoint backend يدعم تعديل barber_id / appointment_date / appointment_time
  moveAppointment: async (appointmentId, payload) => {
    const response = await api.patch(`/appointments/${appointmentId}`, payload);
    return response.data;
  },
};
