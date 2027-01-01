import { api } from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";

export const serviceService = {
  list: async (params = { page: 1, page_size: 20 }) => {
    const response = await api.get("/services", { params });
    return normalizeListResponse(response);
  },
  getById: async (serviceId) => api.get(`/services/${serviceId}`),
  create: async (payload) => api.post("/services", payload),
  update: async (serviceId, payload, version?: number | null) =>
    api.put(`/services/${serviceId}`, {
      ...payload,
      version: version ?? payload?.version ?? undefined,
    }),
  remove: async (serviceId, version?: number | null) =>
    api.delete(`/services/${serviceId}`, {
      params: { version: version ?? undefined },
    }),
};
