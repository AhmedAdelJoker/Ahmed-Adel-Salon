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
  TAB_CATEGORIES,
  capacityFromSummary,
  getBookingCustomerName,
  isOpenBooking,
  isoWeekBounds,
  matchesTab,
  normalizeStatus,
  rawStatus,
  statsFromSummary,
} from "@/features/bookings/utils/board";
import { getToday } from "@/lib/format/date";
import type { BookingRecord } from "@/features/bookings/types";

/**
 * Board listing data: filters, queries, derived lists and stats.
 * Extracted from pages/cashier/Bookings (Phase 3).
 */
export function useBookingsBoard() {
  // UI & Filter States
  const [dateFilter, setDateFilter] = useState("today");
  const [startDate, setStartDate] = useState(TODAY);
  const [endDate, setEndDate] = useState(TODAY);
  const [activeTab, setActiveTab] = useState("all");
  const [searchParams] = useSearchParams();
  const [quickFilter, setQuickFilter] = useState(
    () => searchParams.get("quickFilter") ?? "all",
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("all");
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(new Date());

  // React Query data sources (appointments via the shared board core)
   
  const {
    query: appointmentsQuery,
    appointments: bookings,
    invalidateAppointments,
  } = useAppointmentsBoardData({ dateFilter, startDate, endDate } as any);
  const employeesQuery = useEmployees();
  const servicesQuery = useServices();
  const categoriesQuery = useServiceCategories();
  // Server-authoritative KPIs/capacity for the same range (and barber) the
  // board shows (APPT-11). Invalidated with the rest of ["appointments"].
  const summaryQuery = useAppointmentSummary({
    dateFilter,
    startDate,
    endDate,
    barberId: selectedEmployeeId,
  });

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

  // Salon Capacity & Busyness Gauge Stats.
  // A concrete day gets real chair-minutes from /summary (working hours x
  // providers, capped by chairs). Multi-day ranges have no server capacity by
  // contract, so only they keep the coarse list-based estimate.
  const salonCapacity = useMemo(() => {
    const fromServer = capacityFromSummary(summaryQuery.data);
    if (fromServer) return fromServer;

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
  }, [summaryQuery.data, bookings, employees]);

  // KPI strip: straight from the server aggregate, never recounted locally.
  const stats = useMemo(
    () => statsFromSummary(summaryQuery.data),
    [summaryQuery.data],
  );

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
        // Same Monday..Sunday window the server applies for this preset.
        const week = isoWeekBounds(getToday());
        matchesDate = bDate >= week.start && bDate <= week.end;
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
    setSearchTerm("");
    setQuickFilter("all");
    setActiveTab(TAB_CATEGORIES[0].id);
    setSelectedEmployeeId("all");
    setDateFilter("today");
    setStartDate(TODAY);
    setEndDate(TODAY);
  }, []);

  return {
    resetFilters,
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
    summaryQuery,
    salonCapacity,
    stats,
    tabCounts,
    filteredBookings,
    invalidateAppointments,
    refreshBookings,
  };
}
