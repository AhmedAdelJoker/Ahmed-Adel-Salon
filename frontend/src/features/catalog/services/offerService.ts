import api from "@/services/api";
import { normalizeListResponse, normalizeItemResponse } from "@/services/apiAdapter";

const offerService = {
  list: () => api.get("/offers").then(normalizeListResponse),
  active: () => api.get("/offers/active").then(normalizeListResponse),
  getById: (id) => api.get(`/offers/${id}`).then(normalizeItemResponse),
  create: (data) => api.post("/offers", data).then(normalizeItemResponse),
  update: (id, data) =>
    api.put(`/offers/${id}`, data).then(normalizeItemResponse),
  remove: (id, version?: number | null) =>
    api
      .delete(`/offers/${id}`, {
        params: { version: version ?? undefined },
      })
      .then(normalizeItemResponse),
  toggleActive: (id, version?: number | null) =>
    api
      .patch(`/offers/${id}/toggle-active`, null, {
        params: { version: version ?? undefined },
      })
      .then(normalizeItemResponse),
};

export default offerService;
