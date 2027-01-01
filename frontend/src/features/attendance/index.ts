/**
 * Attendance feature barrel — mirrors `@/features/bookings/index.ts` conventions.
 * Re-exports domain types, utils, hooks and views.
 *
 * Dead code removed 2026-12: the attendance EmployeeCard, the attendance
 * DailySummary, PulseView (a compatibility wrapper superseded by
 * AttendanceDashboardView) and useAttendanceOps had no consumers anywhere
 * in src/ — only these barrel exports referenced them.
 */
export * from "@/features/attendance/types";
export * from "@/features/attendance/utils/attendance";
export { useAttendanceData } from "@/features/attendance/hooks/useAttendanceData";

// Re-exported so consumers use the feature's public API instead of
// reaching into its internals. See eslint.config.js -> featureBoundary.
export { default as ArchiveView } from "@/features/attendance/components/ArchiveView";
export { default as AttendanceDashboardView } from "@/features/attendance/components/AttendanceDashboardView";
export { default as AttendanceLoading } from "@/features/attendance/components/AttendanceLoading";
export { AttendanceViewSkeleton } from "@/features/attendance/components/AttendanceLoading";
export { AttendancePageHeader } from "@/features/attendance/components/AttendanceHeader";
export { AttendanceStatsCards } from "@/features/attendance/components/AttendanceHeader";
export { AttendanceAreaNav, AttendanceCommandBar, AttendanceSubNav } from "@/features/attendance/components/AttendanceHeader";
export type { SavedAttendanceView } from "@/features/attendance/components/AttendanceHeader";
export {
  AttendanceTour,
  useAttendanceTour,
  ATTENDANCE_TOUR_SEEN_KEY,
  ATTENDANCE_TOUR_STEPS,
  hasSeenAttendanceTour,
  markAttendanceTourSeen,
  type AttendanceTourStep,
} from "@/features/attendance/components/AttendanceTour";
export { default as CalendarView } from "@/features/attendance/components/CalendarView";
export { AttendanceDayDetailDialog } from "@/features/attendance/components/AttendanceDayDetailDialog";
export { default as LeavesView } from "@/features/attendance/components/LeavesView";
export { default as MonthlyView } from "@/features/attendance/components/MonthlyView";
export { default as PenaltiesView } from "@/features/attendance/components/PenaltiesView";
export { default as RegisterView } from "@/features/attendance/components/RegisterView";
export { default as AttendanceSettingsDialog } from "@/features/attendance/components/AttendanceSettingsDialog";
export { default as NewLeaveDialog } from "@/features/attendance/components/NewLeaveDialog";
