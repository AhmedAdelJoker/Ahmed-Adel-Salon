import { useEffect, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSocket } from "@/context/SocketContext";
import { toast } from "react-hot-toast";
import { nextCardIndex } from "@/features/bookings/utils/keyboard";

import api from "@/services/api";
import { useAuth } from "@/context/AuthContext";
import { canWriteBookings } from "@/features/bookings/utils/board";
import { useBookingsBoard } from "@/features/bookings/hooks/useBookingsBoard";
import { useBookingUiState } from "@/features/bookings/hooks/useBookingUiState";
import { useBookingActions } from "@/features/bookings/hooks/useBookingActions";
import { useBookingForm } from "@/features/bookings/hooks/useBookingForm";
import { useAppointmentOfflineSync } from "@/features/bookings/hooks/useAppointmentOfflineSync";

/**
 * Composer for the bookings surface.
 *
 * Split from one 829-line hook into focused pieces:
 *  - `useBookingsBoard`   filters + queries + derived lists/stats
 *  - `useBookingUiState`  dialog/form state holder
 *  - `useBookingActions`  status changes, drag/drop, cancellation, POS handoff
 *  - `useBookingForm`     phone search, slot/conflict checks, save, open*
 *
 * This file wires them together, owns the cross-cutting effects (socket
 * invalidation, keyboard shortcuts, route-state handoffs, service grouping)
 * and re-exposes the same flat shape the page/components already consume.
 */
