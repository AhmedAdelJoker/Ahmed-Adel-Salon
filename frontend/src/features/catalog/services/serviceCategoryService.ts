import api from "@/services/api";
import { normalizeListResponse, normalizeItemResponse } from "@/services/apiAdapter";

const serviceCategoryService = {
  list: () => api.get("/service-categories").then(normalizeListResponse),
  getById: (id) =>
    api.get(`/service-categories/${id}`).then(normalizeItemResponse),
  create: (data) =>
    api.post("/service-categories", data).then(normalizeItemResponse),
  update: (id, data) =>
    api.put(`/service-categories/${id}`, data).then(normalizeItemResponse),
  remove: (id, version?: number | null) =>
    api
      .delete(`/service-categories/${id}`, {
        params: { version: version ?? undefined },
      })
      .then(normalizeItemResponse),
  toggleActive: (id, version?: number | null) =>
    api
      .patch(`/service-categories/${id}/toggle-active`, null, {
        params: { version: version ?? undefined },
      })
      .then(normalizeItemResponse),
};

export default serviceCategoryService;
