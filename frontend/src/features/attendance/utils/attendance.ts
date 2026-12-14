import { toast } from "react-hot-toast";
import api from "@/services/api";
import {
  analyzeProductivity,
  calculateAdvancedHours,
  calculatePayroll,
} from "@/lib/domain/attendance";
import { buildA4Sheet, printA4Document } from "@/lib/print/a4";
import { salonDayKey } from "@/lib/format/salonTime";
import type {
  AttendanceArea,
  AttendanceRecord,
  AttendanceViewMode,
  CalendarDay,
  EmployeeRecord,
  FinancialSubTab,
  RecordsSubTab,
  WorkingHours,
} from "@/features/attendance/types";

/**
 * The rules the attendance sheet adds on top of the shared A4 document.
 *
 * The engine owns the page shell, the theme values and the escaping; this file
 * only says what an attendance sheet looks like: bigger type, a roomier table,
 * and the empty-state line.
 */
const ATTENDANCE_SHEET_CSS = `
@page { margin: 16mm; }
body { padding: 24px; font-size: 12px; }
h1 { font-size: 20px; margin: 0 0 4px; }
.meta { font-size: 12px; margin-bottom: 18px; }
table { font-size: 12px; }
th, td { padding: 7px 9px; }
th { font-size: 11px; }
tbody tr:nth-child(even) { background: #fafafa; }
tbody tr { break-inside: avoid; }
.empty { text-align: center; padding: 32px 0; font-size: 13px; }
@media print { body { padding: 0; } }
`;

export type TranslateFn = (
  key: string,
  options?: Record<string, unknown>,
) => string;

export interface PenaltyExportRow {
  date?: string;
  employee_name?: string;
  late_minutes?: number;
  reason?: string | null;
  penalty_amount?: number;
  source?: string;
  is_excused?: boolean;
}

/** Full filtered penalties window (server-paginated envelope, one page). */
export async function fetchPenaltiesForExport(
  startDate?: string,
  endDate?: string,
  scope: string = "open",
): Promise<PenaltyExportRow[]> {
  const res = await api.get("/barber-presence/penalties", {
    params: {
      start_date: startDate || undefined,
      end_date: endDate || undefined,
      scope,
      page: 1,
      page_size: 5000,
    },
  });
  return Array.isArray(res.data?.items) ? res.data.items : [];
}

