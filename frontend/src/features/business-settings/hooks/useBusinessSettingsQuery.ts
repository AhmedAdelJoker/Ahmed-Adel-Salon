import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { businessSettingsService } from "@/services/businessSettingsService";

/**
 * The single React Query entry for the salon settings row.
 *
 * The settings shell seeds this cache after its own direct GET/PUTs (it owns
 * the draft/conflict state machine), and every panel reads through here, so
 * tab-hopping never refetches and a save in one tab is visible to the next.
 * The underlying service also keeps a 60s module cache, which covers
 * non-React-Query callers (POS reads).
 */
export const BUSINESS_SETTINGS_QUERY_KEY = ["business-settings"] as const;

export function useBusinessSettingsQuery(enabled = true) {
  return useQuery({
    queryKey: BUSINESS_SETTINGS_QUERY_KEY,
    queryFn: () => businessSettingsService.get(),
    staleTime: 60_000,
    enabled,
  });
}

export function useInvalidateBusinessSettings() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: BUSINESS_SETTINGS_QUERY_KEY });
  }, [queryClient]);
}

export function useSeedBusinessSettingsCache() {
  const queryClient = useQueryClient();
  return useCallback(
    (data: unknown) => {
      if (data !== null && data !== undefined) {
        queryClient.setQueryData(BUSINESS_SETTINGS_QUERY_KEY, data);
      }
    },
    [queryClient],
  );
}
