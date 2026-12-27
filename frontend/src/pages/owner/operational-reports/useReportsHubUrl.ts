import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

import { readOperationalUrl, writeOperationalUrl } from "@/features/operational-reports";
import type { OperationalUrlState } from "@/features/operational-reports";

/** The three report surfaces unified under /owner/reports. */
export type ReportsView = "overview" | "employees" | "daily";

/**
 * URL plumbing of the reports hub.
 *
 * The hub view (?view=) and the operational report state (range/preset/tab)
 * both live in the URL, so a refresh, a Back press or a pasted link reopens
 * exactly what was on screen. The reports hook stays router-free: it reports
 * changes and this hook writes them (defaults omitted, canonical URL short).
 */
export function useReportsHubUrl() {
  const [searchParams, setSearchParams] = useSearchParams();

  const viewParam = searchParams.get("view");
  const view: ReportsView =
    viewParam === "employees" || viewParam === "daily" ? viewParam : "overview";
  const setView = useCallback(
    (next: ReportsView) => {
      const params = new URLSearchParams(searchParams);
      if (next === "overview") params.delete("view");
      else params.set("view", next);
      setSearchParams(params, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const urlState = useMemo(() => readOperationalUrl(searchParams), [searchParams]);
  const syncUrl = useCallback(
    (state: OperationalUrlState) => {
      const next = writeOperationalUrl(searchParams, state);
      if (next.toString() !== searchParams.toString()) {
        setSearchParams(next, { replace: true });
      }
    },
    [searchParams, setSearchParams],
  );

  return { view, setView, urlState, syncUrl };
}
