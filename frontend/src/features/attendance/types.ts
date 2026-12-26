/**
 * Attendance feature domain types.
 * Mirrors the conventions of `@/features/bookings/types`.
 */
import type {
  AttendanceNotification,
  AttendanceRecord,
  AttendanceSettingsForm,
  LeaveRecord,
  WorkingHours,
} from "@/types/attendance";
import type { EmployeeRecord } from "@/types/employee";

export type {
  AttendanceNotification,
  AttendanceRecord,
  AttendanceSettingsForm,
  LeaveRecord,
  WorkingHours,
  EmployeeRecord,
};

/** Top-level attendance areas (redesigned IA: 7 flat tabs became 4 areas
 *  with sub-tabs where a workflow naturally groups). */
export type AttendanceArea = "today" | "records" | "leaves" | "financial";

/** Effective sub-view inside an area — also the legacy ?tab= vocabulary and
 *  the export/panel identifier.
 *    today (live board) · register/calendar/archive (records)
 *    leaves · analytics/penalties (financial impact) */
export type AttendanceViewMode =
  | "today"
  | "register"
  | "leaves"
  | "calendar"
  | "analytics"
  | "penalties"
  | "archive";

export type RecordsSubTab = "register" | "calendar" | "archive";
export type FinancialSubTab = "analytics" | "penalties";

/** A named attendance-command-bar snapshot (server kind `attendance`,
 *  with a localStorage fallback when the server is unreachable). */
export interface SavedAttendanceView {
  id?: number | string;
  name: string;
  area: AttendanceArea;
  sub?: AttendanceViewMode;
  startDate: string;
  endDate: string;
  searchTerm: string;
}

export interface CalendarDay {
  day: number;
  date: string;
  dayOfWeek: string;
  isToday: boolean;
  workingHours:
    | { open_time?: string; close_time?: string; is_open?: boolean }
    | undefined;
  records: AttendanceRecord[];
  presentCount: number;
  lateCount: number;
  /** EmployeeIds with no logs on this day. */
  absentCount: number;
}

export interface LeaveFormState {
  employee_id: string;
  type: string;
  start_date: string;
  end_date: string;
  reason: string;
}

export const emptyLeaveForm: LeaveFormState = {
  employee_id: "",
  type: "vacation",
  start_date: "",
  end_date: "",
  reason: "",
};
