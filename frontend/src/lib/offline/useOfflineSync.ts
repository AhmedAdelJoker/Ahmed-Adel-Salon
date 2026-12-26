/**
 * POS offline-sync state machine.
 *
 * Replays queued invoices when the connection returns (browser `online`
 * event) and once on mount, and exposes the small banner state the POS UI
 * needs: connection state + number of locally-pending invoices.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "react-hot-toast";

import { useAuth } from "@/context/AuthContext";
import {
  OfflineReplayResult,
  pendingOfflineInvoiceCount,
  replayOfflineQueue,
  subscribeOfflineQueue,
} from "./invoiceQueue";

export function useOfflineSync() {
  const { user } = useAuth();
  // The queue is shared by every user of this browser profile; replay is
  // scoped to the signed-in owner so a second cashier can never re-submit the
  // first cashier's sale under their own idempotency scope.
  const userId = user?.id ?? user?.user_id ?? null;
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== "undefined" && navigator.onLine === false,
  );
  const [pendingCount, setPendingCount] = useState(() =>
    pendingOfflineInvoiceCount(userId),
  );
  const [replaying, setReplaying] = useState(false);

  const replay = useCallback(async (): Promise<OfflineReplayResult> => {
    if (!userId) {
      return { sent: 0, failed: 0, stillPending: 0, wentOffline: false };
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return {
        sent: 0,
        failed: 0,
        stillPending: pendingOfflineInvoiceCount(userId),
        wentOffline: true,
      };
    }
    setReplaying(true);
    try {
      const result = await replayOfflineQueue(userId);
      if (result.sent > 0) {
        toast.success(
          result.sent === 1
            ? "نزّلت الفاتورة المؤجلة إلى الخادم بنجاح"
            : `نزّلت ${result.sent} فواتير مؤجلة إلى الخادم بنجاح`,
        );
      }
      if (result.failed > 0) {
        toast.error(
          `${result.failed} فاتورة مؤجلة رفضها الخادم — راجع تفاصيلها قبل تكرار البيع`,
          { duration: 8000 },
        );
      }
      return result;
    } finally {
      setReplaying(false);
    }
  }, [userId]);

  useEffect(() => {
    setPendingCount(pendingOfflineInvoiceCount(userId));
    const handleOnline = () => {
      setIsOffline(false);
      // Give the OS network stack a beat so the first request doesn't race it.
      window.setTimeout(() => {
        void replay();
      }, 400);
    };
    const handleOffline = () => setIsOffline(true);
    const unsubscribe = subscribeOfflineQueue(() => {
      setPendingCount(pendingOfflineInvoiceCount(userId));
    });

    void replay();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      unsubscribe();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [replay, userId]);

  return { isOffline, pendingCount, replaying, replay };
}
