import api from "@/services/api";

/**
 * Saved financial-report views (`/saved-views`, kind `financial_report`).
 * Per-user server rows (same generic store as HR roster views): opens of
 * the financial page on any device can restore the same tab + period.
 */
export const FINANCIAL_SAVED_VIEW_KIND = "financial_report";

export interface FinancialSavedView {
  id: string;
  name: string;
  tab: string;
  from: string;
  to: string;
  preset: string;
  compare: string;
}

export interface FinancialViewSnapshot {
  tab: string;
  from: string;
  to: string;
  preset: string;
  compare: string;
}

type SavedViewRow = {
  id: number | string;
  name?: string;
  payload?: Record<string, unknown>;
};

function mapRow(row: SavedViewRow): FinancialSavedView {
  const p = (row.payload ?? {}) as Record<string, unknown>;
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    tab: typeof p.tab === "string" ? p.tab : "overview",
    from: typeof p.from === "string" ? p.from : "",
    to: typeof p.to === "string" ? p.to : "",
    preset: typeof p.preset === "string" ? p.preset : "month",
    compare: typeof p.compare === "string" ? p.compare : "prev",
  };
}

export async function listFinancialSavedViews(): Promise<FinancialSavedView[]> {
  const response = await api.get("/saved-views", {
    params: { kind: FINANCIAL_SAVED_VIEW_KIND },
  });
  const rows = Array.isArray(response.data) ? response.data : [];
  return rows.map((row) => mapRow(row as SavedViewRow));
}

export async function createFinancialSavedView(
  name: string,
  snapshot: FinancialViewSnapshot,
): Promise<FinancialSavedView> {
  const response = await api.post("/saved-views", {
    kind: FINANCIAL_SAVED_VIEW_KIND,
    name,
    payload: snapshot,
  });
  return mapRow(response.data as SavedViewRow);
}

export async function updateFinancialSavedView(
  id: string | number,
  snapshot: FinancialViewSnapshot,
): Promise<FinancialSavedView> {
  const response = await api.put(`/saved-views/${id}`, { payload: snapshot });
  return mapRow(response.data as SavedViewRow);
}

export async function deleteFinancialSavedView(id: string | number): Promise<void> {
  await api.delete(`/saved-views/${id}`);
}