export function useBookingsData() {
  const { t } = useTranslation("bookings");
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const canWrite = canWriteBookings(user?.role);
  const socketContext = useSocket?.();
  const socket = socketContext?.socket || null;
  const connected = socketContext?.connected || false;

  const board = useBookingsBoard();
  const offlineSync = useAppointmentOfflineSync(board.invalidateAppointments);
  const ui = useBookingUiState();
  const actions = useBookingActions({
    navigate,
    invalidateAppointments: board.invalidateAppointments,
    ui,
    userId: offlineSync.userId,
  });
  const form = useBookingForm({
    services: board.services,
    ui,
    invalidateAppointments: board.invalidateAppointments,
    canEditBooking: actions.canEditBooking,
    userId: offlineSync.userId,
  });

  const {
    appointmentsQuery,
    setLastUpdated,
    bookings,
    invalidateAppointments,
    services,
    categories,
  } = board;
  const {
    searchInputRef,
    setIsModalOpen,
    setIsCancelDialogOpen,
    setDetailBooking,
    toggleBookingSelected,
  } = ui;
  const { openCreate, openEdit } = form;

  // No auto-cancel sweep on view anymore: the scheduler owns expiry
  // (scheduled_appointment_expiry in the backend). Opening/filtering the
  // board must not mutate data; the manual refresh button stays a pure
  // refetch.

  useEffect(() => {
    if (!appointmentsQuery.isFetching) {
      setLastUpdated(new Date());
    }
  }, [appointmentsQuery.isFetching, setLastUpdated]);

  // Keyboard shortcuts. `openCreate` is a real dependency (the previous
  // version captured the first render's closure with an empty dep array);
  // its identity is stable, so the listener still registers once.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(
        (e.target as HTMLElement).tagName,
      );

      if (e.key === "Escape") {
        setIsModalOpen(false);
        setIsCancelDialogOpen(false);
      }

      if (!isTyping) {
        const key = e.key.toLowerCase();
        if (canWrite && (key === "n" || (e.altKey && key === "n"))) {
          e.preventDefault();
          openCreate();
        }
        if (e.key === "/" || (e.ctrlKey && key === "k")) {
          e.preventDefault();
          searchInputRef.current?.focus();
        }

        // Card navigation: J/K move focus between cards, then the focused
        // card answers Enter (details), E (edit) and X (selection).
        if (key === "j" || key === "k") {
          const cards = Array.from(
            document.querySelectorAll<HTMLElement>("[data-appointment-card]"),
          );
          const current = cards.findIndex((card) =>
            card.contains(document.activeElement),
          );
          const next = nextCardIndex(current, cards.length, key === "j" ? 1 : -1);
          if (next >= 0) {
            e.preventDefault();
            cards[next].focus();
          }
          return;
        }

        const focused = document.activeElement as HTMLElement | null;
        if (focused?.matches("[data-appointment-card]")) {
          const booking = bookings.find(
            (b) => String(b.id) === focused.dataset.appointmentId,
          );
          if (booking) {
            if (e.key === "Enter") {
              e.preventDefault();
              setDetailBooking(booking);
              return;
            }
            if (key === "e") {
              e.preventDefault();
              openEdit(booking);
              return;
            }
            if (key === "x" && canWrite) {
              e.preventDefault();
              toggleBookingSelected(booking.id);
              return;
            }
          }
        }

        if (key === "f" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const filters = document.querySelector<HTMLElement>(
            "[data-appointments-filters]",
          );
          if (filters) {
            e.preventDefault();
            filters.focus();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    openCreate,
    searchInputRef,
    setIsModalOpen,
    setIsCancelDialogOpen,
    bookings,
    setDetailBooking,
    openEdit,
    toggleBookingSelected,
    canWrite,
  ]);

  useEffect(() => {
    if (!socket) return;
    const handleMessage = (event: MessageEvent) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.event?.startsWith("appointment_")) {
          invalidateAppointments();
        }
      } catch (err) {
        console.error("WebSocket message parse error:", err);
      }
    };
    socket.addEventListener("message", handleMessage);
    return () => {
      socket.removeEventListener("message", handleMessage);
    };
  }, [socket, invalidateAppointments]);

  // Unified handoff contract (lib/navigation/handoffs.ts): Schedule sends
  // `editAppointmentId`; the legacy `editAppointment` object is still accepted.
  useEffect(() => {
    const state = (location.state ?? null) as any;
    const targetId = state?.editAppointmentId ?? state?.editAppointment?.id;
    if (!targetId) return;
    const found = bookings.find((b) => String(b.id) === String(targetId));
    if (found) {
      openEdit(found);
    } else if (state?.editAppointment) {
      openEdit(state.editAppointment);
    } else {
      // The appointment is outside the current list window (e.g. another
      // date) — fetch it directly instead of silently doing nothing.
      api
        .get(`/appointments/${targetId}`)
        .then((res) => openEdit(res.data))
        .catch(() => toast.error(t("toasts.loadBookingFailed")));
    }
    navigate(location.pathname + location.search, {
      replace: true,
      state: null,
    });
  }, [location.state, location.pathname, location.search, bookings, openEdit, navigate, t]);

  // Schedule slot handoff: open create prefilled with date/barber/time.
  useEffect(() => {
    const preset = (location.state as any)?.createAtSlot;
    if (!preset?.date) return;
    openCreate({
      date: preset.date,
      barberId: preset.barberId,
      time: preset.time,
    });
    navigate(location.pathname + location.search, {
      replace: true,
      state: null,
    });
  }, [location.state, location.pathname, location.search, openCreate, navigate]);

  const groupedServices = useMemo(() => {
    const groups: Record<string, any[]> = { all: [] };
    categories.forEach((cat: any) => {
      groups[cat.id] = [];
    });
    services.forEach((s: any) => {
      groups.all.push(s);
      const catId = s.category_id || s.categoryId;
      if (catId && groups[catId]) {
        groups[catId].push(s);
      }
    });
    return groups;
  }, [services, categories]);

  return {
    navigate,
    location,
    socket,
    connected,
    ...board,
    ...ui,
    ...actions,
    ...form,
    groupedServices,
    offlineQueueCount: offlineSync.pendingCount,
    retryOfflineQueue: offlineSync.replay,
  };
}
