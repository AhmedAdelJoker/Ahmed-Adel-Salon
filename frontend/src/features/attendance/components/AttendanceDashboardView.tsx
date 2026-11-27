import { AlertCircle, Clock, Coffee, UserCheck, UserX, Hourglass, Plane, CheckCircle2 } from "lucide-react";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AttendanceRecord } from "@/features/attendance/types";
import {
  formatTime,
  statusLabel,
  type TranslateFn,
} from "@/features/attendance/utils/attendance";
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
      return "border-emerald-500/20 bg-emerald-500/10 text-emerald-700";
    case "break":
      return "border-amber-500/20 bg-amber-500/10 text-amber-700";
    case "break_end":
      return "border-sky-500/20 bg-sky-500/10 text-sky-700";
    case "out":
      return "border-slate-500/20 bg-slate-500/10 text-slate-700";
    default:
      return "border-line bg-muted/20 text-content-secondary";
  }
}

export default function AttendanceDashboardView({
  todayRecords,
  t,
  locale,
  onOpenEmployeeFile,
  absence,
}: {
  todayRecords: AttendanceRecord[];
  t: TranslateFn;
  locale: string;
  onOpenEmployeeFile?: (id: string | number) => void;
  absence?: AbsenceTodayPayload | null;
}) {
  const present = todayRecords.filter(
    (r) => r.status === "in" || r.status === "break" || r.status === "break_end",
  ).length;
  const late = todayRecords.filter(
    (r) => Boolean(r.is_late) || Number(r.stats?.lateMinutes || 0) > 0,
  ).length;
  const completed = todayRecords.filter((r) => r.status === "out" || r.isComplete).length;
  const absentRows = (absence?.rows || []).filter((r) => r.state === "absent");
  const pendingRows = (absence?.rows || []).filter((r) => r.state === "pending");
  const leaveRows = (absence?.rows || []).filter((r) => r.state === "leave");
  const absenceAttention = absentRows.length + pendingRows.length;
  const shouldShowAbsence = absenceAttention > 0 || leaveRows.length > 0;

  return (
    <div
      className="space-y-4"
      id="attendance-panel-today"
      role="tabpanel"
      aria-labelledby="attendance-tab-today"
    >
      <p className="text-xs font-semibold text-content-secondary">{t("attendance.todayViewHint")}</p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: t("attendance.kpiPresent"), value: present, icon: UserCheck, cls: "text-primary bg-primary/10" },
          { label: t("attendance.kpiLate"), value: late, icon: AlertCircle, cls: "text-red-600 bg-red-500/10" },
          { label: t("attendance.kpiCompleted"), value: completed, icon: Clock, cls: "text-emerald-700 bg-emerald-500/10" },
          {
            label: t("attendance.kpiAbsent"),
            value: absenceAttention,
            icon: UserX,
            cls: absenceAttention > 0 ? "text-danger bg-danger-soft" : "text-content-secondary bg-sunken",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="flex items-center gap-3 rounded-2xl border border-line bg-raised p-4">
              <div className={cn("flex h-10 w-10 items-center justify-center rounded-xl", item.cls)}>
                <Icon size={18} />
              </div>
              <div>
                <p className="text-2xl font-black tabular-nums text-content">{item.value}</p>
                <p className="text-[10px] font-bold uppercase tracking-wide text-content-secondary">{item.label}</p>
              </div>
            </div>
          );
        })}
      </div>

      {shouldShowAbsence && (
        <section
          aria-label={t("attendance.absenceListTitle")}
          className="overflow-hidden rounded-2xl border border-line bg-raised shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 bg-sunken/40 px-4 py-3 sm:px-5">
            <h3 className="flex items-center gap-2 text-xs font-black text-content">
              <UserX size={14} className="text-danger" /> {t("attendance.absenceListTitle")}
            </h3>
            <p className="text-[10px] font-bold text-content-secondary">
              {absence?.day_open
                ? t("attendance.absentUntilClose", { time: closeTimeLabel(absence.closes_at, locale) })
                : t("attendance.dayEndedAbsent")}
            </p>
          </div>
          <div className="divide-y divide-border">
            {pendingRows.map((row) => (
              <div key={`p-${String(row.employee_id)}`} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <EmployeeAvatar name={row.employee_name} size="xs" shape="circle" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-content">{row.employee_name}</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-line bg-sunken px-2 py-0.5 text-[9px] font-black text-content-secondary">
                  <Hourglass size={10} /> {t("attendance.notRecordedYet")}
                </span>
              </div>
            ))}
            {absentRows.map((row) => (
              <div key={`a-${String(row.employee_id)}`} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <EmployeeAvatar name={row.employee_name} size="xs" shape="circle" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-black text-danger">{row.employee_name}</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-danger/25 bg-danger-soft px-2 py-0.5 text-[9px] font-black text-danger">
                  <UserX size={10} /> {t("attendance.absentToday")}
                </span>
              </div>
            ))}
            {leaveRows.map((row) => (
              <div key={`l-${String(row.employee_id)}`} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <EmployeeAvatar name={row.employee_name} size="xs" shape="circle" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-content">{row.employee_name}</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-info/25 bg-info-soft px-2 py-0.5 text-[9px] font-black text-info">
                  <Plane size={10} /> {t("attendance.onLeaveToday")}
                </span>
              </div>
            ))}
          </div>
          {absentRows.length === 0 && pendingRows.length > 0 && (
            <div className="flex items-center gap-2 border-t border-line/60 bg-sunken/30 px-4 py-2.5 text-[10px] font-bold text-content-secondary sm:px-5">
              <CheckCircle2 size={11} className="text-success" /> {t("attendance.pendingHint")}
            </div>
          )}
        </section>
      )}

      <div className="rounded-2xl border border-line bg-raised shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <h3 className="text-sm font-black text-content">{t("attendance.tabToday")}</h3>
          <span className="rounded-full bg-muted/30 px-2.5 py-1 text-xs font-bold text-content-secondary tabular-nums">
            {todayRecords.length}
          </span>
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
        ) : (
          <div className="divide-y divide-border">
            {todayRecords.map((rec) => {
              const id = rec.employee_id ?? rec.id;
              const lateMinutes = Number(rec.stats?.lateMinutes || 0);
              const isLate = Boolean(rec.is_late) || lateMinutes > 0;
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
                            "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-black",
                            statusBadgeClass(rec.status),
                          )}
                        >
                          {statusLabel(rec.status, t)}
                        </span>
                        {isLate && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-red-500/20 bg-red-500/10 px-2 py-0.5 text-[10px] font-black text-red-700">
                            <AlertCircle size={11} />
                            {t("attendance.statusLate", { minutes: lateMinutes || "—" })}
                          </span>
                        )}
                        {rec.status === "break" && (
                          <Badge variant="outline" className="h-5 gap-1 border-amber-500/20 bg-amber-500/10 px-2 text-[10px] font-black text-amber-700">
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
                        {formatTime(rec.created_at, locale)}
                      </p>
                      <p className="text-[10px] font-semibold text-content-secondary">
                        {Number(rec.stats?.totalHours || 0).toFixed(1)} {t("attendance.hours")}
                      </p>
                    </div>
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
    </div>
  );
}

function closeTimeLabel(closesAt: string | null, locale: string) {
  if (!closesAt) return "—";
  try {
    return new Intl.DateTimeFormat(locale || "ar-EG", { hour: "2-digit", minute: "2-digit" }).format(new Date(closesAt));
  } catch {
    return closesAt;
  }
}
