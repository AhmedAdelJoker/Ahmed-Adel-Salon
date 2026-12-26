import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  useAppointmentSummary,
  useEmployees,
  useServices,
  useServiceCategories,
} from "@/hooks/useAppointments";
import { useAppointmentsBoardData } from "@/features/appointments/useAppointmentsBoard";
import {
  appointmentBarberId,
  appointmentMatchesSearch,
} from "@/features/appointments/filtering";
import {
  TODAY,
  DATE_FILTERS,
  TAB_CATEGORIES,
  getBookingCustomerName,
  isOpenBooking,
  matchesTab,
  normalizeStatus,
  rawStatus,
} from "@/features/bookings/utils/board";
import type { BookingRecord } from "@/features/bookings/types";

/**
 * Board listing data: filters, queries, derived lists and stats.
 * Extracted from pages/cashier/Bookings (Phase 3).
 */
export function useBookingsBoard() {
  // One URL-backed filter model: every control reads and writes the same
  // search params, so a filtered board is shareable and Back steps through
  // the states the user visited. Writes use `replace` so typing in search
  // does not flood history.
  const [searchParams, setSearchParams] = useSearchParams();
  const param = (key: string, fallback: string) =>
    searchParams.get(key) || fallback;
  const oneOf = (value: string, allowed: string[], fallback: string) =>
    allowed.includes(value) ? value : fallback;

  const updateFilters = useCallback(
    (patch: Record<string, string | null>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          Object.entries(patch).forEach(([key, value]) => {
            if (value == null || value === "") next.delete(key);
            else next.set(key, value);
          });
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const dateFilter = oneOf(
    param("date", "today"),
    DATE_FILTERS.map((f: { id: string }) => f.id),
    "today",
  );
  const startDate = param("from", TODAY);
  const endDate = param("to", TODAY);
  const activeTab = oneOf(
    param("tab", "all"),
    TAB_CATEGORIES.map((tab: { id: string }) => tab.id),
    "all",
  );
  const quickFilter = param("quickFilter", "all");
  const searchTerm = param("q", "");
  const selectedEmployeeId = param("barber", "all");

  const setDateFilter = (value: string) =>
    updateFilters({
      date: value === "today" ? null : value,
      ...(value === "custom" ? {} : { from: null, to: null }),
    });
  const setStartDate = (value: string) => updateFilters({ from: value });
  const setEndDate = (value: string) => updateFilters({ to: value });
  const setActiveTab = (value: string) =>
    updateFilters({ tab: value === "all" ? null : value });
  const setQuickFilter = (value: string) =>
    updateFilters({ quickFilter: value === "all" ? null : value });
  const setSearchTerm = (value: string) => updateFilters({ q: value });
  const setSelectedEmployeeId = (value: string) =>
    updateFilters({ barber: value === "all" ? null : value });

  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(new Date());

  // React Query data sources (appointments via the shared board core)
   
  const {
    query: appointmentsQuery,
    appointments: bookings,
    invalidateAppointments,
  } = useAppointmentsBoardData({ dateFilter, startDate, endDate } as any);
  // One server aggregate feeds the KPI strip; the list stays the source for
  // the cards themselves. Keyed by the same range so both always agree.
  const summaryQuery = useAppointmentSummary({
    dateFilter,
    startDate,
    endDate,
    barberId: selectedEmployeeId,
  });
  const employeesQuery = useEmployees();
  const servicesQuery = useServices();
  const categoriesQuery = useServiceCategories();

  const employees: BookingRecord[] = useMemo(
    () => employeesQuery.data || [],
    [employeesQuery.data],
  );
  const services: BookingRecord[] = useMemo(
    () => servicesQuery.data || [],
    [servicesQuery.data],
  );
  const categories: BookingRecord[] = useMemo(
    () => categoriesQuery.data || [],
    [categoriesQuery.data],
  );

  // Pure refetch: expiry is scheduler-owned now (scheduled_appointment_expiry),
  // so refreshing the board no longer mutates bookings as a side effect.
  const refreshBookings = useCallback(async () => {
    setRefreshing(true);
    try {
      await appointmentsQuery.refetch();
      setLastUpdated(new Date());
    } finally {
      setRefreshing(false);
    }
  }, [appointmentsQuery.refetch]);

  // Salon Capacity & Busyness Gauge Stats
  const salonCapacity = useMemo(() => {
    const todayList = (bookings || []).filter(
      (b) => b.appointment_date === TODAY,
    );
    const activeCount = todayList.filter((b) => isOpenBooking(b)).length;

    const maxCapacity = Math.max(employees.length * 8, 20);
    const percentage = Math.min(
      Math.round((activeCount / maxCapacity) * 100),
      100,
    );

    return {
      percentage,
      activeCount,
      isBusy: percentage >= 70,
    };
  }, [bookings, employees]);

  const stats = useMemo(() => {
    const list = Array.isArray(bookings) ? bookings : [];
    return {
      total: list.length,
      online: list.filter(
        (b) => isOpenBooking(b) && b.booking_source === "online",
      ).length,
      waiting: list.filter((b) =>
        ["pending", "confirmed", "waiting"].includes(rawStatus(b)),
      ).length,
      reception: list.filter((b) =>
        [
          "in_progress",
          "ready_for_payment",
          "ready_for_pos",
          "completed",
        ].includes(rawStatus(b)),
      ).length,
      cancelled: list.filter((b) => rawStatus(b) === "cancelled").length,
    };
  }, [bookings]);

  // Per-tab counters shown on the tab bar
  const tabCounts = useMemo(() => {
    const list = Array.isArray(bookings) ? bookings : [];
     
    const counts: Record<string, any> = {};
     
    (TAB_CATEGORIES as any[]).forEach((t) => {
      counts[t.id] = list.filter((b) => matchesTab(b, t.id)).length;
    });
    return counts;
  }, [bookings]);

  // Filtered Bookings Logic
  const filteredBookings = useMemo(() => {
    const list = Array.isArray(bookings) ? bookings : [];
    const todayStr = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().slice(0, 10);
    const afterTomorrow = new Date();
    afterTomorrow.setDate(afterTomorrow.getDate() + 2);
    const afterTomorrowStr = afterTomorrow.toISOString().slice(0, 10);
    const now = new Date();

    return list.filter((b) => {
      const status = normalizeStatus(b.status);
      const bDate = b.appointment_date;

      let matchesDate = true;
      if (dateFilter === "today") matchesDate = bDate === todayStr;
      else if (dateFilter === "tomorrow") matchesDate = bDate === tomorrowStr;
      else if (dateFilter === "after_tomorrow")
        matchesDate = bDate === afterTomorrowStr;
      else if (dateFilter === "this_week") {
        const nextWeek = new Date();
        nextWeek.setDate(nextWeek.getDate() + 7);
        matchesDate =
          bDate >= todayStr && bDate <= nextWeek.toISOString().slice(0, 10);
      } else if (dateFilter === "custom" && startDate && endDate) {
        matchesDate = bDate >= startDate && bDate <= endDate;
      } else if (dateFilter === "all") {
        matchesDate = true;
      }

      const matchesTabResult = matchesTab(b, activeTab);

      let matchesQuick = true;
      if (quickFilter === "late") {
        const [h, m] = String(b.appointment_time).split(":");
        const apptTime = new Date();
        apptTime.setHours(parseInt(h || "0"), parseInt(m || "0"), 0);
        const isLate =
          bDate === todayStr &&
          apptTime < now &&
          (status === "WAITING" || status === "CONFIRMED");
        matchesQuick = isLate;
      } else if (quickFilter === "pending") {
        matchesQuick = ["pending", "confirmed"].includes(rawStatus(b));
      } else if (quickFilter === "online") {
        matchesQuick = b.booking_source === "online";
      } else if (quickFilter === "cancelled") {
        matchesQuick = rawStatus(b) === "cancelled";
      }

      const matchesSearch = appointmentMatchesSearch(b, searchTerm, {
        customerName: getBookingCustomerName(b),
      });

      const matchesEmployee =
        selectedEmployeeId === "all" ||
        appointmentBarberId(b) === Number(selectedEmployeeId);

      return (
        matchesDate &&
        matchesTabResult &&
        matchesQuick &&
        matchesSearch &&
        matchesEmployee
      );
    });
  }, [
    bookings,
    activeTab,
    quickFilter,
    searchTerm,
    dateFilter,
    startDate,
    endDate,
    selectedEmployeeId,
  ]);

  // One reset for every surface that shows the filter state (toolbar and
  // empty state): the three filter rows used to reset different subsets.
  const resetFilters = useCallback(() => {
    updateFilters({
      date: null,
      from: null,
      to: null,
      tab: null,
      quickFilter: null,
      q: null,
      barber: null,
    });
  }, [updateFilters]);

  return {
    resetFilters,
    summary: summaryQuery.data ?? null,
    dateFilter,
    setDateFilter,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    activeTab,
    setActiveTab,
    quickFilter,
    setQuickFilter,
    searchTerm,
    setSearchTerm,
    selectedEmployeeId,
    setSelectedEmployeeId,
    refreshing,
    lastUpdated,
    setLastUpdated,
    bookings,
    employees,
    services,
    categories,
    appointmentsQuery,
    salonCapacity,
    stats,
    tabCounts,
    filteredBookings,
    invalidateAppointments,
    refreshBookings,
  };
}
