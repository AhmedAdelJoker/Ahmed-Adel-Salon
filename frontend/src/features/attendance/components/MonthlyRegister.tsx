import { useEffect, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSpreadsheet,
  Hourglass,
  Plane,
  Printer,
  UserX,
  Wallet,
  XCircle,
} from "lucide-react";
import api from "@/services/api";
import { toast } from "react-hot-toast";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { PremiumCard, StatCard } from "@/components/shared/PremiumUI";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";
import { formatEmployeeMoney } from "@/features/hr/utils/helpers";
import type { TranslateFn } from "@/features/attendance/utils/attendance";

interface RegisterRow {
  employee_id: number;
  employee_name: string;
  state: "present" | "late" | "absent" | "leave";
  in_time: string | null;
  out_time: string | null;
  late_minutes: number;
  penalty_amount: number;
}
interface RegisterDay {
  date: string;
  weekday: number;
  closed: boolean;
  future: boolean;
  scheduled: number;
  present: number;
  absent: number;
  late: number;
  leave: number;
  penalty_amount: number;
  rows: RegisterRow[];
}
interface RegisterData {
  year: number;
  month: number;
  generated_at: string;
  days: RegisterDay[];
  totals: { present: number; absent: number; late: number; leave: number; penalty_amount: number };
}

