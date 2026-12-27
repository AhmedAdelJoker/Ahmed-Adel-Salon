import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { barberService } from "@/services/barberService";
import { adaptObject } from "@/services/apiAdapter";
import { formatCurrency, getApiErrorMessage } from "@/lib/core/utils";
import { toast } from "react-hot-toast";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { dashboardQueryKeys, LIVE_STALE_MS } from "@/lib/dashboardQueryKeys";

export const formatTime = (seconds: number) => {
  const h = Math.floor(seconds / 3600)
    .toString()
    .padStart(2, "0");
  const m = Math.floor((seconds % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${h}:${m}:${s}`;
};

/** Naive-UTC stamps the API sends must carry a zone before `Date.parse`. */
const toUtcMs = (value: unknown): number | null => {
  if (!value) return null;
  const raw = String(value);
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const parsed = Date.parse(hasZone ? raw : `${raw}Z`);
  return Number.isNaN(parsed) ? null : parsed;
};

export interface TimerSnapshot {
  /** ISO-ish stamp, or null when the service has not started. */
  started_at?: string | null;
  /** Set while the timer is frozen; null while running. */
  timer_paused_at?: string | null;
  /** Accumulated paused milliseconds. */
  timer_paused_ms?: number | string | null;
}

/**
 * Effective elapsed seconds from the three server fields.
 *
 * While running it is `now - started_at - paused_ms`; while paused "now" is
 * the freeze instant, so a reload mid-pause shows the frozen total instead of
 * marching on. Pure so the workstation and its tests share one formula.
 */
export function elapsedSecondsFrom(snapshot: TimerSnapshot, nowMs = Date.now()): number {
  const startMs = toUtcMs(snapshot.started_at);
  if (startMs == null) return 0;
  const pausedMs = Math.max(0, Number(snapshot.timer_paused_ms) || 0);
  const pausedAtMs = toUtcMs(snapshot.timer_paused_at);
  const effectiveNow = pausedAtMs ?? nowMs;
  return Math.max(0, Math.floor((effectiveNow - startMs - pausedMs) / 1000));
}

export const useBarberWorkStation = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const appointmentId = searchParams.get("appointmentId");

  const [appointment, setAppointment] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [showCompleteDialog, setShowCompleteDialog] = useState(false);
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [tipAmount, setTipAmount] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);

  // `serviceNotes`, `productsUsed` and `audioEnabled` lived here and were
  // removed with their UI: nothing persisted the notes, nothing linked the
  // products to inventory or an invoice, and no sound ever played. A field
  // that looks saved and is discarded is worse than no field.

  const timerRef = useRef<any>(null);

  const loadAppointment = useCallback(async () => {
    try {
      setLoading(true);
      const res = await barberService.getAppointmentById(appointmentId);
      setAppointment((res as any)?.data);

      // The tip already recorded for this appointment (if any), so the
      // completion dialog opens on the real amount instead of blank — the
      // endpoint upserts, and a correction path needs the old value visible.
      try {
        const tipRes = await barberService.getTip(appointmentId);
        const recorded = Number((tipRes as any)?.data?.tip || 0);
        if (recorded > 0) setTipAmount(String(recorded));
      } catch {
        // A missing tip row is the normal case; leave the field empty.
      }

      const data = (res as any)?.data ?? {};
      const snapshot: TimerSnapshot = data;
      // Elapsed is derived from the server's timer fields (started_at,
      // timer_paused_at, timer_paused_ms), so a pause survives the reload
      // that used to restart the clock. A frozen timer shows the frozen
      // total and does not tick.
      setElapsedTime(elapsedSecondsFrom(snapshot));
      setTimerRunning(Boolean(data.started_at) && !data.timer_paused_at);
    } catch (_err) {
      toast.error("فشل تحميل الحجز");
      navigate("/barber");
    } finally {
      setLoading(false);
    }
  }, [appointmentId, navigate]);

  /**
   * The picker's queue, from the SHARED cache entry (BRD-07).
   *
   * This is the same `/barber/queue` the dashboard reads, under the same
   * query key: arriving from the dashboard serves the picker from cache
   * instead of firing the endpoint twice in one navigation, while a socket
   * event (or a refresh on either surface) invalidates the entry for both.
   */
  const queueQuery = useQuery({
    queryKey: dashboardQueryKeys.barberQueue,
    staleTime: LIVE_STALE_MS,
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await barberService.getQueue();
      return adaptObject(res, {}) ?? {};
    },
  });

  // `/barber/queue` answers with two buckets, waiting and completed. There
  // is no `inService` key on the wire — a leftover reference here merged an
  // array that never existed. In-progress appointments arrive inside
  // `waiting` (the endpoint's status filter includes them), so the picker is
  // unchanged without the dead key.
  const queueData: any = queueQuery.data ?? {};
  const appointments = Array.isArray(queueData.waiting) ? queueData.waiting : [];

  const queueError = queueQuery.error
    ? loadErrorMessage(queueQuery.error, "قائمة الانتظار")
    : null;
  useEffect(() => {
    if (queueError) setLoadError(queueError);
  }, [queueError]);

  /** Manual refetch of the picker's queue (refresh button, retry). */
  const fetchAppointments = useCallback(
    () => queueQuery.refetch(),
    [queueQuery],
  );

  useEffect(() => {
    setLoading(true);
    if (appointmentId) {
      loadAppointment();
    } else {
      // No appointment selected: the page shows the picker, whose data comes
      // from the shared queue query — loading ends with React Query, not
      // with a manual fetch that no longer exists here.
      setLoading(false);
    }
  }, [appointmentId, loadAppointment]);

  useEffect(() => {
    if (timerRunning) {
      timerRef.current = setInterval(() => {
        setElapsedTime((prev: number) => prev + 1);
      }, 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [timerRunning]);

  const handleStartTimer = useCallback(async () => {
    if (!appointment.started_at) {
      // Awaited, not a floating promise: a rejected transition (409 on an
      // illegal move) used to leave the local timer counting for a service
      // the server never started.
      try {
        await barberService.updateStatus(appointmentId, "in-service");
      } catch (err) {
        toast.error(getApiErrorMessage(err, "تعذر بدء الخدمة"));
        return;
      }
      const startTime = new Date().toISOString();
      setAppointment((prev: any) => ({ ...prev, started_at: startTime }));
      setElapsedTime(0);
    }
    setTimerRunning(true);
  }, [appointment, appointmentId]);

  const handlePauseTimer = useCallback(async () => {
    if (!appointment?.id) return;
    // Server-authoritative: the pause is stored, so a reload (or another
    // device) sees the frozen total instead of a clock that kept running.
    try {
      await barberService.pauseTimer(appointment.id);
      const nowIso = new Date().toISOString();
      setAppointment((prev: any) => ({ ...prev, timer_paused_at: nowIso }));
      setTimerRunning(false);
    } catch (err) {
      // A rejected pause (e.g. the job not started) must not silently freeze
      // the local clock and have it disagree with the server.
      toast.error(getApiErrorMessage(err, "تعذر إيقاف المؤقت"));
    }
  }, [appointment?.id]);

  const handleResumeTimer = useCallback(async () => {
    if (!appointment?.id) return;
    try {
      await barberService.resumeTimer(appointment.id);
      // Bank the pause locally so the display stays continuous without a
      // refetch: the elapsed time already includes the frozen stretch.
      const pausedMs = Math.max(0, Number(appointment.timer_paused_ms) || 0);
      const frozenSince = toUtcMs(appointment.timer_paused_at);
      const banked =
        frozenSince == null ? pausedMs : pausedMs + Math.max(0, Date.now() - frozenSince);
      setAppointment((prev: any) => ({
        ...prev,
        timer_paused_at: null,
        timer_paused_ms: banked,
      }));
      setTimerRunning(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "تعذر استئناف المؤقت"));
    }
  }, [appointment?.id, appointment?.timer_paused_at, appointment?.timer_paused_ms]);

  const handleCompleteService = useCallback(async () => {
    try {
      await barberService.updateStatus(appointmentId, "completed");
      if (tipAmount) {
        await barberService.saveTip(appointmentId, tipAmount);
      }
      toast.success("تم إنهاء الخدمة بنجاح");
      navigate("/barber");
    } catch (err) {
      // The server explains the transition (e.g. a session with no service
      // lines cannot be sent to payment); show that, not a generic toast.
      toast.error(getApiErrorMessage(err, "فشل إنهاء الخدمة"));
    }
  }, [appointmentId, tipAmount, navigate]);

  const handleCancelService = useCallback(async () => {
    try {
      await barberService.updateStatus(appointmentId, "cancelled");
      toast.success("تم إلغاء الخدمة");
      navigate("/barber");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "فشل إلغاء الخدمة"));
    }
  }, [appointmentId, navigate]);

  return {
    user,
    navigate,
    searchParams,
    setSearchParams,
    appointmentId,
    appointment,
    setAppointment,
    appointments,
    loading,
    loadError,
    timerRunning,
    setTimerRunning,
    elapsedTime,
    showCompleteDialog,
    setShowCompleteDialog,
    showCancelDialog,
    setShowCancelDialog,
    tipAmount,
    setTipAmount,
    fetchAppointments,
    loadAppointment,
    formatTime,
    handleStartTimer,
    handlePauseTimer,
    handleResumeTimer,
    /** True while the server holds the timer frozen (drives the resume button). */
    timerPaused: Boolean(appointment?.timer_paused_at),
    handleCompleteService,
    handleCancelService,
    formatCurrency,
  };
};
