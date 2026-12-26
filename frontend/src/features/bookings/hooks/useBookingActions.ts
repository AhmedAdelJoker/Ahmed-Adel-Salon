import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { NavigateFunction } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import { QUERY_KEYS } from "@/hooks/useAppointments";
import {
  findAppointmentVersion,
  patchAppointmentInCacheData,
} from "@/features/bookings/utils/optimistic";
import { isRecoverableNetworkError } from "@/lib/offline/invoiceQueue";
import {
  enqueueOfflineAppointment,
  pendingOfflineAppointmentCount,
} from "@/lib/offline/appointmentQueue";
import { showUndoToast } from "@/lib/core/undoToast";
import { bookingApiErrorMessage } from "@/features/bookings";
import type { BookingRecord } from "@/features/bookings/types";
import type { useBookingUiState } from "@/features/bookings/hooks/useBookingUiState";

/**
 * Booking-level actions: transfer to POS, status changes with undo,
 * activation, reschedule, drag-and-drop barber assignment, and the
 * cancellation confirmation. Extracted verbatim from `useBookingsData`;
 * state lives in `useBookingUiState` and is passed in.
 */
export function useBookingActions(deps: {
  navigate: NavigateFunction;
  invalidateAppointments: () => void;
  ui: ReturnType<typeof useBookingUiState>;
  userId: string | number | null;
}) {
  const { t } = useTranslation("bookings");
  const { navigate, invalidateAppointments, userId } = deps;
  const {
    setActionLoading,
    setBookingToCancel,
    setIsCancelDialogOpen,
    bookingToCancel,
    cancellationReason,
    setCancellationReason,
    setSaving,
  } = deps.ui;

  const queryClient = useQueryClient();

  // Optimistic patch across every cached appointments entry (both surfaces'
  // date-range lists + detail entries share the ["appointments"] prefix).
  // Returns a rollback restoring the exact previous snapshots, so a rejected
  // mutation leaves the board exactly as it was — no refetch flicker, no
  // half-moved card.
  const applyOptimisticPatch = useCallback(
    (bookingId: string | number, patch: Record<string, unknown>) => {
      const snapshot = queryClient.getQueriesData({
        queryKey: QUERY_KEYS.appointments,
      });
      queryClient.setQueriesData({ queryKey: QUERY_KEYS.appointments }, (old) =>
        patchAppointmentInCacheData(old, bookingId, patch),
      );
      return () => {
        snapshot.forEach(([key, data]) => queryClient.setQueryData(key, data));
      };
    },
    [queryClient],
  );

  // Offline path: a recoverable network failure queues the exact PATCH for
  // replay on reconnect (the optimistic patch stays — it is the local truth
  // until the server confirms). Returns false when the change cannot be
  // queued (no signed-in owner / storage failure), so callers roll back.
  const queuePatch = useCallback(
    (url: string, body: Record<string, unknown>): boolean => {
      const entry = enqueueOfflineAppointment({ kind: "patch", url, body }, userId);
      if (!entry) return false;
      toast.success(
        t("toasts.queuedOffline", {
          count: pendingOfflineAppointmentCount(userId),
        }),
      );
      return true;
    },
    [userId, t],
  );

  // The API interceptor lifts the structured error code onto `error.code`.
  const isVersionConflict = useCallback(
    (err: unknown): boolean =>
      (err as { code?: string } | null)?.code ===
      "APPOINTMENT_VERSION_CONFLICT",
    [],
  );

  const findCachedVersion = useCallback(
    (bookingId: string | number): number | undefined => {
      const entries = queryClient.getQueriesData({
        queryKey: QUERY_KEYS.appointments,
      });
      for (const [, data] of entries) {
        const version = findAppointmentVersion(data, bookingId);
        if (version !== undefined) return version;
      }
      return undefined;
    },
    [queryClient],
  );

  const handleTransferToPOS = useCallback(
    (booking: BookingRecord) => {
      toast.success(t("toasts.goingToPos"));
      navigate("/pos", {
        state: {
          bookingId: booking.id,
          customerId: booking.customer_id,
          barberId: booking.barber_id,
          services: booking.services,
        },
      });
    },
    [navigate, t],
  );

  const handleOpenCustomerProfile = useCallback(
    (customerId: string | number) => {
      if (!customerId) return;
      navigate(`/customers/${customerId}`);
    },
    [navigate],
  );

  const handleActivateBooking = useCallback(
    async (booking: BookingRecord) => {
      const rollback = applyOptimisticPatch(booking.id, {
        status: "waiting",
        version: (booking.version || 1) + 1,
      });
      try {
        setActionLoading(`${booking.id}-activate`);
        await api.patch(`/appointments/${booking.id}/status`, {
          status: "waiting",
          version: booking.version,
        });
        toast.success(t("toasts.activated"));
        invalidateAppointments();
      } catch (err) {
        if (isVersionConflict(err)) {
          rollback();
          toast.error(t("toasts.versionConflict"));
          invalidateAppointments();
        } else if (
          !isRecoverableNetworkError(err) ||
          !queuePatch(`/appointments/${booking.id}/status`, {
            status: "waiting",
            version: booking.version,
          })
        ) {
          rollback();
          toast.error(
            bookingApiErrorMessage(err, t("toasts.activateFailed"), t("conflict.generic")),
          );
        }
      } finally {
        setActionLoading(null);
      }
    },
    [invalidateAppointments, t, applyOptimisticPatch, queuePatch, isVersionConflict],
  );

  const handleRescheduleBooking = useCallback(
    async (
      booking: BookingRecord,
      newDate: string,
      newTime: string,
      newBarberId?: string | number,
    ) => {
      // The dialog lets the cashier pick another expert; dropping that choice
      // silently moved the appointment in time only and kept the old barber.
      const barberChanged =
        newBarberId != null &&
        newBarberId !== "" &&
        Number(newBarberId) !== Number(booking.barber_id);
      const barberPatch = barberChanged
        ? { barber_id: Number(newBarberId) }
        : {};
      const rollback = applyOptimisticPatch(booking.id, {
        appointment_date: newDate,
        appointment_time: newTime,
        ...barberPatch,
        version: (booking.version || 1) + 1,
      });
      try {
        setActionLoading(`${booking.id}-reschedule`);
        await api.patch(`/appointments/${booking.id}`, {
          appointment_date: newDate,
          appointment_time: newTime,
          ...barberPatch,
          version: booking.version,
        });
        toast.success(t("toasts.rescheduled"));
        invalidateAppointments();
      } catch (err) {
        if (isVersionConflict(err)) {
          rollback();
          toast.error(t("toasts.versionConflict"));
          invalidateAppointments();
        } else if (
          !isRecoverableNetworkError(err) ||
          !queuePatch(`/appointments/${booking.id}`, {
            appointment_date: newDate,
            appointment_time: newTime,
            ...barberPatch,
            version: booking.version,
          })
        ) {
          rollback();
          toast.error(
            bookingApiErrorMessage(err, t("toasts.rescheduleFailed"), t("conflict.generic")),
          );
        }
      } finally {
        setActionLoading(null);
      }
    },
    [invalidateAppointments, t, applyOptimisticPatch, queuePatch, isVersionConflict],
  );

  const canEditBooking = useCallback(
    (booking: BookingRecord) => {
      const today = new Date().toISOString().slice(0, 10);
      const bookingDate = booking.appointment_date;
      return bookingDate >= today;
    },
    [],
  );

  const isBookingLate = useCallback(
    (booking: BookingRecord) => {
      const today = new Date().toISOString().slice(0, 10);
      if (booking.appointment_date !== today) return false;
      const now = new Date();
      const [h, m] = String(booking.appointment_time || "").split(":");
      const apptTime = new Date();
      apptTime.setHours(parseInt(h || "0"), parseInt(m || "0"), 0);
      const diffMinutes = Math.round(
        (now.getTime() - apptTime.getTime()) / (1000 * 60),
      );
      return diffMinutes > 60;
    },
    [],
  );

  const handleDragStart = useCallback(
    (e: React.DragEvent, bookingId: string | number) => {
      e.dataTransfer.setData("text/plain", String(bookingId));
      e.dataTransfer.setData("bookingId", String(bookingId));
    },
    [],
  );

  const handleDrop = useCallback(
    async (e: React.DragEvent, targetBarberId: string | number) => {
      e.preventDefault();
      const bookingId =
        e.dataTransfer.getData("bookingId") ||
        e.dataTransfer.getData("text/plain");
      if (!bookingId || !targetBarberId) return;

      const cachedVersion = findCachedVersion(bookingId);
      const rollback = applyOptimisticPatch(bookingId, {
        barber_id: Number(targetBarberId),
        ...(cachedVersion != null ? { version: cachedVersion + 1 } : {}),
      });
      try {
        setActionLoading(`move-${bookingId}`);
        await api.patch(`/appointments/${bookingId}/assign-barber`, {
          employee_id: targetBarberId,
          ...(cachedVersion != null ? { version: cachedVersion } : {}),
        });
        toast.success(t("toasts.barberChanged"));
        invalidateAppointments();
      } catch (err) {
        if (isVersionConflict(err)) {
          rollback();
          toast.error(t("toasts.versionConflict"));
          invalidateAppointments();
        } else if (
          !isRecoverableNetworkError(err) ||
          !queuePatch(`/appointments/${bookingId}/assign-barber`, {
            employee_id: targetBarberId,
            ...(cachedVersion != null ? { version: cachedVersion } : {}),
          })
        ) {
          rollback();
          toast.error(
            bookingApiErrorMessage(err, t("toasts.barberChangeFailed"), t("conflict.generic")),
          );
        }
      } finally {
        setActionLoading(null);
      }
    },
    [invalidateAppointments, applyOptimisticPatch, queuePatch, isVersionConflict, findCachedVersion],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const handleChangeBookingStatus = useCallback(
    async (booking: BookingRecord, newStatus: string) => {
      if (newStatus === "CANCELLED") {
        setBookingToCancel(booking);
        setIsCancelDialogOpen(true);
        return;
      }

      const previousStatus = String(booking.status || "pending").toLowerCase();
      const rollback = applyOptimisticPatch(booking.id, {
        status: newStatus.toLowerCase(),
        version: (booking.version || 1) + 1,
      });
      try {
        setActionLoading(`${booking.id}-${newStatus}`);
        await api.patch(`/appointments/${booking.id}/status`, {
          status: newStatus.toLowerCase(),
          version: booking.version,
        });
        invalidateAppointments();
        showUndoToast(t("toasts.statusUpdated"), async () => {
          try {
            await api.patch(`/appointments/${booking.id}/status`, {
              status: previousStatus,
            });
            invalidateAppointments();
          } catch (err) {
            toast.error(
              bookingApiErrorMessage(err, t("toasts.statusUpdateFailed"), t("conflict.generic")),
            );
          }
        });
      } catch (err) {
        if (isVersionConflict(err)) {
          rollback();
          toast.error(t("toasts.versionConflict"));
          invalidateAppointments();
        } else if (
          !isRecoverableNetworkError(err) ||
          !queuePatch(`/appointments/${booking.id}/status`, {
            status: newStatus.toLowerCase(),
            version: booking.version,
          })
        ) {
          rollback();
          toast.error(
            bookingApiErrorMessage(err, t("toasts.statusUpdateFailed"), t("conflict.generic")),
          );
        }
      } finally {
        setActionLoading(null);
      }
    },
    [invalidateAppointments, applyOptimisticPatch, queuePatch, isVersionConflict],
  );

  const confirmCancellation = useCallback(async (reasonOverride?: string) => {
    if (!bookingToCancel) return;
    const targetId = bookingToCancel.id;
    // The dialog owns the choice + custom text; the store only holds the
    // last chosen reason, so the final value is passed in when available.
    const reason =
      (reasonOverride || cancellationReason || "").trim() ||
      t("toasts.noReasonGiven");
    const previousStatus = String(bookingToCancel.status || "pending").toLowerCase();
    const rollback = applyOptimisticPatch(targetId, {
      status: "cancelled",
      version: (bookingToCancel.version || 1) + 1,
    });
    try {
      setSaving(true);
      await api.patch(`/appointments/${bookingToCancel.id}/status`, {
        status: "cancelled",
        cancellation_reason: reason,
        version: bookingToCancel.version,
      });
      setIsCancelDialogOpen(false);
      setCancellationReason("");
      invalidateAppointments();
      showUndoToast(t("toasts.cancelled"), async () => {
        try {
          await api.patch(`/appointments/${targetId}/status`, {
            status: previousStatus,
          });
          invalidateAppointments();
        } catch (err) {
          toast.error(
            bookingApiErrorMessage(err, t("toasts.cancelFailed"), t("conflict.generic")),
          );
        }
      });
    } catch (err) {
      if (isVersionConflict(err)) {
        rollback();
        toast.error(t("toasts.versionConflict"));
        invalidateAppointments();
        setIsCancelDialogOpen(false);
        setCancellationReason("");
      } else if (
        isRecoverableNetworkError(err) &&
        queuePatch(`/appointments/${targetId}/status`, {
          status: "cancelled",
          cancellation_reason: reason,
          version: bookingToCancel.version,
        })
      ) {
        setIsCancelDialogOpen(false);
        setCancellationReason("");
      } else {
        rollback();
        toast.error(
          bookingApiErrorMessage(err, t("toasts.cancelFailed"), t("conflict.generic")),
        );
      }
    } finally {
      setSaving(false);
      setBookingToCancel(null);
    }
  }, [
    bookingToCancel,
    cancellationReason,
    invalidateAppointments,
    t,
    applyOptimisticPatch,
    queuePatch,
    isVersionConflict,
  ]);

  return {
    handleTransferToPOS,
    handleOpenCustomerProfile,
    handleActivateBooking,
    handleRescheduleBooking,
    canEditBooking,
    isBookingLate,
    handleDragStart,
    handleDrop,
    handleDragOver,
    handleChangeBookingStatus,
    confirmCancellation,
  };
}
