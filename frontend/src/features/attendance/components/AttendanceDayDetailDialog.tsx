import { useMemo } from "react";
import { Clock, Info } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn, formatNumber } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";
import { statusLabel } from "@/features/attendance/utils/attendance";
import type { AttendanceRecord, CalendarDay } from "@/features/attendance/types";
import type { TranslateFn } from "@/features/attendance/utils/attendance";
import type { EmployeeRecord } from "@/types/employee";

interface AttendanceDayDetailDialogProps {
  open: boolean;
  day: CalendarDay | null;
  employees: EmployeeRecord[];
  t: TranslateFn;
  onClose: () => void;
}

function formatTime(v: string | undefined, locale: string): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

function formatDuration(e?: string, x?: string): string {
  if (!e) return "—";
  const s = new Date(e).getTime();
  const ex = x ? new Date(x).getTime() : new Date(s).getTime();
  const ms = ex - s;
  if (ms < 0 || Number.isNaN(ms)) return "—";
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m`;
}

function lateMinutesOf(logs: AttendanceRecord[]): number {
  return logs.reduce((acc, l) => {
    const v = (l as any)?.late_minutes ?? l?.stats?.lateMinutes;
    return acc + (l.is_late ? Number(v ?? 0) || 1 : Number(v ?? 0));
  }, 0);
}

/** Day drill-down: per-employee entry/exit times, duration, lateness and
 *  absence state for one calendar day. Read-only, built from records the
 *  page already fetched. */
export function AttendanceDayDetailDialog({ open, day, employees, t, onClose }: AttendanceDayDetailDialogProps) {
  const locale = getIntlLocale("ar");
  const rows = useMemo(() => {
    if (!day) return [] as Array<{ emp: EmployeeRecord; logs: AttendanceRecord[] }>;
    const byEmp = new Map<string, AttendanceRecord[]>();
    (day.records || []).forEach((r) => {
      const id = String(r.employee_id ?? r.id ?? "");
      if (!id) return;
      byEmp.set(id, [...(byEmp.get(id) || []), r]);
    });
    const known = [...employees].sort((a, b) => String(a.full_name || "").localeCompare(String(b.full_name || "")));
    return known.map((emp) => ({ emp, logs: byEmp.get(String(emp.id)) || [] }));
  }, [day, employees]);

  if (!open || !day) return null;
  const entry = (logs: AttendanceRecord[]) => logs.find((l) => l.status === "in");
  const exit = (logs: AttendanceRecord[]) => logs.find((l) => l.status === "out");

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl rounded-[2rem] border-0 bg-card p-0 shadow-[0_60px_120px_-30px_rgba(0,0,0,0.3)]">
        <DialogHeader className="p-5 pb-3 border-b border-border/50 bg-gradient-to-br from-primary/10 to-card">
          <DialogTitle className="text-xl font-black">{t("attendance.dayDetailTitle", { date: day.date })}</DialogTitle>
          <DialogDescription className="text-sm font-bold text-muted">{t("attendance.dayDetailSubtitle")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2 px-5 py-3 border-b border-border/50 bg-soft/40">
          <Badge variant="outline" className="rounded-full text-[9px] font-black">
            {day.workingHours?.is_open === false ? t("attendance.dayOff") : t("attendance.dayDetailOpen")}
          </Badge>
          <Badge className="rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-black">
            {t("attendance.presentCount", { count: formatNumber(day.presentCount) })}
          </Badge>
          <Badge className="rounded-full bg-rose-100 text-rose-800 text-[9px] font-black">
            {t("attendance.lateCount", { count: formatNumber(day.lateCount) })}
          </Badge>
          <Badge className="rounded-full bg-rose-50 text-rose-700 text-[9px] font-black">
            {t("attendance.absentCount", { count: formatNumber(day.absentCount) })}
          </Badge>
        </div>
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-border/40">
          {rows.length === 0 ? (
            <div className="p-12 text-center">
              <Info className="mx-auto h-10 w-10 text-muted/30" />
              <p className="mt-3 text-sm font-black text-muted">{t("attendance.noLogs")}</p>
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
                  className={cn("p-3 sm:p-4 flex flex-col gap-2", present ? "bg-card" : "bg-muted/10 opacity-60")}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={cn(
                      "h-7 w-7 flex items-center justify-center rounded-lg text-white text-[10px] font-black",
                      present ? "bg-primary" : "bg-border",
                    )}>{String(emp.full_name).slice(0, 1).toUpperCase()}</span>
                    <span className="font-black text-main">{emp.full_name}</span>
                    {present ? (
                      <Badge variant="success" className="rounded-full text-[9px] font-black">{t("attendance.statusIn")}</Badge>
                    ) : (
                      <Badge variant="danger" className="rounded-full text-[9px] font-black">{t("attendance.absentNote")}</Badge>
                    )}
                    {late > 0 && (
                      <Badge variant="danger" className="rounded-full text-[9px] font-black">
                        {t("attendance.lateMinutes", { n: formatNumber(late) })}
                      </Badge>
                    )}
                    {breakMin > 0 && (
                      <Badge variant="outline" className="rounded-full text-[9px] font-black">
                        {t("attendance.breakMinutes", { n: formatNumber(breakMin) })}
                      </Badge>
                    )}
                  </div>
                  {present && (
                    <div className="space-y-1 rounded-xl border border-border bg-soft px-3 py-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 text-muted"><Clock size={11} /> {t("attendance.entryTime")}</span>
                        <span className="text-main font-black tabular-nums">{formatTime(e?.created_at, locale)}</span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 text-muted"><Clock size={11} /> {t("attendance.exitTime")}</span>
                        <span className="text-main font-black tabular-nums">{formatTime(x?.created_at, locale)}</span>
                      </div>
                      <div className="text-[10px] font-bold text-muted">
                        {t("attendance.duration", { text: formatDuration(e?.created_at, x?.created_at) })}
                        {logs.slice(0, 5).map((l) => ` · ${formatTime(l.created_at, locale)} ${statusLabel(l.status, t)}`).join(" / ")}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
        <div className="p-5 pt-4">
          <Button onClick={onClose} className="w-full h-10 rounded-xl font-black">{t("attendance.close")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
