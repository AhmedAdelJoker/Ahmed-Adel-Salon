import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { QUERY_KEYS, useAppointments } from "@/hooks/useAppointments";

/**
 * The one appointments data core behind both front-desk views.
 *
 * Bookings and Schedule are two perspectives on the same appointments, so
 * they read the same React Query cache (keyed by date range via
 * `useAppointments`) and invalidate through the same prefix. Each view
 * hook keeps only its own presentation state (filters, dialogs, drag)
 * on top of this; fetching/caching policy lives here alone.
 */
export function useAppointmentsBoardData(
  params?: Parameters<typeof useAppointments>[0],
) {
  const query = useAppointments(params ?? {});
  const queryClient = useQueryClient();

  const invalidateAppointments = useCallback(
    () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments }),
    [queryClient],
  );

  return {
    query,
    appointments: query.data ?? [],
    invalidateAppointments,
  };
}
