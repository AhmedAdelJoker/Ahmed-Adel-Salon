import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { loadErrorMessage } from "@/lib/core/asyncError";
import type {
  AttendanceRecord,
  EmployeeRecord,
  LeaveRecord,
  WorkingHours,
} from "@/features/attendance/types";
import {
  deriveMonthlyData,
  deriveTodayRecords,
  effectiveShift,
  filterArchiveRecords,
  normalizeCurrentRecords,
  todayKey,
  type TranslateFn,
} from "@/features/attendance/utils/attendance";

const PAGE_SIZE = 25;

// Stable empty fallbacks. An inline `|| {}` / `?? []` here creates a NEW
// object on every render while a query is pending, and the page seeds its
// settings form from `workingHours` in an effect — new identity each render
// re-fired that effect, which setState'd, which re-rendered: the classic
// "Maximum update depth exceeded" loop on the attendance page.
const EMPTY_EMPLOYEES: EmployeeRecord[] = [];
const EMPTY_RECORDS: AttendanceRecord[] = [];
const EMPTY_LEAVES: LeaveRecord[] = [];
const EMPTY_WORKING_HOURS: WorkingHours = {};

type AbsenceToday = {
  day_open: boolean;
  day_ended: boolean | null;
  closes_at: string | null;
  rows: Array<{
    employee_id: number | string;
    employee_name: string;
    scheduled: boolean;
    state: string;
  }>;
};

/**
 * Attendance board data — React Query owns the five reads. The original
 * all-settled fan-out semantics are preserved per query: a failed secondary
 * read (employees / working hours / absence) degrades to loadError's
 * companion notice instead of blanking the board, and only the current
 * presence read is load-critical.
 */
