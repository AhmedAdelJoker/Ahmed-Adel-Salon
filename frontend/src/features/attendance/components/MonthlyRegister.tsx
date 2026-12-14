import { useEffect, useMemo, useState } from "react";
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
import { AttendanceViewSkeleton } from "@/features/attendance/components/AttendanceLoading";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";
import { buildA4Sheet, printA4Document } from "@/lib/print/a4";
import { formatEmployeeMoney } from "@/features/hr/utils/helpers";
import { todayKey, type TranslateFn } from "@/features/attendance/utils/attendance";
import { salonTime } from "@/lib/format/salonTime";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";

/** The rules the register sheet adds on top of the shared A4 document. */
const REGISTER_SHEET_CSS = `
@page { margin: 12mm; }
body { padding: 16px; font-size: 12px; }
h1 { font-size: 17px; margin: 0 0 4px; }
table { font-size: 12px; }
th, td { padding: 5px 8px; }
th { font-size: 10px; }
tr:nth-child(even) { background: #fafafa; }
`;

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
  /** True when the month is locked (past month or an explicit closure) —
   *  its penalties are frozen, so the screen hides them (exports keep them). */
  month_locked?: boolean;
  /** First salon day attendance was ever recorded — navigator lower bound. */
  earliest_date?: string | null;
  days: RegisterDay[];
  totals: { present: number; absent: number; late: number; leave: number; penalty_amount: number };
}

/**
 * One day's roster, paginated. A day can hold the whole team, and the drawer
 * must follow the same 30-row screen policy as every other table.
 */
