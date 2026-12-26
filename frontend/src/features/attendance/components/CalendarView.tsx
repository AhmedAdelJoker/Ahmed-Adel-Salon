import { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";
import api from "@/services/api";
import { buildCalendarDays, type TranslateFn } from "@/features/attendance/utils/attendance";
import type { AttendanceRecord, CalendarDay, WorkingHours } from "@/features/attendance/types";
import type { EmployeeRecord } from "@/types/employee";

export default function CalendarView({
  records,
  calendarMonth,
  setCalendarMonth,
  workingHours,
  t,
  locale,
  employees = [],
  allEmployeeIds = [],
  refreshKey = 0,
  onSelectDay,
}: {
  records: AttendanceRecord[];
  calendarMonth: Date;
  setCalendarMonth: (d: Date) => void;
  workingHours: WorkingHours;
  t: TranslateFn;
  locale: string;
  employees?: EmployeeRecord[];
  allEmployeeIds?: Array<string | number>;
  /** Bump after a punch correction so the displayed month refetches. */
  refreshKey?: number;
  onSelectDay?: (day: CalendarDay) => void;
}) {
  const now = new Date();
  const currentMonthIdx = now.getFullYear() * 12 + now.getMonth();
  // Month navigation is bounded below by the first salon day attendance was
  // ever recorded (the system start) and above by the current month. Until
  // the earliest date is known the lower bound stays at the current month,
  // so a fast click can never land in empty pre-system months.
  const [earliestMonthIdx, setEarliestMonthIdx] = useState(currentMonthIdx);
  useEffect(() => {
    let cancelled = false;
    api
      .get("/barber-presence/earliest-date")
      .then((res) => {
        if (cancelled) return;
        const raw = res.data?.earliest_date as string | null | undefined;
        if (raw) {
          const [y, m] = raw.split("-").map(Number);
          if (Number.isFinite(y) && Number.isFinite(m)) {
            setEarliestMonthIdx(y * 12 + (m - 1));
          }
        }
      })
      .catch(() => {
        // Keep the current-month bound; the prop records still render.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The prop records only cover the hook's current fetch window (this month
  // by default), so navigating to any other month showed everyone absent.
  // Fetch the displayed month's own history; the prop records remain the
  // instant fallback while it loads (and if it fails).
  const [fetchedRecords, setFetchedRecords] = useState<AttendanceRecord[] | null>(null);
  const calY = calendarMonth.getFullYear();
  const calM = calendarMonth.getMonth();
  useEffect(() => {
    let cancelled = false;
    const pad = (n: number) => String(n).padStart(2, "0");
    const start = `${calY}-${pad(calM + 1)}-01`;
    const lastDay = new Date(calY, calM + 1, 0).getDate();
    const end = `${calY}-${pad(calM + 1)}-${pad(lastDay)}`;
    api
      .get("/barber-presence/history", { params: { start_date: start, end_date: end } })
      .then((res) => {
        if (cancelled) return;
        const rows: AttendanceRecord[] = Array.isArray(res.data) ? res.data : [];
        setFetchedRecords(
          rows.map((row) => ({
            ...row,
            employee_name: row.employee_name || "—",
            all_logs: [],
          })),
        );
      })
      .catch(() => {
        if (!cancelled) setFetchedRecords(null);
      });
    return () => {
      cancelled = true;
    };
  }, [calY, calM, refreshKey]);

  const monthIdx = calY * 12 + calM;
  const canPrevMonth = monthIdx > earliestMonthIdx;
  const canNextMonth = monthIdx < currentMonthIdx;
  const shiftMonth = (delta: number) => {
    const nextIdx = monthIdx + delta;
    if (nextIdx < earliestMonthIdx || nextIdx > currentMonthIdx) return;
    setCalendarMonth(new Date(calY, calM + delta, 1));
  };

  const days = buildCalendarDays(fetchedRecords ?? records, calendarMonth, workingHours, allEmployeeIds);
  const weekDayKeys = [0, 1, 2, 3, 4, 5, 6].map((i) =>
    new Date(2024, 0, 7 + i).toLocaleDateString(locale, { weekday: "short" }),
  );

  return (
    <div className="space-y-4" id="attendance-panel-calendar" role="tabpanel" aria-labelledby="attendance-tab-calendar">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-base font-black text-content">
            <CalendarDays size={18} className="text-accent" /> {t("attendance.calendarTitle")}
          </h3>
          <p className="mt-1 text-xs font-medium text-content-secondary">{t("attendance.calendarHint")}</p>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-line bg-raised p-1">
          <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg" disabled={!canPrevMonth} onClick={() => shiftMonth(-1)} aria-label={t("attendance.registerPrevMonth")}>
            <ChevronRight size={16} className="rtl:rotate-180" />
          </Button>
          <div className="min-w-[140px] px-2 text-center text-sm font-black text-content">
            {calendarMonth.toLocaleDateString(locale, { month: "long", year: "numeric" })}
          </div>
          <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg" disabled={!canNextMonth} onClick={() => shiftMonth(1)} aria-label={t("attendance.registerNextMonth")}>
            <ChevronLeft size={16} className="rtl:rotate-180" />
          </Button>
        </div>
      </div>

      {/* Legend: one swatch per colour used in the grid below. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-bold text-content-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-success-bg ring-1 ring-success/30" />
          {t("attendance.registerPresent")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-warning-soft ring-1 ring-warning/30" />
          {t("attendance.registerLate")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-danger-soft ring-1 ring-danger/30" />
          {t("attendance.registerAbsent")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-sunken ring-1 ring-line" />
          {t("attendance.dayOff")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-accent/5 ring-1 ring-accent/40" />
          {t("attendance.registerToday")}
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-raised p-3 sm:p-4">
        <div className="grid grid-cols-7 gap-1.5">
          {weekDayKeys.map((d, i) => (
            <div key={i} className="pb-1 text-center text-xs font-bold text-content-secondary">
              {d}
            </div>
          ))}
          {days.map((day, i) => {
            if (!day) return <div key={`e-${i}`} className="min-h-[92px] rounded-xl bg-muted/5" />;
            const closed = day.workingHours?.is_open === false;
            const hasActivity = day.presentCount > 0 || day.lateCount > 0 || day.absentCount > 0;
            return (
              <div
                key={day.date}
                role={onSelectDay ? "button" : undefined}
                aria-label={onSelectDay && hasActivity ? t("attendance.dayDetailTitle", { date: day.date }) : undefined}
                tabIndex={onSelectDay ? 0 : undefined}
                onClick={onSelectDay ? () => onSelectDay(day) : undefined}
                onKeyDown={onSelectDay ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelectDay(day); } } : undefined}
                className={cn(
                  "min-h-[92px] rounded-xl border p-2 transition-colors",
                  day.isToday
                    ? "border-accent/30 bg-accent/5 ring-1 ring-accent/10"
                    : "border-line/70 bg-raised hover:bg-muted/5",
                  onSelectDay ? "cursor-pointer" : "cursor-default",
                  hasActivity && onSelectDay && "hover:bg-accent/5",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className={cn("text-sm font-black tabular-nums", day.isToday ? "text-accent" : "text-content")}>{day.day}</span>
                  {closed && <span className="text-[11px] font-bold text-content-secondary">{t("attendance.dayOff")}</span>}
                </div>
                <div className="mt-1 space-y-1">
                  {day.presentCount > 0 && (
                    <div className="rounded-md bg-success-bg px-1.5 py-0.5 text-[11px] font-bold text-success">
                      {t("attendance.presentCount", { count: day.presentCount })}
                    </div>
                  )}
                  {day.lateCount > 0 && (
                    <div className="rounded-md bg-warning-soft px-1.5 py-0.5 text-[11px] font-bold text-warning">
                      {t("attendance.lateCount", { count: day.lateCount })}
                    </div>
                  )}
                  {day.absentCount > 0 && (
                    <div className="rounded-md bg-danger-soft px-1.5 py-0.5 text-[11px] font-bold text-danger">
                      {t("attendance.absentCount", { count: day.absentCount })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
