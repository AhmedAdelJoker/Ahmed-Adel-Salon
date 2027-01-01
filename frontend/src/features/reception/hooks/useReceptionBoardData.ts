/**
 * Board data: the aggregate query, live socket invalidation, and a polling
 * safety net.
 *
 * Previously the page owned all of this inline and the query had neither
 * `refetchInterval` nor focus-refetch — so when the socket dropped (the
 * header showed "reconnecting…") the board silently went stale until
 * someone pressed refresh. Now: socket events invalidate instantly, and
 * polling backs it up (60s while live, 15s while disconnected, matching
 * the other dashboards' floor).
 */
import { useCallback, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSocket } from "@/context/SocketContext";
import { QUERY_KEYS } from "@/hooks/useAppointments";
import { fetchReceptionBoard } from "@/features/reception/api";
import type { ReceptionAppointment, WalkInQueueEntry } from "@/features/reception/types";

export function useReceptionBoardData(boardDate?: string) {
  const queryClient = useQueryClient();
  const socketCtx = useSocket();
  const socket = socketCtx?.socket ?? null;
  const connected = socketCtx?.connected ?? false;

  const query = useQuery({
    // Nested under QUERY_KEYS.appointments so every existing socket /
    // mutation invalidation (prefix matching) keeps the board live.
    queryKey: [...QUERY_KEYS.appointments, "reception-board", boardDate ?? "today"],
    queryFn: () => fetchReceptionBoard(boardDate),
    staleTime: 15_000,
    refetchInterval: connected ? 60_000 : 15_000,
  });

  useEffect(() => {
    if (!socket) return;
    const handleMessage = (event: MessageEvent) => {
      try {
        const msg = JSON.parse(event.data);
        // Walk-in tickets live in the same board payload (`queue`) but are
        // published under `walkin_updated`, which the appointment prefix
        // never matched -- the queue stayed stale until the poll. Both
        // families invalidate the same nested query.
        if (
          msg.event?.startsWith("appointment_") ||
          msg.event?.startsWith("walkin_")
        ) {
          queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
        }
      } catch {
        // ignore non-JSON socket messages
      }
    };
    socket.addEventListener("message", handleMessage);
    return () => {
      socket.removeEventListener("message", handleMessage);
    };
  }, [socket, queryClient]);

  const appointments = useMemo<ReceptionAppointment[]>(
    () =>
      query.data?.appointments ??
      (query.data?.columns
        ? [
            ...(query.data.columns.waiting ?? []),
            ...(query.data.columns.in_service ?? []),
            ...(query.data.columns.review ?? []),
            ...(query.data.columns.cashier ?? []),
            ...(query.data.columns.done ?? []),
          ]
        : []),
    [query.data],
  );

  const walkInQueue: WalkInQueueEntry[] = query.data?.queue ?? [];

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.appointments });
  }, [queryClient]);

  return {
    boardData: query.data,
    counts: query.data?.counts,
    appointments,
    walkInQueue,
    isFetching: query.isFetching,
    loading: query.isFetching && appointments.length === 0 && !query.error,
    errorMessage: query.error ? (query.error as Error).message : null,
    updatedAt: query.dataUpdatedAt || undefined,
    connected,
    refresh,
  };
}