export function useAttendanceData(opts?: { t?: TranslateFn }) {
  const t = opts?.t;
  const [searchParams] = useSearchParams();
  const employeeIdFilter = searchParams.get("employeeId");

  const [searchTerm, setSearchTerm] = useState("");
  // Local salon-day keys (not toISOString's UTC date, which shifted the
  // month boundary back a day in UTC+ timezones).
  const [startDate, setStartDate] = useState(() =>
    todayKey(new Date(new Date().getFullYear(), new Date().getMonth(), 1)),
  );
  const [endDate, setEndDate] = useState(() => todayKey());
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [leaveFilter, setLeaveFilter] = useState("all");
  const [archivePage, setArchivePage] = useState(1);
  const [leavesEnabled, setLeavesEnabled] = useState(false);

  const tt = useCallback(
    (key: string, fallback: string) => (t ? t(key) : fallback),
    [t],
  );

  const currentQuery = useQuery({
    queryKey: ["attendance", "current"],
    queryFn: async () => {
      const res = await api.get("/barber-presence/current");
      return Array.isArray(res.data) ? res.data : [];
    },
    retry: 1,
  });

  const employeesQuery = useQuery({
    queryKey: ["attendance", "employees"],
    queryFn: async () => {
      const res = await api.get("/employees", {
        params: { excludeStatus: "resigned" },
      });
      return adaptList<any>(res).map((emp) => ({
        ...emp,
        id: emp.id,
        full_name: emp.fullName || emp.full_name || emp.displayName || emp.display_name || emp.name || "—",
      })) as EmployeeRecord[];
    },
    retry: 1,
  });

  const workingHoursQuery = useQuery({
    queryKey: ["attendance", "working-hours"],
    queryFn: async () => {
      const res = await api.get("/barber-presence/working-hours");
      return res.data || {};
    },
    retry: 1,
  });

  const absenceQuery = useQuery({
    queryKey: ["attendance", "absence-today"],
    queryFn: async () => {
      const res = await api.get("/barber-presence/absence-today");
      return (res.data || null) as AbsenceToday | null;
    },
    retry: 1,
  });

  // Historical logs for the archive, calendar and monthly analytics.
  // Those tabs used to be derived from `/barber-presence/current`, which only
  // returns *today's* logs — the archive ignored its date filter, the calendar
  // showed empty days, and "monthly" analytics showed today's numbers.
  const historyQuery = useQuery({
    queryKey: ["attendance", "history", startDate, endDate, employeeIdFilter],
    queryFn: async () => {
      const res = await api.get("/barber-presence/history", {
        params: {
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          employee_id: employeeIdFilter || undefined,
        },
      });
      const rows: AttendanceRecord[] = Array.isArray(res.data) ? res.data : [];
      return rows.map((row: any) => ({
        ...row,
        id: row.id,
        employee_id: row.employee_id,
        employee_name: row.employee_name || "—",
        status: row.status,
        created_at: row.created_at,
        is_late: Boolean(row.is_late),
        all_logs: [],
      }));
    },
    retry: 1,
  });

  const leavesQuery = useQuery({
    queryKey: ["attendance", "leaves", leaveFilter],
    queryFn: async () => {
      const res = await api.get("/barber-presence/leaves", {
        params: { status: leaveFilter === "all" ? undefined : leaveFilter },
      });
      return (Array.isArray(res.data) ? res.data : []) as LeaveRecord[];
    },
    enabled: leavesEnabled,
    retry: 1,
  });

  // Penalty money from the ledger — the AttendancePenalty rows payroll
  // actually deducts — keyed by employee over the same window as the
  // history read. The monthly view used to recompute minutes × rate,
  // which disagrees with every waiver and PIN-edited amount.
  const ledgerQuery = useQuery({
    queryKey: ["attendance", "penalty-ledger", startDate, endDate],
    queryFn: async () => {
      const res = await api.get("/barber-presence/penalties", {
        params: {
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          scope: "all",
          limit: 5000,
        },
      });
      return Array.isArray(res.data) ? res.data : [];
    },
    retry: 1,
  });

  const penaltyByEmployee = useMemo(() => {
    if (!ledgerQuery.data) return undefined;
    const map: Record<string, number> = {};
    for (const p of ledgerQuery.data as Array<{
      employee_id: number | string;
      penalty_amount?: number;
      is_excused?: boolean;
    }>) {
      if (p.is_excused) continue;
      const id = String(p.employee_id);
      map[id] = (map[id] ?? 0) + Number(p.penalty_amount || 0);
    }
    return map;
  }, [ledgerQuery.data]);

  const employees = employeesQuery.data ?? EMPTY_EMPLOYEES;
  const workingHours: WorkingHours =
    workingHoursQuery.data?.working_hours ?? EMPTY_WORKING_HOURS;
  // The engine's own numbers — the payroll view used to hardcode 2 EGP/minute
  // while the backend applied 0.5, so the monthly view and /analytics
  // disagreed 4x. Both sides now read the same value.
  const penaltyRate = Number(workingHoursQuery.data?.late_penalty_per_minute ?? 0.5);
  const lateThreshold = Number(workingHoursQuery.data?.late_threshold_minutes ?? 15);
  const autoPenaltyEnabled = workingHoursQuery.data?.auto_penalty_enabled !== false;
  const penaltyPinConfigured = Boolean(
    workingHoursQuery.data?.penalty_cancel_pin_configured,
  );

  const records = useMemo(
    () => normalizeCurrentRecords(currentQuery.data ?? [], employees),
    [currentQuery.data, employees],
  );

  const historyRecords = historyQuery.data ?? EMPTY_RECORDS;

  const fetchAttendance = useCallback(async () => {
    await Promise.allSettled([
      currentQuery.refetch(),
      employeesQuery.refetch(),
      workingHoursQuery.refetch(),
      absenceQuery.refetch(),
    ]);
  }, [currentQuery, employeesQuery, workingHoursQuery, absenceQuery]);

  const fetchHistory = useCallback(
    async (range?: { start: string; end: string }) => {
      if (range) {
        setStartDate(range.start);
        setEndDate(range.end);
      }
      await historyQuery.refetch();
    },
    [historyQuery],
  );

  const fetchLeaves = useCallback(
    async (status = leaveFilter) => {
      setLeavesEnabled(true);
      if (status !== leaveFilter) setLeaveFilter(status);
      await leavesQuery.refetch();
    },
    [leaveFilter, leavesQuery],
  );

  // Reset pagination when any filter changes.
  useEffect(() => {
    setArchivePage(1);
  }, [searchTerm, startDate, endDate, employeeIdFilter]);

  const loadError = currentQuery.isError
    ? loadErrorMessage(currentQuery.error, tt("attendance.loadFailed", "Attendance"))
    : null;

  const secondaryError = useMemo(() => {
    const secondary: string[] = [];
    if (employeesQuery.isError) {
      secondary.push(loadErrorMessage(employeesQuery.error, "Employees"));
    }
    if (workingHoursQuery.isError) {
      secondary.push(loadErrorMessage(workingHoursQuery.error, "Working hours"));
    }
    return secondary.length ? secondary.join(" · ") : null;
  }, [employeesQuery.isError, employeesQuery.error, workingHoursQuery.isError, workingHoursQuery.error]);

  const todayRecords = useMemo(
    () => deriveTodayRecords(records, employees),
    [records, employees],
  );

  // Monthly analytics over the *fetched history window*, not today's snapshot.
  // The real working hours drive the shift bounds and the backend's own
  // penalty rate drives payroll, so this view agrees with /analytics.
  const processedData = useMemo(
    () =>
      deriveMonthlyData(historyRecords, employees, {
        shift: effectiveShift(workingHours),
        penaltyPerMinute: penaltyRate,
        penaltyByEmployee,
      }),
    [historyRecords, employees, workingHours, penaltyRate, penaltyByEmployee],
  );

  const filteredArchiveRecords = useMemo(
    () =>
      filterArchiveRecords(historyRecords, {
        startDate,
        endDate,
        searchTerm,
        employeeIdFilter,
      }),
    [historyRecords, searchTerm, employeeIdFilter, startDate, endDate],
  );

  const archiveTotalPages = Math.max(
    1,
    Math.ceil(filteredArchiveRecords.length / PAGE_SIZE),
  );
  const safeArchivePage = Math.min(archivePage, archiveTotalPages);
  const archiveRecords = useMemo(
    () =>
      filteredArchiveRecords.slice(
        (safeArchivePage - 1) * PAGE_SIZE,
        safeArchivePage * PAGE_SIZE,
      ),
    [filteredArchiveRecords, safeArchivePage],
  );

  const lateEmployees = useMemo(
    () =>
      todayRecords.filter(
        (r) => Boolean(r.is_late) || Number(r.stats?.lateMinutes ?? 0) > 0,
      ),
    [todayRecords],
  );

  return {
    records,
    historyRecords,
    employees,
    workingHours,
    absence: absenceQuery.data ?? null,
    penaltyRate,
    lateThreshold,
    autoPenaltyEnabled,
    penaltyPinConfigured,
    leaves: leavesQuery.data ?? EMPTY_LEAVES,
    // First-load gate only: background refetches (socket punches) keep the
    // board mounted instead of flashing the full-page loader each time.
    loading:
      currentQuery.isPending ||
      employeesQuery.isPending ||
      workingHoursQuery.isPending,
    leavesLoading: leavesEnabled && leavesQuery.isFetching,
    loadError,
    secondaryError,
    searchTerm,
    setSearchTerm,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    calendarMonth,
    setCalendarMonth,
    leaveFilter,
    setLeaveFilter,
    archivePage: safeArchivePage,
    setArchivePage,
    archiveTotalPages,
    archiveTotal: filteredArchiveRecords.length,
    pageSize: PAGE_SIZE,
    employeeIdFilter,
    fetchAttendance,
    fetchHistory,
    fetchLeaves,
    todayRecords,
    processedData,
    archiveRecords,
    filteredArchiveRecords,
    lateEmployees,
  };
}
