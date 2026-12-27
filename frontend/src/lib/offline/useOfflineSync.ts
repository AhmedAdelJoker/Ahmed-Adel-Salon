/**
 * POS offline-sync state machine.
 *
 * Replays queued invoices when the connection returns (browser `online`
 * event) and once on mount, and exposes the small banner state the POS UI
 * needs: connection state + number of locally-pending invoices.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";

import { useAuth } from "@/context/AuthContext";
import {
  hydrateOfflineQueue,
  OfflineReplayResult,
  pendingOfflineInvoiceCount,
  replayOfflineQueue,
  sealOfflineQueueOnLogout,
  subscribeOfflineQueue,
} from "./invoiceQueue";

export function useOfflineSync() {
  const { t } = useTranslation("pos");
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
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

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
            ? t("offline_queue.replay_success_one")
            : t("offline_queue.replay_success_many", { count: result.sent }),
        );
      }
      if (result.failed > 0) {
        toast.error(
          t("offline_queue.replay_rejected", { count: result.failed }),
          { duration: 8000 },
        );
      }
      return result;
    } finally {
      setReplaying(false);
    }
  }, [t, userId]);

  useEffect(() => {
    let cancelled = false;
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

    // After a logout the plaintext queue may have been sealed into the
    // encrypted vault; restore it before replaying so a restart never loses
    // an unsent sale.
    void (async () => {
      if (userId) await hydrateOfflineQueue(userId);
      if (!cancelled) await replay();
    })();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      cancelled = true;
      unsubscribe();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [replay, userId]);

  // Unmount only (logout or leaving the till): the plaintext queue is sealed
  // into the encrypted vault when the mirror is confirmed current. Running
  // this on every effect re-run would archive/re-hydrate on unrelated changes
  // (e.g. a language switch) and could resurrect an entry mid-replay.
  useEffect(
    () => () => {
      sealOfflineQueueOnLogout(userIdRef.current);
    },
    [],
  );

  return { isOffline, pendingCount, replaying, replay };
}
