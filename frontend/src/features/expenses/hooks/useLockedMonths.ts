import { useEffect, useState } from "react";
import api from "@/services/api";
import type { LockedExpenseMonth } from "@/types/expenses";

export type LockedMonthKey = LockedExpenseMonth & { key: string };

/**
 * The salon months whose expense ledger is closed (approved months are
 * immutable). Shared by the archive month grid — which marks locked month
 * cards — and the locked-months strip, which used to fetch the same list
 * twice on one page. `reloadKey` refetches when the caller retries.
 */
export function useLockedMonths(
  reloadKey: number = 0,
): Array<{ year: number; month: number; key: string }> {
  const [months, setMonths] = useState<
    Array<{ year: number; month: number; key: string }>
  >([]);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/expenses/months/locked")
      .then((response) => {
        if (!cancelled) {
          setMonths(Array.isArray(response.data) ? response.data : []);
        }
      })
      .catch(() => {
        if (!cancelled) setMonths([]);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return months;
}
