import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";

import { useAuth } from "@/context/AuthContext";
import {
  pendingOfflineAppointmentCount,
  replayOfflineAppointments,
  subscribeOfflineAppointmentQueue,
} from "@/lib/offline/appointmentQueue";

/**
 * Appointments offline-sync state machine (mirrors the POS `useOfflineSync`):
 * replays the signed-in user's queued booking changes on mount and on the
 * browser `online` event, and exposes the pending count for the toolbar
 * badge/dialog. `onSynced` fires after a successful replay so the caller
 * can invalidate the board cache and show the server's truth.
 */
export function useAppointmentOfflineSync(onSynced: () => void) {
  const { user } = useAuth();
  const { t } = useTranslation("bookings");
  const userId = user?.id ?? user?.user_id ?? null;

  const [pendingCount, setPendingCount] = useState(() =>
    pendingOfflineAppointmentCount(userId),
  );
  const [replaying, setReplaying] = useState(false);

  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;

  const replay = useCallback(async () => {
    if (!userId) return { sent: 0, failed: 0, stillPending: 0, wentOffline: false };
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return {
        sent: 0,
        failed: 0,
        stillPending: pendingOfflineAppointmentCount(userId),
        wentOffline: true,
      };
    }
    setReplaying(true);
    try {
      const result = await replayOfflineAppointments(userId);
      if (result.sent > 0) {
        toast.success(t("toasts.offlineReplayed", { count: result.sent }));
        onSyncedRef.current();
      }
      if (result.failed > 0) {
        toast.error(t("toasts.offlineReplayFailed", { count: result.failed }), {
          duration: 8000,
        });
      }
      return result;
    } finally {
      setReplaying(false);
    }
  }, [userId, t]);

  useEffect(() => {
    setPendingCount(pendingOfflineAppointmentCount(userId));
    const handleOnline = () => {
      window.setTimeout(() => {
        void replay();
      }, 400);
    };
    const unsubscribe = subscribeOfflineAppointmentQueue(() => {
      setPendingCount(pendingOfflineAppointmentCount(userId));
    });

    void replay();
    window.addEventListener("online", handleOnline);
    return () => {
      unsubscribe();
      window.removeEventListener("online", handleOnline);
    };
  }, [replay, userId]);

  return { pendingCount, replaying, replay, userId };
}
