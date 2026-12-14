import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, AlertCircle, CalendarDays, Coffee, Pencil, UserCheck, UserX, Hourglass, Plane, CheckCircle2 } from "lucide-react";
import api from "@/services/api";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import PunchCorrectionDialogs from "@/features/attendance/components/PunchCorrectionDialogs";
import type { AttendanceRecord } from "@/features/attendance/types";
import {
  statusLabel,
  todayKey,
  type TranslateFn,
} from "@/features/attendance/utils/attendance";
import { salonTime } from "@/lib/format/salonTime";
import { cn } from "@/lib/core/utils";

export interface AbsenceTodayPayload {
  day_open: boolean;
  day_ended: boolean | null;
  closes_at: string | null;
  rows: Array<{
    employee_id: number | string;
    employee_name: string;
    scheduled: boolean;
    state: string;
  }>;
}

function statusBadgeClass(status?: string) {
  switch (status) {
    case "in":
      return "border-success-line bg-success-bg text-success";
    case "break":
      return "border-warning-line bg-warning-bg text-warning";
    case "break_end":
      return "border-info-line bg-info-bg text-info";
    case "out":
      return "border-line bg-sunken text-content-secondary";
    default:
      return "border-line bg-muted/20 text-content-secondary";
  }
}

function statusDotClass(status?: string) {
  switch (status) {
    case "in":
      return "bg-success";
    case "break":
      return "bg-warning";
    case "break_end":
      return "bg-info";
    default:
      return "bg-content-tertiary";
  }
}

