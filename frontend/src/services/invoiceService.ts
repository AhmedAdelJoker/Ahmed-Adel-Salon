import { api } from "@/services/api";
import { normalizeListResponse, normalizeItemResponse } from "@/services/apiAdapter";

export const invoiceService = {
  list: async (params = { page: 1, page_size: 20 }) => {
    const response = await api.get("/invoices", { params });
    return normalizeListResponse(response);
  },

  createManual: async (payload) => {
    // Idempotency-Key is required by the endpoint: one key per submit so a
    // retry after a network drop replays instead of double-charging.
    const response = await api.post("/invoices/manual", payload, {
      headers: { "Idempotency-Key": crypto.randomUUID() },
    });
    return normalizeItemResponse(response);
  },

  getById: async (invoiceId) => {
    const response = await api.get(`/invoices/${invoiceId}`);
    return normalizeItemResponse(response);
  },

  update: async (invoiceId, payload) => {
    const response = await api.patch(`/invoices/${invoiceId}`, payload);
    return normalizeItemResponse(response);
  },

  getPdfUrl: (invoiceId, inline = false) => {
    return `/api/v1/invoices/${invoiceId}/pdf${inline ? "?inline=true" : ""}`;
  },

  downloadPdf: async (invoiceId) => {
    const response = await api.get(`/invoices/${invoiceId}/pdf`, {
      responseType: "blob",
    });
    return response.data; // Blob should not be normalized
  },

  sendWhatsappPdf: async (invoiceId) => {
    const response = await api.post(`/invoices/${invoiceId}/send-whatsapp-pdf`);
    return normalizeItemResponse(response);
  },

  issueFromAppointment: async (
    appointmentId,
    paymentMethod = "cash",
    payload = null,
  ) => {
    const response = await api.post(
      `/appointments/${appointmentId}/issue-invoice`,
      payload,
      {
        params: { payment_method: paymentMethod },
      },
    );
    return normalizeItemResponse(response);
  },
};
