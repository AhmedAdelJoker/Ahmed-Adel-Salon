import { api } from "@/services/api";

/**
 * The single contract between the invoices page and the invoices API.
 *
 * The page used to call `api` directly while this module kept its own, parallel
 * (and unused) set of methods, so the two contracts could drift. Every request
 * the page makes now goes through here; methods nothing calls were removed
 * instead of staying as dead surface.
 */
export const invoiceService = {
  /** Ledger page/export request. Returns the raw axios response because the
   * caller needs `total`/`summary` and pagination headers, not just rows. */
  list: async (params: Record<string, unknown>) => {
    return api.get("/invoices", { params });
  },

  /** Invoice PDF as a Blob, optionally for inline viewing. */
  downloadPdf: async (invoiceId: number | string, inline = true) => {
    return api.get(`/invoices/${invoiceId}/pdf`, {
      params: inline ? { inline: true } : undefined,
      responseType: "blob",
    });
  },

  sendWhatsappPdf: async (invoiceId: number | string) => {
    return api.post(`/invoices/${invoiceId}/send-whatsapp-pdf`);
  },

  listAdjustments: async (params: Record<string, unknown>) => {
    return api.get("/invoice-adjustment-requests", { params });
  },

  createAdjustmentRequest: async (
    invoiceId: number | string,
    payload: Record<string, unknown>,
  ) => {
    return api.post(`/invoices/${invoiceId}/adjustment-requests`, payload);
  },

  /** Remaining per-line quantities and refundable balance for the return dialog. */
  getReturnSummary: async (invoiceId: number | string) => {
    return api.get(`/invoices/${invoiceId}/return-summary`);
  },
};
