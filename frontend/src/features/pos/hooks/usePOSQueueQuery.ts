import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import api from "@/services/api";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { posQueryKeys } from "@/features/pos/api/posQueryKeys";
import type { ReadyAppointmentRecord } from "@/features/pos/types";
import type { TranslateFn } from "@/i18n";

/**
 * Reception sessions ready to pay.
 *
 * A failed fetch must not read as an empty queue: the previous hand-rolled
 * loader swallowed the error into console only, so the cashier could not
 * tell "nobody waiting" from "the request failed". The error is surfaced
 * in context state while any cached rows stay on screen.
 */
export function usePOSQueueQuery(
  t: TranslateFn,
) {
  const queryClient = useQueryClient();

  const queueQuery = useQuery({
    queryKey: posQueryKeys.readyAppointments(),
    queryFn: async (): Promise<ReadyAppointmentRecord[]> => {
      const response = await api.get("/appointments/ready-for-payment");
      return Array.isArray(response.data) ? response.data : [];
    },
    staleTime: 0,
    retry: false,
  });

  const fetchReadyAppointments = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: posQueryKeys.readyAppointments() });
  }, [queryClient]);

  return {
    readyAppointments: queueQuery.data ?? [],
    readyAppointmentsLoading: queueQuery.isFetching,
    readyAppointmentsError: queueQuery.error
      ? loadErrorMessage(queueQuery.error, t("logic.queue_error"))
      : null,
    fetchReadyAppointments,
  };
}