function DayDetailTable({
  rows,
  t,
  locale,
  language,
  showPenalty = true,
}: {
  rows: RegisterRow[];
  t: TranslateFn;
  locale: string;
  language?: string;
  showPenalty?: boolean;
}) {
  const { pageRows, page, setPage, total } = usePagedRows(rows, TABLE_PAGE_SIZE);

  if (rows.length === 0) {
    return <p className="p-3 text-center text-[11px] font-bold text-content-secondary">{t("attendance.archivePenaltiesEmpty")}</p>;
  }

  const timeFmt = (iso: string | null) => (iso ? salonTime(iso) : "—");

  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <table className="min-w-full text-[11px]">
        <thead>
          <tr className="border-b border-line bg-raised text-[11px] font-bold text-content-secondary">
            <th className="px-2 py-1.5 text-start">{t("attendance.registerColEmployee")}</th>
            <th className="px-2 py-1.5 text-start">{t("attendance.registerColStatus")}</th>
            <th className="px-2 py-1.5 text-start">{t("attendance.registerColIn")}</th>
            <th className="px-2 py-1.5 text-start">{t("attendance.registerColOut")}</th>
            {showPenalty && (
              <th className="px-2 py-1.5 text-start">{t("attendance.registerColPenalty")}</th>
            )}
          </tr>
        </thead>
        <tbody>
          {pageRows.map((row) => {
            const ok = row.state === "present";
            const late = row.state === "late";
            const absent = row.state === "absent";
            const leave = row.state === "leave";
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
                    "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold",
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
                {showPenalty && (
                  <td className="px-2 py-1.5 tabular-nums">
                    {row.penalty_amount > 0 ? (
                      <span className="font-black text-danger">{formatEmployeeMoney(row.penalty_amount, locale, language)}</span>
                    ) : (
                      <span className="text-content-secondary">—</span>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {total > TABLE_PAGE_SIZE && (
        <div className="border-t border-line bg-raised px-2 py-1">
          <Pagination
            paginator={createPaginationState({ page, size: TABLE_PAGE_SIZE, total })}
            onPageChange={setPage}
            showSizeChanger={false}
            locale={locale.startsWith("ar") ? "ar" : "en"}
          />
        </div>
      )}
    </div>
  );
}

export default function MonthlyRegister({
  t,
  locale,
  language,
  searchTerm,
}: {
  t: TranslateFn;
  locale: string;
  language?: string;
  /** Employee-name filter for the expanded day detail (command bar). */
  searchTerm?: string;
}) {
  const normalizedSearch = searchTerm?.trim().toLowerCase() || "";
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

  // Month navigation bounds: below, the first month attendance was ever
  // recorded (the system start); above, the current month. Until the first
  // response lands, the lower bound is the current month itself.
  const currentMonthIdx = now.getFullYear() * 12 + (now.getMonth() + 1);
  const monthIdx = month.y * 12 + month.m;
  const earliestMonthIdx = useMemo(() => {
    const raw = data?.earliest_date;
    if (!raw) return currentMonthIdx;
    const [y, m] = raw.split("-").map(Number);
    return Number.isFinite(y) && Number.isFinite(m) ? y * 12 + m : currentMonthIdx;
  }, [data?.earliest_date, currentMonthIdx]);
  const canPrevMonth = monthIdx > earliestMonthIdx;
  const canNextMonth = monthIdx < currentMonthIdx;

  const shiftMonth = (delta: number) => {
    setOpenDay(null);
    setMonth((prev) => {
      const nextIdx = prev.y * 12 + prev.m + delta;
      if (nextIdx < earliestMonthIdx || nextIdx > currentMonthIdx) return prev;
      const d = new Date(prev.y, prev.m - 1 + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() + 1 };
    });
  };
  const isCurrentMonth = month.y === now.getFullYear() && month.m === now.getMonth() + 1;
  // Locked months (any past month, or an explicit archive closure) have
  // their penalties frozen server-side — the register no longer presents
  // them as live figures. CSV/print exports still carry the full record.
  const isClosedMonth =
    typeof data?.month_locked === "boolean"
      ? data.month_locked
      : monthIdx < currentMonthIdx;
  const showPenalty = !isClosedMonth;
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
      .map((r) => `<tr><td>${escapeHtml(r.date)}</td><td>${escapeHtml(r.employee)}</td><td>${escapeHtml(r.status)}</td><td>${escapeHtml(r.in) || "—"}</td><td>${escapeHtml(r.out) || "—"}</td><td>${escapeHtml(r.late_minutes)}</td><td>${escapeHtml(formatEmployeeMoney(r.penalty, locale, locale.startsWith("ar") ? "ar" : "en"))}</td></tr>`)
      .join("");
    const summary = `${t("attendance.registerTotalsPresent")}: ${totals.present} · ${t("attendance.registerTotalsAbsent")}: ${totals.absent} · ${t("attendance.registerTotalsLate")}: ${totals.late} · ${t("attendance.registerTotalsPenalty")}: ${formatEmployeeMoney(totals.penalty_amount, locale, locale.startsWith("ar") ? "ar" : "en")}`;
    const html = buildA4Sheet({
      title,
      meta: summary,
      body: `<table><thead><tr><th>${escapeHtml(t("attendance.registerColDate"))}</th><th>${escapeHtml(t("attendance.registerColEmployee"))}</th><th>${escapeHtml(t("attendance.registerColStatus"))}</th><th>${escapeHtml(t("attendance.registerColIn"))}</th><th>${escapeHtml(t("attendance.registerColOut"))}</th><th>${escapeHtml(t("attendance.registerLateMinutes"))}</th><th>${escapeHtml(t("attendance.registerColPenalty"))}</th></tr></thead><tbody>${tbody}</tbody></table>`,
      locale: locale.startsWith("ar") ? "ar" : "en",
      direction,
      extraCss: REGISTER_SHEET_CSS,
    });
    try {
      printA4Document(html);
    } catch {
      // The engine removes its own iframe when the print is refused; there is
      // nothing else to clean up here.
    }
  };

  return (
    <div className="space-y-4">
      {/* Month navigator */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-raised p-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-primary-foreground">
            <CalendarDays size={20} />
          </div>
          <div>
            <h3 className="text-sm font-black text-content">{t("attendance.registerMonthlyTitle")}</h3>
            <p className="text-[11px] font-bold text-content-secondary">{t("attendance.registerSubtitle")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => shiftMonth(-1)} disabled={!canPrevMonth} aria-label={t("attendance.registerPrevMonth")} className="h-10 w-10 rounded-xl border border-line bg-sunken text-content-secondary transition-colors hover:text-content disabled:cursor-not-allowed disabled:opacity-40">
            <ChevronRight size={18} className="mx-auto rtl:rotate-180" />
          </button>
          <div className="min-w-[130px] text-center">
            <p className="text-sm font-black capitalize text-content">{monthLabel}</p>
            {isCurrentMonth && (
              <button type="button" className="text-[11px] font-bold text-accent hover:underline" onClick={() => setMonth({ y: now.getFullYear(), m: now.getMonth() + 1 })}>
                {t("attendance.registerToday")}
              </button>
            )}
          </div>
          <button type="button" onClick={() => shiftMonth(1)} disabled={!canNextMonth} aria-label={t("attendance.registerNextMonth")} className="h-10 w-10 rounded-xl border border-line bg-sunken text-content-secondary transition-colors hover:text-content disabled:cursor-not-allowed disabled:opacity-40">
            <ChevronLeft size={18} className="mx-auto rtl:rotate-180" />
          </button>
          <button type="button" onClick={handleExportCsv} className="flex h-10 items-center gap-1.5 rounded-xl border border-line bg-sunken px-3 text-[11px] font-black text-content-secondary transition-colors hover:text-content" aria-label={t("attendance.registerExportCsv")}>
            <FileSpreadsheet size={14} /> {t("attendance.registerExportCsv")}
          </button>
          <button type="button" onClick={handlePrint} className="flex h-10 items-center gap-1.5 rounded-xl border border-line bg-sunken px-3 text-[11px] font-black text-content-secondary transition-colors hover:text-content" aria-label={t("attendance.registerExportPdf")}>
            <Printer size={14} /> {t("attendance.registerExportPdf")}
          </button>
        </div>
      </div>

      {/* Month totals */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label={t("attendance.registerTotalsPresent")} value={totals.present} icon={CheckCircle2} variant="success" />
        <StatCard label={t("attendance.registerTotalsAbsent")} value={totals.absent} icon={UserX} variant="danger" />
        <StatCard label={t("attendance.registerTotalsLate")} value={totals.late} icon={Hourglass} variant="warning" />
        {showPenalty ? (
          <StatCard label={t("attendance.registerTotalsPenalty")} value={formatEmployeeMoney(totals.penalty_amount, locale, language)} icon={Wallet} variant="primary" />
        ) : (
          <StatCard label={t("attendance.tabLeaves")} value={totals.leave} icon={Plane} variant="info" />
        )}
      </div>

      {/* Days */}
      {loading ? (
        <AttendanceViewSkeleton variant="table" />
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
            const isToday = day.date === todayKey();
            const isOpen = openDay === day.date;
            const weekday = new Intl.DateTimeFormat(locale || "ar-EG", { weekday: "long" }).format(new Date(day.date + "T00:00:00"));
            const dayNum = Number(day.date.slice(8, 10));
            const dim = day.closed || day.future;
            return (
              <div key={day.date} className={cn("border-b border-line/50 last:border-0", isToday && "bg-accent-soft/30")}>
                <button
                  type="button"
                  onClick={() => setOpenDay(isOpen ? null : day.date)}
                  aria-expanded={isOpen}
                  className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-sunken/50"
                >
                  <div className={cn("flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl border", dim ? "border-line bg-sunken text-content-secondary" : "border-accent/20 bg-accent-soft text-accent")}>
                    <span className="text-[11px] font-bold leading-none opacity-70">{weekday.slice(0, 3)}</span>
                    <span className="text-sm font-black leading-none tabular-nums">{dayNum}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[11px] font-black text-content">
                        {new Intl.DateTimeFormat(locale || "ar-EG", { day: "numeric", month: "short" }).format(new Date(day.date + "T00:00:00"))}
                        {isToday && <span className="ms-1.5 rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-bold text-primary-foreground">{t("attendance.registerToday")}</span>}
                      </p>
                      {day.closed && <Badge variant="outline" className="h-5 rounded-full border-line px-2 text-[11px] font-bold text-content-secondary">{t("attendance.registerClosedDay")}</Badge>}
                      {day.future && <Badge variant="outline" className="h-5 rounded-full border-line px-2 text-[11px] font-bold text-content-secondary">{t("attendance.registerFutureDay")}</Badge>}
                    </div>
                    {!dim && (
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-bold text-content-secondary">
                        <span className="inline-flex items-center gap-1"><CheckCircle2 size={11} className="text-success" />{day.present} {t("attendance.registerPresent")}</span>
                        <span className="inline-flex items-center gap-1"><UserX size={11} className="text-danger" />{day.absent} {t("attendance.registerAbsent")}</span>
                        {day.late > 0 && <span className="inline-flex items-center gap-1"><Hourglass size={11} className="text-warning" />{day.late} {t("attendance.registerLate")}</span>}
                        {day.leave > 0 && <span className="inline-flex items-center gap-1"><Plane size={11} className="text-info" />{day.leave} {t("attendance.onLeaveToday")}</span>}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {showPenalty && day.penalty_amount > 0 && (
                      <span className="hidden tabular-nums text-[11px] font-black text-danger sm:block">
                        -{formatEmployeeMoney(day.penalty_amount, locale, language)}
                      </span>
                    )}
                    {!dim && (isOpen ? <ChevronUp size={16} className="text-content-secondary" /> : <ChevronDown size={16} className="text-content-secondary" />)}
                  </div>
                </button>

                {isOpen && !dim && (
                  <div className="border-t border-line/60 bg-sunken/30 px-3 pb-3 pt-2">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <p className="text-[11px] font-black text-content-secondary">{t("attendance.registerDayDetail", { date: new Intl.DateTimeFormat(locale || "ar-EG", { day: "numeric", month: "long", year: "numeric" }).format(new Date(day.date + "T00:00:00")) })}</p>
                      <p className="text-[11px] font-bold tabular-nums text-content-secondary">{day.scheduled} {t("attendance.registerScheduled")}</p>
                    </div>
                    <DayDetailTable
                      rows={
                        normalizedSearch
                          ? day.rows.filter((r) =>
                              r.employee_name.toLowerCase().includes(normalizedSearch),
                            )
                          : day.rows
                      }
                      t={t}
                      locale={locale}
                      language={language}
                      showPenalty={showPenalty}
                    />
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
