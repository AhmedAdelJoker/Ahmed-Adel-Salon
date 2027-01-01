import api from "@/services/api";
import { normalizeListResponse, normalizeItemResponse } from "@/services/apiAdapter";

const expenseService = {
  list: (params) =>
    api.get("/expenses", { params }).then(normalizeListResponse),
  creators: () => api.get("/expenses/creators").then(normalizeListResponse),
  categories: () => api.get("/expenses/categories").then(normalizeListResponse),
  analytics: (params) =>
    api.get("/expenses/analytics", { params }).then(normalizeItemResponse),
  summary: () => api.get("/expenses/summary").then(normalizeItemResponse),
  archive: async (params) => {
    const response = await api.get("/expenses/archive", { params });
    return {
      ...normalizeListResponse(response),
      total_amount: Number(response.data?.total_amount ?? 0),
    };
  },
  create: (payload) =>
    api.post("/expenses", payload).then(normalizeItemResponse),
  update: (id, payload) =>
    api.put(`/expenses/${id}`, payload).then(normalizeItemResponse),
  remove: (id) => api.delete(`/expenses/${id}`).then(normalizeItemResponse),
};

export default expenseService;