export default function AttendanceDashboardView({
  todayRecords,
  t,
  locale,
  onOpenEmployeeFile,
  absence,
  canCorrect,
  onCorrected,
}: {
  todayRecords: AttendanceRecord[];
  t: TranslateFn;
  locale: string;
  onOpenEmployeeFile?: (id: string | number) => void;
  absence?: AbsenceTodayPayload | null;
  /** Management roles get the quick last-punch correction action. */
  canCorrect?: boolean;
  onCorrected?: () => void;
}) {
  const absentRows = (absence?.rows || []).filter((r) => r.state === "absent");
  const pendingRows = (absence?.rows || []).filter((r) => r.state === "pending");
  const leaveRows = (absence?.rows || []).filter((r) => r.state === "leave");
  const absenceAttention = absentRows.length + pendingRows.length;
  const shouldShowAbsence = absenceAttention > 0 || leaveRows.length > 0;

  // Status filter chips over the live list (all / in / break / out / late).
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [correctingLog, setCorrectingLog] = useState<AttendanceRecord | null>(null);
  const [removingLog, setRemovingLog] = useState<AttendanceRecord | null>(null);
  const filteredTodayRecords = todayRecords.filter((r) => {
    if (statusFilter === "all") return true;
    if (statusFilter === "late") {
      return Boolean(r.is_late) || Number(r.stats?.lateMinutes || 0) > 0;
    }
    return r.status === statusFilter;
  });
  // Employees with no punch today carry a defaulted "out" status from
  // /current; they belong to the absence section above, not this list.
  const listedTodayRecords = filteredTodayRecords.filter(
    (r) =>
      (((r.all_logs as unknown[] | undefined)?.length ?? 0) > 0) ||
      !!r.created_at,
  );
  const filterChips = [
    { id: "all", label: t("attendance.statusAll") },
    { id: "in", label: statusLabel("in", t) },
    { id: "break", label: statusLabel("break", t) },
    { id: "out", label: statusLabel("out", t) },
    { id: "late", label: t("attendance.kpiLate") },
  ];

  // Chronological punch stream for the timeline (follows the same filter
  // as the list below). Sources are the per-employee today logs the
  // /barber-presence/current payload now carries (logs_today).
  const timelineEvents = filteredTodayRecords
    .flatMap((rec) =>
      (
        (rec.all_logs ?? []) as Array<{
          status?: string;
          created_at?: string;
          is_late?: boolean;
        }>
      ).map((l, i) => ({
        key: `${String(rec.employee_id ?? rec.id)}-${String(l.created_at)}-${i}`,
        employeeName: rec.employee_name || rec.full_name || "—",
        status: String(l.status || ""),
        at: String(l.created_at || ""),
        isLate: Boolean(l.is_late),
      })),
    )
    .filter(
      (e) =>
        e.at &&
        (statusFilter === "all"
          ? true
          : statusFilter === "late"
            ? e.isLate
            : e.status === statusFilter),
    )
    .sort((a, b) => a.at.localeCompare(b.at));

  // Yesterday's authoritative register row (scheduled-aware counts from
  // /month-register — the same source as the archive and trend chart).
  const [yesterdayDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d;
  });
  const yesterdayKey = todayKey(yesterdayDate);
  const yesterdayQuery = useQuery({
    queryKey: ["attendance", "yesterday-summary", yesterdayKey],
    queryFn: async () => {
      const res = await api.get("/barber-presence/month-register", {
        params: {
          year: yesterdayDate.getFullYear(),
          month: yesterdayDate.getMonth() + 1,
        },
      });
      const days = Array.isArray(res.data?.days) ? res.data.days : [];
      return (
        days.find((d: { date: string }) => d.date === yesterdayKey) ?? null
      );
    },
    retry: 1,
  });
  const yesterday = yesterdayQuery.data as
    | {
        scheduled?: number;
        present?: number;
        late?: number;
        absent?: number;
        leave?: number;
      }
    | null
    | undefined;
  const yesterdayLabel = yesterdayDate.toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div
      className="space-y-4"
      id="attendance-panel-today"
      role="tabpanel"
      aria-labelledby="attendance-tab-today"
    >
      <p className="text-xs font-semibold text-content-secondary">{t("attendance.todayViewHint")}</p>

      {yesterday && (
        <section
          aria-label={t("attendance.yesterdaySummary")}
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-2xl border border-line bg-raised px-4 py-3 shadow-sm"
        >
          <h3 className="flex items-center gap-2 text-xs font-black text-content">
            <CalendarDays size={14} className="text-accent" />
            {t("attendance.yesterdaySummary")} · {yesterdayLabel}
          </h3>
          {[
            { label: t("attendance.registerScheduled"), value: yesterday.scheduled ?? 0 },
            { label: t("attendance.registerPresent"), value: yesterday.present ?? 0 },
            { label: t("attendance.kpiLate"), value: yesterday.late ?? 0 },
            { label: t("attendance.registerAbsent"), value: yesterday.absent ?? 0 },
            { label: t("attendance.onLeaveToday"), value: yesterday.leave ?? 0 },
          ].map((s) => (
            <span key={s.label} className="text-[11px] font-bold text-content-secondary">
              {s.label}:{" "}
              <span className="tabular-nums text-content">{s.value}</span>
            </span>
          ))}
        </section>
      )}

      {/* No KPI row here: the page header already carries present/late/hours/
          rate. Duplicating them per-tab disagreed with the header numbers. */}
      {shouldShowAbsence && (
        <section
          aria-label={t("attendance.absenceListTitle")}
          className="overflow-hidden rounded-2xl border border-line bg-raised shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 bg-sunken/40 px-4 py-3 sm:px-5">
            <h3 className="flex items-center gap-2 text-xs font-black text-content">
              <UserX size={14} className="text-danger" /> {t("attendance.absenceListTitle")}
            </h3>
            <p className="text-[11px] font-bold text-content-secondary">
              {absence?.day_open
                ? t("attendance.absentUntilClose", { time: closeTimeLabel(absence.closes_at) })
                : t("attendance.dayEndedAbsent")}
            </p>
          </div>
          <div className="divide-y divide-border">
            {pendingRows.map((row) => (
              <div key={`p-${String(row.employee_id)}`} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <EmployeeAvatar name={row.employee_name} size="xs" shape="circle" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-content">{row.employee_name}</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-line bg-sunken px-2 py-0.5 text-[11px] font-bold text-content-secondary">
                  <Hourglass size={10} /> {t("attendance.notRecordedYet")}
                </span>
              </div>
            ))}
            {absentRows.map((row) => (
              <div key={`a-${String(row.employee_id)}`} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <EmployeeAvatar name={row.employee_name} size="xs" shape="circle" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-black text-danger">{row.employee_name}</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-danger/25 bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">
                  <UserX size={10} /> {t("attendance.absentToday")}
                </span>
              </div>
            ))}
            {leaveRows.map((row) => (
              <div key={`l-${String(row.employee_id)}`} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <EmployeeAvatar name={row.employee_name} size="xs" shape="circle" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-content">{row.employee_name}</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-info/25 bg-info-soft px-2 py-0.5 text-[11px] font-bold text-info">
                  <Plane size={10} /> {t("attendance.onLeaveToday")}
                </span>
              </div>
            ))}
          </div>
          {absentRows.length === 0 && pendingRows.length > 0 && (
            <div className="flex items-center gap-2 border-t border-line/60 bg-sunken/30 px-4 py-2.5 text-[11px] font-bold text-content-secondary sm:px-5">
              <CheckCircle2 size={11} className="text-success" /> {t("attendance.pendingHint")}
            </div>
          )}
        </section>
      )}

      {timelineEvents.length > 0 && (
        <section
          aria-label={t("attendance.timelineTitle")}
          className="rounded-2xl border border-line bg-raised shadow-sm"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
            <h3 className="flex items-center gap-2 text-sm font-black text-content">
              <Activity size={16} className="text-accent" /> {t("attendance.timelineTitle")}
            </h3>
            <span className="rounded-full bg-muted/30 px-2.5 py-1 text-xs font-bold tabular-nums text-content-secondary">
              {timelineEvents.length}
            </span>
          </div>
          <div className="max-h-64 overflow-y-auto px-4 py-3 sm:px-5">
            <ol className="space-y-2.5">
              {timelineEvents.map((e) => (
                <li key={e.key} className="flex items-center gap-3 text-xs">
                  <span className="w-14 shrink-0 font-bold tabular-nums text-content-secondary">
                    {salonTime(e.at)}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-raised",
                      statusDotClass(e.status),
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate font-bold text-content">
                    {e.employeeName}
                  </span>
                  <span className="shrink-0 font-semibold text-content-secondary">
                    {statusLabel(e.status, t)}
                    {e.isLate ? ` · ${t("attendance.kpiLate")}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      <div className="rounded-2xl border border-line bg-raised shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <h3 className="text-sm font-black text-content">{t("attendance.tabToday")}</h3>
          <span className="rounded-full bg-muted/30 px-2.5 py-1 text-xs font-bold text-content-secondary tabular-nums">
            {listedTodayRecords.length}
          </span>
        </div>
        <div
          className="flex flex-wrap gap-1.5 border-b border-line/60 px-4 py-2.5 sm:px-5"
          role="group"
          aria-label={t("attendance.colStatus")}
        >
          {filterChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              aria-pressed={statusFilter === chip.id}
              onClick={() => setStatusFilter(chip.id)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors",
                statusFilter === chip.id
                  ? "border-accent bg-accent text-primary-foreground"
                  : "border-line bg-sunken text-content-secondary hover:text-content",
              )}
            >
              {chip.label}
            </button>
          ))}
        </div>
        {todayRecords.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/20 text-content-secondary">
              <UserCheck size={24} />
            </div>
            <p className="mt-4 text-sm font-black text-content">{t("attendance.noDataToday")}</p>
            <p className="mt-1 max-w-sm text-xs font-medium text-content-secondary">
              {t("attendance.noDataTodayHint")}
            </p>
          </div>
        ) : listedTodayRecords.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm font-bold text-content-secondary">
            {t("attendance.noRecordsForFilter")}
          </div>
        ) : (
          <div className="divide-y divide-border">
            {listedTodayRecords.map((rec) => {
              const id = rec.employee_id ?? rec.id;
              const lateMinutes = Number(rec.stats?.lateMinutes || 0);
              const isLate = Boolean(rec.is_late) || lateMinutes > 0;
              const rowLogs = (rec.all_logs ?? []) as Array<{
                id?: string | number;
                created_at?: string;
              }>;
              const sortedLogs = [...rowLogs].sort((a, b) =>
                String(a.created_at || "").localeCompare(
                  String(b.created_at || ""),
                ),
              );
              const lastLog = sortedLogs[sortedLogs.length - 1];
              return (
                <div
                  key={String(id)}
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <EmployeeAvatar
                      name={rec.employee_name || rec.full_name || "—"}
                      imageUrl={(rec.profile_photo as string | undefined) ?? (rec.employee_photo as string | undefined) ?? undefined}
                      size="sm"
                      shape="circle"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-content">
                        {rec.employee_name || rec.full_name || "—"}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold",
                            statusBadgeClass(rec.status),
                          )}
                        >
                          {statusLabel(rec.status, t)}
                        </span>
                        {isLate && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-warning-line bg-warning-bg px-2 py-0.5 text-[11px] font-bold text-warning">
                            <AlertCircle size={11} />
                            {t("attendance.statusLate", { minutes: lateMinutes || "—" })}
                          </span>
                        )}
                        {rec.status === "break" && (
                          <Badge variant="outline" className="h-5 gap-1 border-warning-line bg-warning-bg px-2 text-[11px] font-bold text-warning">
                            <Coffee size={10} /> {t("attendance.statusBreak")}
                          </Badge>
                        )}
                      </div>
                      {rec.late_reason ? (
                        <p className="mt-1 truncate text-[11px] font-medium text-content-secondary" title={String(rec.late_reason)}>
                          {t("attendance.lateReason")}: {String(rec.late_reason)}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <div className="text-start sm:text-end">
                      <p className="text-xs font-bold text-content tabular-nums">
                        {salonTime(rec.created_at)}
                      </p>
                      <p className="text-[11px] font-semibold text-content-secondary">
                        {Number(rec.stats?.totalHours || 0).toFixed(1)} {t("attendance.hours")}
                      </p>
                    </div>
                    {canCorrect && lastLog?.id != null && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 w-9 rounded-xl p-0"
                        onClick={() =>
                          setCorrectingLog(
                            lastLog as unknown as AttendanceRecord,
                          )
                        }
                        aria-label={t("attendance.correctPunch")}
                        title={t("attendance.correctPunch")}
                      >
                        <Pencil size={14} />
                      </Button>
                    )}
                    {onOpenEmployeeFile && id != null && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 rounded-xl text-xs font-bold"
                        onClick={() => onOpenEmployeeFile(id)}
                      >
                        {t("attendance.openFile")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <PunchCorrectionDialogs
        correctingLog={correctingLog}
        removingLog={removingLog}
        onCorrectingChange={setCorrectingLog}
        onRemovingChange={setRemovingLog}
        onCorrected={onCorrected}
        t={t}
      />
    </div>
  );
}

function closeTimeLabel(closesAt: string | null) {
  return salonTime(closesAt);
}
