import api from "@/services/api";
import { todayKey } from "@/features/financial-rules/utils/format";
import type {
  FinancialRuleVersionRow,
  FinancialRulesPreviewRequest,
  FinancialRulesPreviewResult,
  FinancialRulesResponse,
} from "@/features/financial-rules/types";

/**
 * HTTP boundary for the financial-rules feature. The draft/saved state
 * machine stays in useFinancialRules; everything that crosses the wire
 * for rules, history, preview and export goes through here so panels
 * never import the raw axios instance for this feature.
 */

export async function getFinancialRules(): Promise<FinancialRulesResponse> {
  const response = await api.get("/financial-rules");
  return response.data as FinancialRulesResponse;
}

export async function saveFinancialRules(
  payload: Record<string, unknown>,
): Promise<FinancialRulesResponse> {
  const response = await api.put("/financial-rules", payload);
  return response.data as FinancialRulesResponse;
}

export async function getFinancialRulesHistory(
  limit = 30,
  q?: string,
  filters?: { actor?: string; fromDate?: string; toDate?: string },
): Promise<FinancialRuleVersionRow[]> {
  const response = await api.get("/financial-rules/history", {
    params: {
      limit,
      ...(q && q.trim() ? { q: q.trim() } : {}),
      ...(filters?.actor?.trim() ? { actor: filters.actor.trim() } : {}),
      ...(filters?.fromDate ? { from_date: filters.fromDate } : {}),
      ...(filters?.toDate ? { to_date: filters.toDate } : {}),
    },
  });
  const data = response.data;
  if (Array.isArray(data)) return data as FinancialRuleVersionRow[];
  if (Array.isArray(data?.items)) return data.items as FinancialRuleVersionRow[];
  return [];
}

export interface RestoreFinancialRulesRequest {
  expectedVersion: number;
  reason?: string;
  approvalToken?: string;
}

/** Re-apply a recorded version through the same commit path as a save. */
export async function restoreFinancialRules(
  versionId: number,
  request: RestoreFinancialRulesRequest,
): Promise<FinancialRulesResponse> {
  const response = await api.post(
    `/financial-rules/history/${versionId}/restore`,
    request,
  );
  return response.data as FinancialRulesResponse;
}

export async function previewFinancialRules(
  request: FinancialRulesPreviewRequest,
): Promise<FinancialRulesPreviewResult> {
  const response = await api.post("/financial-rules/preview", request);
  return response.data as FinancialRulesPreviewResult;
}

/** Download the owner-facing XLSX dump of the current rules. */
export async function downloadFinancialRulesExport(): Promise<void> {
  const response = await api.get("/exports/financial-rules", {
    responseType: "blob",
  });
  const file = new globalThis.Blob([response.data], {
    type:
      (response.headers?.["content-type"] as string | undefined) ||
      "application/octet-stream",
  });
  const url = globalThis.URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `financial_rules_${todayKey()}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  globalThis.URL.revokeObjectURL(url);
}
