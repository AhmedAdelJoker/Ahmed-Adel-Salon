import { useCallback } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  getFinancialRulesHistory,
  previewFinancialRules,
} from "@/features/financial-rules/services/financialRulesService";
import type {
  FinancialRulesPreviewRequest,
  FinancialRulesPreviewResult,
} from "@/features/financial-rules/types";

/**
 * React Query entry points for the read-mostly financial-rules surfaces.
 * The editable draft keeps its own state machine in useFinancialRules
 * (unsaved-changes guard, maker–checker, offline fallback); these hooks
 * own the version history and the what-if preview, and a successful
 * rules save invalidates the history so the audit tab is never stale.
 */

export const FINANCIAL_RULES_HISTORY_QUERY_KEY = [
  "financial-rules-history",
] as const;

export interface FinancialRulesHistoryFilters {
  actor?: string;
  fromDate?: string;
  toDate?: string;
}

export function useFinancialRulesHistory(
  limit = 30,
  q = "",
  filters?: FinancialRulesHistoryFilters,
  enabled = true,
) {
  return useQuery({
    queryKey: [
      ...FINANCIAL_RULES_HISTORY_QUERY_KEY,
      limit,
      q.trim(),
      filters?.actor?.trim() || "",
      filters?.fromDate || "",
      filters?.toDate || "",
    ],
    queryFn: () => getFinancialRulesHistory(limit, q, filters),
    staleTime: 30_000,
    retry: 1,
    enabled,
    // Typing in the search box must not unmount the table (focus loss):
    // the previous page stays on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}

export function useFinancialRulesPreview() {
  return useMutation<
    FinancialRulesPreviewResult,
    unknown,
    FinancialRulesPreviewRequest
  >({
    mutationFn: (request) => previewFinancialRules(request),
  });
}

export function useInvalidateFinancialRulesHistory() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: FINANCIAL_RULES_HISTORY_QUERY_KEY,
    });
  }, [queryClient]);
}
