import api from "@/services/api";
import type {
  CashboxListParams,
  CreateCashTransactionPayload,
  CashboxStats,
  CashboxBalanceResponse,
  CashboxMonthReport,
  CashboxMonthsResponse,
} from "@/types/cashbox";

export const cashboxService = {
  async getBalance(paymentMethod?: string): Promise<CashboxBalanceResponse> {
    const params = paymentMethod && paymentMethod !== "all" ? { payment_method: paymentMethod } : {};
    const res = await api.get("/cashbox/balance", { params });
    return res.data as CashboxBalanceResponse;
  },

  async getSummary(params: { period?: string; from_date?: string; to_date?: string } = {}) {
    const clean: Record<string, string> = {};
    if (params.period && params.period !== "all") clean.period = params.period;
    if (params.from_date) clean.from_date = params.from_date;
    if (params.to_date) clean.to_date = params.to_date;
    try {
      const res = await api.get("/cashbox/summary", { params: clean });
      return res.data;
    } catch {
      const res = await api.get("/dashboard-core/summary");
      return res.data;
    }
  },

  /** Phase 1: summary + stats + insights in ONE call (see /cashbox/overview). */
  async getOverview(
    params: { period?: string; from_date?: string; to_date?: string; insights_days?: number } = {},
  ) {
    const clean: Record<string, string | number> = {};
    if (params.period && params.period !== "all") clean.period = params.period;
    if (params.from_date) clean.from_date = params.from_date;
    if (params.to_date) clean.to_date = params.to_date;
    clean.insights_days = params.insights_days ?? 30;
    const res = await api.get("/cashbox/overview", { params: clean });
    return res.data as CashboxStats & { insights?: unknown };
  },

  async getStats(params: { period?: string; from_date?: string; to_date?: string } = {}): Promise<CashboxStats> {
    const clean: Record<string, string> = {};
    if (params.period && params.period !== "all") clean.period = params.period;
    if (params.from_date) clean.from_date = params.from_date;
    if (params.to_date) clean.to_date = params.to_date;
    try {
      const res = await api.get("/cashbox/stats", { params: clean });
      return res.data as CashboxStats;
    } catch {
      const summary = await cashboxService.getSummary(params);
      return { summary, trend: [], breakdown: [] };
    }
  },

  async listTransactions(params: CashboxListParams = {}) {
    const res = await api.get("/cashbox/transactions", { params });
    // The list endpoint exposes X-Total-Count / X-Page / X-Page-Size so the
    // screen renders real pagination instead of guessing from the page size.
    const raw = res.data;
    const items = Array.isArray(raw) ? raw : Array.isArray((raw as { items?: unknown[] })?.items) ? (raw as { items: unknown[] }).items : [];
    const headerTotal = Number(res.headers?.["x-total-count"]);
    const total = Number.isFinite(headerTotal) ? headerTotal : items.length;
    const headerPage = Number(res.headers?.["x-page"]);
    const page = Number.isFinite(headerPage) ? headerPage : 1;
    return { items, total, page };
  },

  async getLatestTransaction() {
    const res = await api.get("/cashbox/transactions", { params: { limit: 1 } });
    return res.data;
  },

  async createTransaction(payload: CreateCashTransactionPayload) {
    const res = await api.post("/cashbox/transactions", payload);
    return res.data;
  },

  /** Phase 0: void a hand-written movement with a mandatory reason. */
  async voidTransaction(transactionId: number | string, reason: string) {
    const res = await api.post(`/cashbox/transactions/${transactionId}/void`, { reason });
    return res.data;
  },

  /** Month ledger from the first live movement, with current-year metadata. */
  async getMonths(months?: number): Promise<CashboxMonthsResponse> {
    const res = await api.get("/cashbox/months", { params: months == null ? undefined : { months } });
    return res.data as CashboxMonthsResponse;
  },

  /** One month's live statement plus its approved snapshot, when it exists. */
  async getMonthReport(year: number, month: number): Promise<CashboxMonthReport> {
    const res = await api.get(`/cashbox/months/${year}/${month}`);
    return res.data as CashboxMonthReport;
  },

  /** Freeze a finished month's statement (owner/manager only). */
  async approveMonth(year: number, month: number, notes?: string): Promise<CashboxMonthReport> {
    const res = await api.post(`/cashbox/months/${year}/${month}/approve`, { notes: notes ?? null });
    return res.data as CashboxMonthReport;
  },

  async downloadReceiptPdf(transactionId: number | string): Promise<Blob> {
    const res = await api.get(`/cashbox/transactions/${transactionId}/pdf`, {
      responseType: "blob",
    });
    return res.data as Blob;
  },
};

export default cashboxService;
