import { useEffect, useMemo, useState } from "react";
import { Clock, Info, Pencil, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, formatNumber } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { salonTime } from "@/lib/format/salonTime";
import PunchCorrectionDialogs from "@/features/attendance/components/PunchCorrectionDialogs";
import { statusLabel } from "@/features/attendance/utils/attendance";
import type { AttendanceRecord, CalendarDay } from "@/features/attendance/types";
import type { TranslateFn } from "@/features/attendance/utils/attendance";
import type { EmployeeRecord } from "@/types/employee";

interface AttendanceDayDetailDialogProps {
  open: boolean;
  day: CalendarDay | null;
  employees: EmployeeRecord[];
  locale?: string;
  /** Management roles may correct/remove punches (backend enforces too). */
  canCorrect?: boolean;
  /** Fired after a successful correction so the page refetches. */
  onCorrected?: () => void;
  t: TranslateFn;
  onClose: () => void;
}

function formatTime(v: string | undefined, _locale: string): string {
  // Salon wall-clock time (24h), not the browser zone: API stamps are
  // naive UTC, so a local parse shifts them by the viewer's offset.
  return salonTime(v);
}

function formatDuration(e?: string, x?: string): string {
  if (!e || !x) return "—";
  const s = new Date(e).getTime();
  const ex = new Date(x).getTime();
  const ms = ex - s;
  if (ms < 0 || Number.isNaN(ms)) return "—";
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m`;
}

function lateMinutesOf(logs: AttendanceRecord[]): number {
  return Math.min(120, logs.reduce((acc, l) => {
    const v = (l as any)?.late_minutes ?? l?.stats?.lateMinutes;
    return acc + (l.is_late ? Number(v ?? 0) || 1 : Number(v ?? 0));
  }, 0));
}

/** Day drill-down: per-employee entry/exit times, duration, lateness and
 *  absence state for one calendar day, built from records the page already
 *  fetched. Management can correct/remove individual punches from here —
 *  the backend re-validates the day sequence and heals linked penalties. */
export function AttendanceDayDetailDialog({ open, day, employees, locale: localeProp, canCorrect, onCorrected, t, onClose }: AttendanceDayDetailDialogProps) {
  // Was hardcoded to Arabic regardless of the UI language.
  const locale = localeProp ?? getIntlLocale("ar");
  const rows = useMemo(() => {
    if (!day) return [] as Array<{ emp: EmployeeRecord; logs: AttendanceRecord[] }>;
    const byEmp = new Map<string, AttendanceRecord[]>();
    (day.records || []).forEach((r) => {
      const id = String(r.employee_id ?? r.id ?? "");
      if (!id) return;
      byEmp.set(id, [...(byEmp.get(id) || []), r]);
    });
    const known = [...employees].sort((a, b) => String(a.full_name || "").localeCompare(String(b.full_name || "")));
    // Chronological per employee: entry/exit and the per-punch list below
    // must read in the order the punches happened (history arrives desc).
    return known.map((emp) => ({
      emp,
      logs: [...(byEmp.get(String(emp.id)) || [])].sort(
        (a, b) =>
          new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
      ),
    }));
  }, [day, employees]);

  const [correctingLog, setCorrectingLog] = useState<AttendanceRecord | null>(null);
  const [removingLog, setRemovingLog] = useState<AttendanceRecord | null>(null);

  // Drawer enter animation + Escape-to-close + body scroll lock. Escape
  // defers to the correction/remove dialogs when they are open on top.
  const [drawerShown, setDrawerShown] = useState(false);
  useEffect(() => {
    if (!open) {
      setDrawerShown(false);
      return;
    }
    const raf = requestAnimationFrame(() => setDrawerShown(true));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !correctingLog && !removingLog) onClose();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, correctingLog, removingLog, onClose]);

  if (!open || !day) return null;
  const entry = (logs: AttendanceRecord[]) => logs.find((l) => l.status === "in");
  const exit = (logs: AttendanceRecord[]) => logs.find((l) => l.status === "out");

  return (
    <>
    {/* Day detail as a slide-over drawer (inline-end side, direction-aware):
        corrections happen in dialogs layered above it. */}
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label={t("attendance.close")}
        onClick={onClose}
        className={cn(
          "absolute inset-0 bg-black/50 transition-opacity duration-300 motion-reduce:transition-none",
          drawerShown ? "opacity-100" : "opacity-0",
        )}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t("attendance.dayDetailTitle", { date: day.date })}
        className={cn(
          "absolute inset-y-0 end-0 flex w-full max-w-3xl flex-col bg-raised shadow-2xl transition-transform duration-300 ease-out motion-reduce:transition-none",
          drawerShown ? "translate-x-0" : "translate-x-full rtl:-translate-x-full",
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line/50 bg-gradient-to-br from-accent/10 to-card p-5 pb-3">
          <div>
            <h2 className="text-xl font-black text-content">{t("attendance.dayDetailTitle", { date: day.date })}</h2>
            <p className="text-sm font-bold text-content-secondary">{t("attendance.dayDetailSubtitle")}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label={t("attendance.close")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line text-content-secondary transition-colors hover:text-content"
          >
            <X size={16} />
          </button>
        </div>
        <div className="flex flex-wrap gap-2 px-5 py-3 border-b border-line/50 bg-sunken/40">
          <Badge variant="outline" className="rounded-full text-[11px] font-bold">
            {day.workingHours?.is_open === false ? t("attendance.dayOff") : t("attendance.dayDetailOpen")}
          </Badge>
          <Badge className="rounded-full border-success-line bg-success-bg text-[11px] font-bold text-success">
            {t("attendance.presentCount", { count: formatNumber(day.presentCount) })}
          </Badge>
          <Badge className="rounded-full border-warning-line bg-warning-bg text-[11px] font-bold text-warning">
            {t("attendance.lateCount", { count: formatNumber(day.lateCount) })}
          </Badge>
          <Badge className="rounded-full border-danger-line bg-danger-bg text-[11px] font-bold text-danger">
            {t("attendance.absentCount", { count: formatNumber(day.absentCount) })}
          </Badge>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-border/40">
          {rows.length === 0 ? (
            <div className="p-12 text-center">
              <Info className="mx-auto h-10 w-10 text-content-secondary/30" />
              <p className="mt-3 text-sm font-black text-content-secondary">{t("attendance.noLogs")}</p>
            </div>
          ) : (
            rows.map(({ emp, logs }, i) => {
              const present = logs.length > 0;
              const e = entry(logs);
              const x = exit(logs);
              const late = lateMinutesOf(logs);
              const breakMin = Number((logs[0] as any)?.stats?.breakMinutes ?? 0) || 0;
              return (
                <div
                  key={emp.id}
                  className={cn("p-3 sm:p-4 flex flex-col gap-2", present ? "bg-raised" : "bg-muted/10 opacity-60")}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-bold",
                      present
                        ? "bg-accent text-white"
                        : "border border-line bg-sunken text-content-secondary",
                    )}>{String(emp.full_name).slice(0, 1).toUpperCase()}</span>
                    <span className="font-black text-content">{emp.full_name}</span>
                    {present ? (
                      <Badge variant="success" className="rounded-full text-[11px] font-bold">{t("attendance.statusIn")}</Badge>
                    ) : (
                      <Badge variant="danger" className="rounded-full text-[11px] font-bold">{t("attendance.absentNote")}</Badge>
                    )}
                    {late > 0 && (
                      <Badge variant="danger" className="rounded-full text-[11px] font-bold">
                        {t("attendance.lateMinutes", { n: formatNumber(late) })}
                      </Badge>
                    )}
                    {breakMin > 0 && (
                      <Badge variant="outline" className="rounded-full text-[11px] font-bold">
                        {t("attendance.breakMinutes", { n: formatNumber(breakMin) })}
                      </Badge>
                    )}
                  </div>
                  {present && (
                    <div className="space-y-1 rounded-xl border border-line bg-sunken px-3 py-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 text-content-secondary"><Clock size={11} /> {t("attendance.entryTime")}</span>
                        <span className="text-content font-black tabular-nums">{formatTime(e?.created_at, locale)}</span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 text-content-secondary"><Clock size={11} /> {t("attendance.exitTime")}</span>
                        <span className="text-content font-black tabular-nums">{formatTime(x?.created_at, locale)}</span>
                      </div>
                      <div className="text-[11px] font-bold text-content-secondary">
                        {t("attendance.duration", { text: formatDuration(e?.created_at, x?.created_at) })}
                      </div>
                      <div className="mt-2 space-y-1">
                        {logs.map((l) => (
                          <div
                            key={String(l.id)}
                            className="flex items-center justify-between gap-2 text-[11px] font-bold text-content-secondary"
                          >
                            <span className="tabular-nums">
                              {formatTime(l.created_at, locale)} · {statusLabel(l.status, t)}
                              {l.is_late
                                ? ` · ${t("attendance.statusLate", { minutes: (l as any).late_minutes ?? "—" })}`
                                : ""}
                            </span>
                            {canCorrect && l.id != null && (
                              <span className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setCorrectingLog(l)}
                                  aria-label={t("attendance.correctPunch")}
                                  title={t("attendance.correctPunch")}
                                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-content-secondary transition-colors hover:border-accent hover:text-accent"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRemovingLog(l)}
                                  aria-label={t("attendance.removePunch")}
                                  title={t("attendance.removePunch")}
                                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-content-secondary transition-colors hover:border-danger-line hover:text-danger"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>

    <PunchCorrectionDialogs
      correctingLog={correctingLog}
      removingLog={removingLog}
      onCorrectingChange={setCorrectingLog}
      onRemovingChange={setRemovingLog}
      onCorrected={onCorrected}
      t={t}
    />
    </>
  );
}
