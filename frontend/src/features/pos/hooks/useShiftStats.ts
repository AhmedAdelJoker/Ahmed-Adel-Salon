import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";

import { posShiftService } from "@/services/posShiftService";
import { isOpenShiftStatus } from "@/features/pos/utils";
import type { POSRecord } from "@/features/pos/types";

export type ShiftLiveStats = Record<string, number>;

/**
 * Live money figures for the open shift, plus the two toasts that belong to
 * the shift lifecycle (auto-closed behind the cashier's back, and the
 * closing-time warning). Extracted from ShiftSidebar, which also owned
 * open/close/history/print — one hook per concern now.
 *
 * `manualCloseRef` is owned by the sidebar (it flips it around a manual
 * close) and passed in so the auto-close announcement can tell a manual
 * close from the scheduler sealing the shift.
 */
export function useShiftStats({
  currentShift,
  fetchShift,
  manualCloseRef,
}: {
  currentShift: POSRecord | null;
  fetchShift: () => Promise<void>;
  manualCloseRef: MutableRefObject<boolean>;
}) {
  const { t } = useTranslation("pos");

  // `currentShift.total_sales` and `invoice_count` are only populated on
  // close, so the sidebar must use this endpoint to show anything useful
  // while the shift is still running.
  const [liveStats, setLiveStats] = useState<ShiftLiveStats | null>(null);

  const fetchStats = useCallback(async () => {
    if (!isOpenShiftStatus(currentShift)) {
      setLiveStats(null);
      return;
    }
    try {
      const stats = (await posShiftService.currentStats()) as ShiftLiveStats | null;
      setLiveStats(stats);
    } catch {
      // Never block the POS over a stats refresh — the tiles keep the last
      // known figures and the close dialog falls back to local arithmetic.
    }
  }, [currentShift]);

  // Auto-refresh shift status + live stats from server every 1 minute to
  // catch auto-closures and keep the money tiles current.
  useEffect(() => {
    const timer = setInterval(() => {
      void fetchShift();
      void fetchStats();
    }, 60_000);
    return () => clearInterval(timer);
  }, [fetchShift, fetchStats]);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  const hasOpenShift = isOpenShiftStatus(currentShift);

  // The scheduler closes forgotten shifts server-side; a manual close is
  // flagged so the transition open→closed only announces itself when it
  // happened behind the cashier's back.
  const wasOpenRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (wasOpenRef.current === true && !hasOpenShift && !manualCloseRef.current) {
      toast.success(t("shift_sidebar.toasts.auto_closed"));
    }
    wasOpenRef.current = hasOpenShift;
  }, [hasOpenShift, manualCloseRef, t]);

  // `financial_rules.shiftCloseWarningMinutes` arrives pre-computed from
  // /pos-shifts/current/stats as closing_in_minutes; the server is the
  // single source of truth since financial-rules is owner-only. Fires once
  // per shift so the 60s polling never spams.
  const warnedShiftRef = useRef<string | null>(null);
  useEffect(() => {
    const closingIn = liveStats?.closing_in_minutes;
    const warnBefore = liveStats?.warning_minutes;
    const shiftId =
      currentShift && (currentShift as Record<string, unknown>).id != null
        ? String((currentShift as Record<string, unknown>).id)
        : null;
    if (
      shiftId &&
      hasOpenShift &&
      closingIn != null &&
      warnBefore != null &&
      Number(warnBefore) > 0 &&
      Number(closingIn) <= Number(warnBefore)
    ) {
      if (warnedShiftRef.current !== shiftId) {
        warnedShiftRef.current = shiftId;
        const mins = Math.max(1, Math.round(Number(closingIn)));
        toast(t("shift_sidebar.toasts.auto_close_warning", { mins }), {
          icon: "⏰",
          duration: 8000,
        });
      }
    }
  }, [liveStats, hasOpenShift, currentShift, t]);

  return { liveStats, fetchStats };
}
