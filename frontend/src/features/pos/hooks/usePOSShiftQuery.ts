import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { posShiftService } from "@/services/posShiftService";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { posQueryKeys } from "@/features/pos/api/posQueryKeys";
import type { ShiftRecord } from "@/features/pos/types";
import type { TranslateFn } from "@/i18n";

/**
 * The operator's open shift.
 *
 * A failed check must not read as "no shift open" (that is what the old
 * loader did by nulling the shift in its catch): the error is surfaced
 * separately so the till can say "not confirmed" instead of silently
 * closing. `setCurrentShift` writes through to the query cache so legacy
 * callers (open/close flows) keep working during the migration.
 */
export function usePOSShiftQuery(
  t: TranslateFn,
) {
  const queryClient = useQueryClient();
  const queryKey = posQueryKeys.currentShift();

  const shiftQuery = useQuery({
    queryKey,
    queryFn: () => posShiftService.current(),
    staleTime: 0,
    retry: false,
  });

  const fetchShift = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: posQueryKeys.currentShift() });
  }, [queryClient]);

  const setCurrentShift = useCallback(
    (
      value:
        | ShiftRecord | null
        | ((previous: ShiftRecord | null) => ShiftRecord | null),
    ) => {
      queryClient.setQueryData<ShiftRecord | null>(posQueryKeys.currentShift(), (previous) => {
        const current = previous ?? null;
        return typeof value === "function"
          ? (value as (prev: ShiftRecord | null) => ShiftRecord | null)(current)
          : value;
      });
    },
    [queryClient],
  );

  return {
    currentShift: (shiftQuery.data ?? null) as ShiftRecord | null,
    setCurrentShift,
    shiftLoading: shiftQuery.isPending,
    shiftError: shiftQuery.error
      ? `${loadErrorMessage(shiftQuery.error, t("logic.shift_error"))} ${t("logic.shift_not_confirmed")}`
      : null,
    fetchShift,
  };
}