/** Penalties CSV download shared by the penalties tab and the command bar. */
export async function exportPenaltiesCsv(opts: {
  startDate?: string;
  endDate?: string;
  scope?: string;
  t: TranslateFn;
}): Promise<void> {
  const { startDate, endDate, scope = "open", t } = opts;
  try {
    const items = await fetchPenaltiesForExport(startDate, endDate, scope);
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      [
        t("attendance.colDateTime"),
        t("attendance.colEmployee"),
        t("attendance.lateMinutesLabel"),
        t("attendance.reason"),
        t("attendance.colPenalty"),
        t("attendance.colSource"),
        t("attendance.colStatus"),
      ].join(","),
      ...items.map((p) =>
        [
          p.date || "—",
          p.employee_name || "—",
          p.late_minutes ?? 0,
          p.reason || "",
          Number(p.penalty_amount || 0).toFixed(2),
          p.source === "manual"
            ? t("attendance.sourceManual")
            : t("attendance.sourceAuto"),
          p.is_excused ? t("attendance.waived") : t("attendance.applied"),
        ]
          .map(esc)
          .join(","),
      ),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `penalties_export_${todayKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t("attendance.exportCsvDone"));
  } catch {
    toast.error(t("attendance.loadFailed"));
  }
}

/** Human-readable backend error detail: a plain string, or the first
 *  Pydantic 422 message when FastAPI returns a validation array. */
export function apiErrorDetail(err: unknown): string | null {
  const d = (err as { response?: { data?: { detail?: unknown } } })?.response
    ?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) {
    const first = d[0] as { msg?: unknown } | undefined;
    if (first && typeof first.msg === "string") return first.msg;
  }
  return null;
}

/** Top-level areas of the redesigned attendance IA. */
export const ATTENDANCE_AREAS: Array<{
  id: AttendanceArea;
  labelKey: string;
}> = [
  { id: "today", labelKey: "attendance.tabToday" },
  { id: "records", labelKey: "attendance.tabRecords" },
  { id: "leaves", labelKey: "attendance.tabLeaves" },
  { id: "financial", labelKey: "attendance.tabFinancial" },
];

/** Sub-tabs inside areas that group several workflows. */
export const ATTENDANCE_SUB_TABS: Partial<
  Record<AttendanceArea, Array<{ id: AttendanceViewMode; labelKey: string }>>
> = {
  records: [
    { id: "register", labelKey: "attendance.tabRegister" },
    { id: "calendar", labelKey: "attendance.tabCalendar" },
    { id: "archive", labelKey: "attendance.tabArchive" },
  ],
  financial: [
    { id: "analytics", labelKey: "attendance.tabAnalytics" },
    { id: "penalties", labelKey: "attendance.tabPenalties" },
  ],
};

export function areaForView(view: AttendanceViewMode): AttendanceArea {
  switch (view) {
    case "register":
    case "calendar":
    case "archive":
      return "records";
    case "analytics":
    case "penalties":
      return "financial";
    case "leaves":
      return "leaves";
    default:
      return "today";
  }
}

export interface AttendanceRoute {
  area: AttendanceArea;
  recordsSub: RecordsSubTab;
  financialSub: FinancialSubTab;
}

/**
 * Resolve ?tab=&sub= into the redesigned route. Accepts both the legacy
 * vocabulary (?tab=archive from old bookmarks/POS links) and the new one
 * (?tab=records&sub=archive); unknown values fall back to Today.
 */
export function resolveAttendanceRoute(
  tabParam: string | null,
  subParam: string | null,
): AttendanceRoute {
  const base: AttendanceRoute = {
    area: "today",
    recordsSub: "register",
    financialSub: "analytics",
  };
  const legacyViews: AttendanceViewMode[] = [
    "today",
    "register",
    "leaves",
    "calendar",
    "analytics",
    "penalties",
    "archive",
  ];
  if (tabParam && legacyViews.includes(tabParam as AttendanceViewMode)) {
    const view = tabParam as AttendanceViewMode;
    return {
      area: areaForView(view),
      recordsSub:
        view === "register" || view === "calendar" || view === "archive"
          ? view
          : base.recordsSub,
      financialSub:
        view === "analytics" || view === "penalties"
          ? view
          : base.financialSub,
    };
  }
  if (tabParam === "records") {
    return {
      ...base,
      area: "records",
      recordsSub:
        subParam === "calendar" || subParam === "archive" || subParam === "register"
          ? subParam
          : base.recordsSub,
    };
  }
  if (tabParam === "financial") {
    return {
      ...base,
      area: "financial",
      financialSub:
        subParam === "penalties" || subParam === "analytics"
          ? subParam
          : base.financialSub,
    };
  }
  if (tabParam === "leaves") return { ...base, area: "leaves" };
  return base;
}

/** Salon week starting Saturday — the keys BusinessSettings.working_hours
 *  uses (shared by the settings dialog and the page's save payload). */
export const WORKING_DAY_KEYS = [
  "saturday",
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
] as const;

export function statusLabel(
  status: string | undefined | null,
  t: TranslateFn,
): string {
  switch (status) {
    case "in":
      return t("attendance.statusIn");
    case "out":
      return t("attendance.statusOut");
    case "break":
      return t("attendance.statusBreak");
    case "break_end":
      return t("attendance.statusBreakEnd");
    default:
      return status ? String(status) : t("attendance.statusUnknown");
  }
}

export function statusTone(
  status: string | undefined | null,
): "success" | "warning" | "info" | "danger" | "secondary" {
  switch (status) {
    case "in":
      return "success";
    case "break":
      return "warning";
    case "break_end":
      return "info";
    case "out":
      return "danger";
    default:
      return "secondary";
  }
}

export function todayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatDateTime(
  value: string | Date | null | undefined,
  locale: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(locale, options);
}

export function formatTime(
  value: string | Date | null | undefined,
  locale: string,
): string {
  return formatDateTime(value, locale, { hour: "2-digit", minute: "2-digit" });
}

export function normalizeCurrentRecords(
  data: any[],
  employees: EmployeeRecord[],
): AttendanceRecord[] {
  const byId = new Map(employees.map((e) => [String(e.id), e]));
  return (Array.isArray(data) ? data : []).map((record) => {
    const empId = record.employee_id ?? record.id;
    const employee = byId.get(String(empId));
    // /current reports worked time as total_worked_hours/minutes (not a
    // stats bag) — ignoring it pinned every hours figure to 0.0 on the
    // board. Late minutes sum the day's in-logs from the same payload.
    const logsToday = (record.logs_today ?? record.all_logs ?? []) as Array<{
      late_minutes?: number;
    }>;
    const stats = {
      totalHours: Number(
        record.total_worked_hours ??
          record.last_log?.stats?.totalHours ??
          record.stats?.totalHours ??
          0,
      ),
      lateMinutes:
        logsToday.reduce((acc, l) => acc + Number(l.late_minutes || 0), 0) ||
        Number(
          record.last_log?.stats?.lateMinutes ??
            record.stats?.lateMinutes ??
            0,
        ),
      overtime: Number(
        record.stats?.overtime ?? record.last_log?.stats?.overtime ?? 0,
      ),
      breakMinutes: Number(
        record.stats?.breakMinutes ??
          record.last_log?.stats?.breakMinutes ??
          0,
      ),
    };
    return {
      ...record,
      id: empId,
      employee_id: empId,
      employee_name:
        record.employee_name ||
        employee?.full_name ||
        employee?.display_name ||
        "—",
      full_name:
        record.employee_name ||
        employee?.full_name ||
        employee?.display_name ||
        "—",
      status: record.current_status ?? record.status,
      created_at: record.last_log?.created_at ?? record.created_at,
      stats,
      isComplete:
        (record.current_status ?? record.status) === "out" ||
        Boolean(record.isComplete),
      is_late: Boolean(record.is_late ?? (Number(stats.lateMinutes) > 0)),
      late_reason: record.late_reason ?? record.last_log?.late_reason ?? null,
      all_logs: record.logs_today ?? record.all_logs ?? [],
    } as AttendanceRecord;
  });
}

export function deriveTodayRecords(
  records: AttendanceRecord[],
  _employees: EmployeeRecord[],
): AttendanceRecord[] {
  // `records` are expected to be normalized `/barber-presence/current` rows.
  return Array.isArray(records) ? records : [];
}

/**
 * Real shift bounds from the salon's working-hours settings.
 * The monthly analytics used to hardcode a 10:00–18:00 shift while the salon
 * actually opens 09:00–03:00, so "late minutes" and overtime never matched the
 * backend. Falls back to the old constants only when no day is configured.
 */
export function effectiveShift(workingHours?: WorkingHours): {
  start: string;
  end: string;
} {
  const days = Object.values(workingHours || {});
  const openDay = days.find(
    (d) => d?.is_open && d.open_time && d.close_time,
  );
  if (openDay?.open_time && openDay?.close_time) {
    return { start: openDay.open_time, end: openDay.close_time };
  }
  return { start: "10:00", end: "18:00" };
}

/**
 * Attendance rate over SCHEDULED staff: checked-in / scheduled today.
 * The header KPI used to divide completed by (present + completed) over the
 * punched-only universe — all-present read as ~0% and all-gone as 100%.
 * Returns null when nobody is scheduled (or the payload is missing) so the
 * KPI can show an honest dash instead of a fabricated percentage.
 */
export function scheduledAttendanceRate(
  rows: Array<{ scheduled: boolean; state: string }> | null | undefined,
): number | null {
  const scheduled = (rows ?? []).filter((r) => r.scheduled);
  if (scheduled.length === 0) return null;
  const attended = scheduled.filter((r) => r.state === "present").length;
  return Math.round((attended / scheduled.length) * 100);
}

export function deriveMonthlyData(
  records: AttendanceRecord[],
  employees: EmployeeRecord[],
  opts?: {
    shift?: { start: string; end: string };
    penaltyPerMinute?: number;
    /** Ledger sums (AttendancePenalty rows, excused excluded) per employee.
     *  When present they replace the recomputed minutes × rate estimate. */
    penaltyByEmployee?: Record<string, number>;
  },
): AttendanceRecord[] {
  const logs = Array.isArray(records) ? records : [];
  const grouped: Record<string, AttendanceRecord[]> = {};
  logs.forEach((rec) => {
    const all = Array.isArray(rec.all_logs) && rec.all_logs.length > 0 ? rec.all_logs : [rec];
    all.forEach((log: any) => {
      const id = String(log.employee_id ?? rec.employee_id ?? rec.id ?? "");
      if (!id) return;
      if (!grouped[id]) grouped[id] = [];
      grouped[id].push({ ...log, employee_id: id, employee_name: rec.employee_name || rec.full_name });
    });
  });
  return Object.keys(grouped).map((empId) => {
    const empRecords = grouped[empId];
    const employee =
      employees.find((e) => String(e.id) === String(empId)) ||
      ({ full_name: empRecords[0].employee_name } as EmployeeRecord);
    const stats = calculateAdvancedHours(empRecords as any, opts?.shift);
    let payroll = calculatePayroll(employee as any, stats as any, undefined, {
      latePerMinute: opts?.penaltyPerMinute,
    });
    // The ledger wins over the recomputed estimate whenever available:
    // waived and PIN-edited penalties exist only as rows, never as minutes.
    const ledgerPenalty = opts?.penaltyByEmployee?.[String(empId)];
    if (ledgerPenalty !== undefined) {
      const delta = ledgerPenalty - Number(payroll.latePenalty || 0);
      payroll = {
        ...payroll,
        latePenalty: ledgerPenalty,
        totalDeductions: Number(payroll.totalDeductions || 0) + delta,
        netSalary: (Number(payroll.netSalary || 0) - delta).toFixed(2),
      };
    }
    const ai = analyzeProductivity(stats as any);
    return {
      ...empRecords[0],
      id: empId,
      employee_id: empId,
      stats,
      payroll,
      ai,
      all_logs: empRecords,
      full_name: (employee as EmployeeRecord).full_name || empRecords[0].employee_name,
      employee_name: (employee as EmployeeRecord).full_name || empRecords[0].employee_name,
    } as unknown as AttendanceRecord;
  });
}

export function filterArchiveRecords(
  records: AttendanceRecord[],
  opts: {
    startDate: string;
    endDate: string;
    searchTerm: string;
    employeeIdFilter: string | null;
  },
): AttendanceRecord[] {
  const source = Array.isArray(records) ? records : [];
  const flat: AttendanceRecord[] = [];
  source.forEach((rec) => {
    const logs = Array.isArray(rec.all_logs) && rec.all_logs.length > 0 ? rec.all_logs : [rec];
    logs.forEach((log: any) => {
      flat.push({
        ...rec,
        ...log,
        employee_id: log.employee_id ?? rec.employee_id,
        employee_name: rec.employee_name || rec.full_name || log.employee_name,
        status: log.status ?? rec.status,
        created_at: log.created_at ?? rec.created_at,
      } as AttendanceRecord);
    });
  });
  return flat.filter((r) => {
    const recDate = String(r.created_at ?? "").split("T")[0] ?? "";
    const matchesDate =
      (!opts.startDate || recDate >= opts.startDate) &&
      (!opts.endDate || recDate <= opts.endDate);
    const matchesSearch = String(r.employee_name || "")
      .toLowerCase()
      .includes(opts.searchTerm.toLowerCase());
    const matchesEmployee = opts.employeeIdFilter
      ? String(r.employee_id) === String(opts.employeeIdFilter)
      : true;
    return matchesDate && matchesSearch && matchesEmployee;
  });
}

export function buildCalendarDays(
  records: AttendanceRecord[],
  calendarMonth: Date,
  workingHours: WorkingHours,
  allEmployeeIds: Array<string | number> = [],
): (CalendarDay | null)[] {
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startDay = firstDay.getDay();
  const days: (CalendarDay | null)[] = [];
  const flat: AttendanceRecord[] = [];
  (records || []).forEach((rec) => {
    const logs = Array.isArray(rec.all_logs) && rec.all_logs.length > 0 ? rec.all_logs : [rec];
    logs.forEach((log: any) => flat.push({ ...rec, ...log, created_at: log.created_at ?? rec.created_at }));
  });
  for (let i = 0; i < startDay; i++) days.push(null);
  for (let i = 1; i <= daysInMonth; i++) {
    const date = new Date(year, month, i);
    const dateStr = todayKey(date);
    const dayOfWeek = date.toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
    const dayRecords = flat.filter((r) => salonDayKey(r.created_at) === dateStr);
    const lateCount = dayRecords.filter(
      (r) => Boolean(r.is_late) || Number(r?.stats?.lateMinutes) > 0 || Number((r as any).late_minutes) > 0,
    ).length;
    const presentCount = new Set(
      dayRecords
        .filter((r) => ["in", "out", "break", "break_end"].includes(String(r.status)))
        .map((r) => String(r.employee_id)),
    ).size;
    const knownIds = new Set(allEmployeeIds.map((id) => String(id)));
    const presentIds = new Set(dayRecords.map((r) => String(r.employee_id)));
    const absentCount = Array.from(knownIds).filter(
      (id) => !presentIds.has(id),
    ).length;
    days.push({
      day: i,
      date: dateStr,
      dayOfWeek,
      isToday: dateStr === todayKey(),
      workingHours: workingHours?.[dayOfWeek],
      records: dayRecords,
      presentCount,
      lateCount,
      absentCount,
    });
  }
  return days;
}

export async function exportAttendancePDF(opts: {
  activeViewMode: AttendanceViewMode;
  rows: AttendanceRecord[];
  locale: string;
  t: TranslateFn;
}): Promise<void> {
  const { rows, locale, t } = opts;

  // jsPDF + helvetica cannot render Arabic — the glyphs left WinAnsi encoding
  // and came out as garbage. The previous window.open() print approach worked
  // in unblocked browsers but was silently dropped by popup blockers (the
  // button then did nothing at all). A hidden iframe sidesteps both: the
  // browser shapes Arabic natively, and printing the iframe's document needs
  // no popup permission. "Save as PDF" is the browser's own export path.
  const escapeHtml = (value: unknown) =>
    String(value ?? "—")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const title = `${t("attendance.title")} — ${t("attendance.exportPdf")}`;
  const generated = new Date().toLocaleString(locale);
  const tableRows = (rows || [])
    .map((r) =>
      [
        escapeHtml(r.employee_name || (r.full_name as string)),
        escapeHtml(statusLabel(r.status, t)),
        escapeHtml(
          formatDateTime(r.created_at, locale, {
            year: "numeric",
            month: "short",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }),
        ),
      ].map((cell) => `<td>${cell}</td>`).join(""),
    )
    .map((cells) => `<tr>${cells}</tr>`)
    .join("");

  const html = buildA4Sheet({
    title,
    meta: `${generated} · ${(rows || []).length} ${t("attendance.colOperation")}`,
    body: tableRows
      ? `<table><thead><tr><th>${escapeHtml(t("attendance.colEmployee"))}</th><th>${escapeHtml(
          t("attendance.colOperation"),
        )}</th><th>${escapeHtml(t("attendance.colDateTime"))}</th></tr></thead><tbody>${tableRows}</tbody></table>`
      : `<p class="empty">${escapeHtml(t("attendance.noDataToday"))}</p>`,
    locale: locale.startsWith("ar") ? "ar" : "en",
    direction: locale.startsWith("ar") ? "rtl" : "ltr",
    extraCss: ATTENDANCE_SHEET_CSS,
  });

  try {
    // Hidden same-origin iframe: content is fully under this page's control, a
    // popup is never requested, and print happens against `iframe.contentWindow`.
    printA4Document(html, { settleMs: 120 });
    toast.success(t("attendance.pdfSuccess"));
  } catch {
    // Fall back to the pop-up route only if the iframe was refused entirely.
    const win = window.open("", "_blank", "noopener,width=900,height=700");
    if (!win) {
      toast.error(t("attendance.exportPdfFailed"));
      return;
    }
    win.document.write(html);
    win.document.close();
    toast.success(t("attendance.pdfSuccess"));
  }
}
