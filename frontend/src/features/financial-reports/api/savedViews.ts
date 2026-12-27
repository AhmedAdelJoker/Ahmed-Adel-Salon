import { createSavedViewsApi } from "@/services/savedViewsService";

/**
 * Saved financial-report views (`/saved-views`, kind `financial_report`).
 * Per-user server rows (same generic store as HR roster views): opens of
 * the financial page on any device can restore the same tab + period.
 *
 * The HTTP plumbing is the shared `savedViewsService`; this module keeps the
 * financial vocabulary, the payload normalisation and the public names.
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

export const financialViewsApi = createSavedViewsApi<FinancialViewSnapshot>({
  kind: FINANCIAL_SAVED_VIEW_KIND,
  // Stored rows can predate validation: defaults keep a bad payload harmless.
  parsePayload: (p) => ({
    tab: typeof p.tab === "string" ? p.tab : "overview",
    from: typeof p.from === "string" ? p.from : "",
    to: typeof p.to === "string" ? p.to : "",
    preset: typeof p.preset === "string" ? p.preset : "month",
    compare: typeof p.compare === "string" ? p.compare : "prev",
  }),
});

export async function listFinancialSavedViews(): Promise<FinancialSavedView[]> {
  const rows = await financialViewsApi.list();
  return rows.map((row) => ({ id: row.id, name: row.name, ...row.payload }));
}

export async function createFinancialSavedView(
  name: string,
  snapshot: FinancialViewSnapshot,
): Promise<FinancialSavedView> {
  const row = await financialViewsApi.create(name, snapshot);
  return { id: row.id, name: row.name, ...row.payload };
}

export async function updateFinancialSavedView(
  id: string | number,
  snapshot: FinancialViewSnapshot,
): Promise<FinancialSavedView> {
  const row = await financialViewsApi.update(id, snapshot);
  return { id: row.id, name: row.name, ...row.payload };
}

export async function deleteFinancialSavedView(id: string | number): Promise<void> {
  await financialViewsApi.remove(id);
}