export default function MonthlyRegister({
  t,
  locale,
  language,
}: {
  t: TranslateFn;
  locale: string;
  language?: string;
}) {
  const now = new Date();
  const [month, setMonth] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [data, setData] = useState<RegisterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get("/barber-presence/month-register", { params: { year: month.y, month: month.m } })
      .then((res) => {
        if (!cancelled) setData(res.data as RegisterData);
      })
      .catch(() => {
        if (!cancelled) {
          setData(null);
          setError(t("attendance.archivePenaltiesEmpty", { defaultValue: "" }) || "تعذر تحميل السجل");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [month.y, month.m, t]);

  const shiftMonth = (delta: number) => {
    setOpenDay(null);
    setMonth((prev) => {
      const d = new Date(prev.y, prev.m - 1 + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() + 1 };
    });
  };
  const isCurrentMonth = month.y === now.getFullYear() && month.m === now.getMonth() + 1;
  const monthLabel = new Intl.DateTimeFormat(locale || "ar-EG", { month: "long", year: "numeric" }).format(new Date(month.y, month.m - 1, 1));
  const totals = data?.totals ?? { present: 0, absent: 0, late: 0, leave: 0, penalty_amount: 0 };

  // ── Export helpers (CSV + print) for the currently shown month ─────────────
  const stateLabels: Record<string, string> = {
    present: t("attendance.registerPresent"),
    late: t("attendance.registerLate"),
    absent: t("attendance.registerAbsent"),
    leave: t("attendance.onLeaveToday"),
  };
  const escapeCell = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const exportRows = () => {
    if (!data) return [];
    const out: Array<Record<string, string | number>> = [];
    for (const day of data.days) {
      if (day.future) continue;
      for (const row of day.rows) {
        out.push({
          date: day.date,
          employee: row.employee_name,
          status: stateLabels[row.state] ?? row.state,
          in: row.in_time ? new Intl.DateTimeFormat(locale || "ar-EG", { hour: "2-digit", minute: "2-digit" }).format(new Date(row.in_time)) : "",
          out: row.out_time ? new Intl.DateTimeFormat(locale || "ar-EG", { hour: "2-digit", minute: "2-digit" }).format(new Date(row.out_time)) : "",
          late_minutes: row.late_minutes,
          penalty: row.penalty_amount,
        });
      }
    }
    return out;
  };
  const handleExportCsv = () => {
    const rows = exportRows();
    if (!rows.length) {
      toast.error(t("attendance.archivePenaltiesEmpty"));
      return;
    }
    const header = [
      t("attendance.registerColDate"),
      t("attendance.registerColEmployee"),
      t("attendance.registerColStatus"),
      t("attendance.registerColIn"),
      t("attendance.registerColOut"),
      t("attendance.registerLateMinutes"),
      t("attendance.registerColPenalty"),
    ].join(",");
    const lines = [
      header,
      ...rows.map((r) =>
        [r.date, r.employee, r.status, r.in, r.out, r.late_minutes, Number(r.penalty).toFixed(2)]
          .map(escapeCell)
          .join(","),
      ),
    ];
    const csv = "﻿" + lines.join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance_register_${month.y}-${String(month.m).padStart(2, "0")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t("attendance.registerExportCsvDone"));
  };
  const handlePrint = () => {
    const rows = exportRows();
    const direction = locale.startsWith("ar") ? "rtl" : "ltr";
    const title = `${t("attendance.registerTitle")} — ${monthLabel}`;
    const escapeHtml = (v: unknown) =>
      String(v ?? "—").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const tbody = rows
      .map((r) => `<tr><td>${escapeHtml(r.date)}</td><td>${escapeHtml(r.employee)}</td><td>${escapeHtml(r.status)}</td><td>${escapeHtml(r.in) || "—"}</td><td>${escapeHtml(r.out) || "—"}</td><td>${escapeHtml(r.late_minutes)}</td><td>${escapeHtml(Number(r.penalty).toFixed(2))}</td></tr>`)
      .join("");
    const summary = `${t("attendance.registerTotalsPresent")}: ${totals.present} · ${t("attendance.registerTotalsAbsent")}: ${totals.absent} · ${t("attendance.registerTotalsLate")}: ${totals.late} · ${t("attendance.registerTotalsPenalty")}: ${totals.penalty_amount.toFixed(2)}`;
    const html = `<!DOCTYPE html><html lang="${locale.startsWith("ar") ? "ar" : "en"}" dir="${direction}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>@page{margin:12mm}body{font-family:"Cairo","Segoe UI",Tahoma,Arial,sans-serif;color:#18181b;padding:16px;font-size:12px}h1{font-size:17px;margin:0 0 4px}p{color:#52525b;font-size:11px;margin:0 0 12px;border-bottom:2px solid #18181b;padding-bottom:8px}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #e4e4e7;padding:5px 8px;text-align:start}th{background:#f4f4f5;font-size:10px;text-transform:uppercase;letter-spacing:.12em}tr:nth-child(even){background:#fafafa}</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(summary)}</p><table><thead><tr><th>${escapeHtml(t("attendance.registerColDate"))}</th><th>${escapeHtml(t("attendance.registerColEmployee"))}</th><th>${escapeHtml(t("attendance.registerColStatus"))}</th><th>${escapeHtml(t("attendance.registerColIn"))}</th><th>${escapeHtml(t("attendance.registerColOut"))}</th><th>${escapeHtml(t("attendance.registerLateMinutes"))}</th><th>${escapeHtml(t("attendance.registerColPenalty"))}</th></tr></thead><tbody>${tbody}</tbody></table></body></html>`;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.left = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "none";
    document.body.appendChild(iframe);
    try {
      const d = iframe.contentWindow?.document;
      if (!d) throw new Error("iframe unavailable");
      d.open();
      d.write(html);
      d.close();
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => iframe.remove(), 2000);
    } catch {
      iframe.remove();
    }
  };

  return (
    <div className="space-y-4">
      {/* Month navigator */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-raised p-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            <CalendarDays size={20} />
          </div>
          <div>
            <h3 className="text-sm font-black text-content">{t("attendance.registerMonthlyTitle")}</h3>
            <p className="text-[10px] font-bold text-content-secondary">{t("attendance.registerSubtitle")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => shiftMonth(-1)} aria-label={t("attendance.registerPrevMonth")} className="h-10 w-10 rounded-xl border border-line bg-sunken text-content-secondary transition-colors hover:text-content">
            <ChevronRight size={18} className="mx-auto rtl:rotate-180" />
          </button>
          <div className="min-w-[130px] text-center">
            <p className="text-sm font-black capitalize text-content">{monthLabel}</p>
            {isCurrentMonth && (
              <button type="button" className="text-[9px] font-black text-primary hover:underline" onClick={() => setMonth({ y: now.getFullYear(), m: now.getMonth() + 1 })}>
                {t("attendance.registerToday")}
              </button>
            )}
          </div>
          <button type="button" onClick={() => shiftMonth(1)} aria-label={t("attendance.registerNextMonth")} className="h-10 w-10 rounded-xl border border-line bg-sunken text-content-secondary transition-colors hover:text-content">
            <ChevronLeft size={18} className="mx-auto rtl:rotate-180" />
          </button>
          <button type="button" onClick={handleExportCsv} className="flex h-10 items-center gap-1.5 rounded-xl border border-line bg-sunken px-3 text-[10px] font-black text-content-secondary transition-colors hover:text-content" aria-label={t("attendance.registerExportCsv")}>
            <FileSpreadsheet size={14} /> {t("attendance.registerExportCsv")}
          </button>
          <button type="button" onClick={handlePrint} className="flex h-10 items-center gap-1.5 rounded-xl border border-line bg-sunken px-3 text-[10px] font-black text-content-secondary transition-colors hover:text-content" aria-label={t("attendance.registerExportPdf")}>
            <Printer size={14} /> {t("attendance.registerExportPdf")}
          </button>
        </div>
      </div>

      {/* Month totals */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label={t("attendance.registerTotalsPresent")} value={totals.present} icon={CheckCircle2} variant="success" />
        <StatCard label={t("attendance.registerTotalsAbsent")} value={totals.absent} icon={UserX} variant="danger" />
        <StatCard label={t("attendance.registerTotalsLate")} value={totals.late} icon={Hourglass} variant="warning" />
        <StatCard label={t("attendance.registerTotalsPenalty")} value={formatEmployeeMoney(totals.penalty_amount, locale, language)} icon={Wallet} variant="primary" />
      </div>

      {/* Days */}
      {loading ? (
        <PremiumCard className="flex items-center justify-center rounded-2xl border border-line bg-raised py-14">
          <div className="h-6 w-6 animate-pulse rounded-full bg-primary/20" />
        </PremiumCard>
      ) : error ? (
        <PremiumCard className="rounded-2xl border border-line bg-raised p-6 text-center text-xs font-bold text-content-secondary">
          {error}
        </PremiumCard>
      ) : (data?.days.length ?? 0) === 0 ? (
        <PremiumCard className="rounded-2xl border border-line bg-raised py-14 text-center text-xs font-bold text-content-secondary">
          {t("attendance.archivePenaltiesEmpty")}
        </PremiumCard>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-raised shadow-sm">
          {data!.days.map((day) => {
            const isToday = day.date === new Date().toISOString().split("T")[0];
            const isOpen = openDay === day.date;
            const weekday = new Intl.DateTimeFormat(locale || "ar-EG", { weekday: "long" }).format(new Date(day.date + "T00:00:00"));
            const dayNum = Number(day.date.slice(8, 10));
            const dim = day.closed || day.future;
            return (
              <div key={day.date} className={cn("border-b border-line/50 last:border-0", isToday && "bg-primary-soft/30")}>
                <button
                  type="button"
                  onClick={() => setOpenDay(isOpen ? null : day.date)}
                  aria-expanded={isOpen}
                  className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-sunken/50"
                >
                  <div className={cn("flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl border", dim ? "border-line bg-sunken text-content-secondary" : "border-primary/20 bg-primary-soft text-primary")}>
                    <span className="text-[8px] font-black uppercase leading-none opacity-70">{weekday.slice(0, 3)}</span>
                    <span className="text-sm font-black leading-none tabular-nums">{dayNum}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[11px] font-black text-content">
                        {new Intl.DateTimeFormat(locale || "ar-EG", { day: "numeric", month: "short" }).format(new Date(day.date + "T00:00:00"))}
                        {isToday && <span className="ms-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[8px] font-black text-primary-foreground">{t("attendance.registerToday")}</span>}
                      </p>
                      {day.closed && <Badge variant="outline" className="h-5 rounded-full border-line px-2 text-[9px] font-black text-content-secondary">{t("attendance.registerClosedDay")}</Badge>}
                      {day.future && <Badge variant="outline" className="h-5 rounded-full border-line px-2 text-[9px] font-black text-content-secondary">{t("attendance.registerFutureDay")}</Badge>}
                    </div>
                    {!dim && (
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-bold text-content-secondary">
                        <span className="inline-flex items-center gap-1"><CheckCircle2 size={11} className="text-success" />{day.present} {t("attendance.registerPresent")}</span>
                        <span className="inline-flex items-center gap-1"><UserX size={11} className="text-danger" />{day.absent} {t("attendance.registerAbsent")}</span>
                        {day.late > 0 && <span className="inline-flex items-center gap-1"><Hourglass size={11} className="text-warning" />{day.late} {t("attendance.registerLate")}</span>}
                        {day.leave > 0 && <span className="inline-flex items-center gap-1"><Plane size={11} className="text-info" />{day.leave} {t("attendance.onLeaveToday")}</span>}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {day.penalty_amount > 0 && (
                      <span className="hidden tabular-nums text-[10px] font-black text-danger sm:block">
                        -{formatEmployeeMoney(day.penalty_amount, locale, language)}
                      </span>
                    )}
                    {!dim && (isOpen ? <ChevronUp size={16} className="text-content-secondary" /> : <ChevronDown size={16} className="text-content-secondary" />)}
                  </div>
                </button>

                {isOpen && !dim && (
                  <div className="border-t border-line/60 bg-sunken/30 px-3 pb-3 pt-2">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <p className="text-[10px] font-black text-content-secondary">{t("attendance.registerDayDetail", { date: new Intl.DateTimeFormat(locale || "ar-EG", { day: "numeric", month: "long", year: "numeric" }).format(new Date(day.date + "T00:00:00")) })}</p>
                      <p className="text-[10px] font-bold tabular-nums text-content-secondary">{day.scheduled} {t("attendance.registerScheduled")}</p>
                    </div>
                    <div className="overflow-hidden rounded-xl border border-line">
                      {day.rows.length === 0 ? (
                        <p className="p-3 text-center text-[10px] font-bold text-content-secondary">{t("attendance.archivePenaltiesEmpty")}</p>
                      ) : (
                        <table className="min-w-full text-[11px]">
                          <thead>
                            <tr className="border-b border-line bg-raised text-[9px] font-black uppercase tracking-wider text-content-secondary">
                              <th className="px-2 py-1.5 text-start">{t("attendance.registerColEmployee")}</th>
                              <th className="px-2 py-1.5 text-start">{t("attendance.registerColStatus")}</th>
                              <th className="px-2 py-1.5 text-start">{t("attendance.registerColIn")}</th>
                              <th className="px-2 py-1.5 text-start">{t("attendance.registerColOut")}</th>
                              <th className="px-2 py-1.5 text-start">{t("attendance.registerColPenalty")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {day.rows.map((row) => {
                              const ok = row.state === "present";
                              const late = row.state === "late";
                              const absent = row.state === "absent";
                              const leave = row.state === "leave";
                              const timeFmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale || "ar-EG", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "—");
                              return (
                                <tr key={row.employee_id} className="border-b border-line/40 bg-raised last:border-0">
                                  <td className="px-2 py-1.5">
                                    <div className="flex items-center gap-2">
                                      <EmployeeAvatar name={row.employee_name} size="xs" shape="circle" />
                                      <span className="truncate font-bold text-content">{row.employee_name}</span>
                                    </div>
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <span className={cn(
                                      "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-black",
                                      ok && "bg-success-soft text-success",
                                      late && "bg-warning-soft text-warning",
                                      absent && "bg-danger-soft text-danger",
                                      leave && "bg-info-soft text-info",
                                    )}>
                                      {ok && <CheckCircle2 size={10} />}
                                      {late && <Hourglass size={10} />}
                                      {absent && <XCircle size={10} />}
                                      {leave && <Plane size={10} />}
                                      {ok && t("attendance.registerPresent")}
                                      {late && `${t("attendance.registerLate")}${row.late_minutes ? ` (+${row.late_minutes})` : ""}`}
                                      {absent && t("attendance.registerAbsent")}
                                      {leave && t("attendance.onLeaveToday")}
                                    </span>
                                  </td>
                                  <td className="px-2 py-1.5 tabular-nums text-content-secondary">{timeFmt(row.in_time)}</td>
                                  <td className="px-2 py-1.5 tabular-nums text-content-secondary">{timeFmt(row.out_time)}</td>
                                  <td className="px-2 py-1.5 tabular-nums">
                                    {row.penalty_amount > 0 ? (
                                      <span className="font-black text-danger">{formatEmployeeMoney(row.penalty_amount, locale, language)}</span>
                                    ) : (
                                      <span className="text-content-secondary">—</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
