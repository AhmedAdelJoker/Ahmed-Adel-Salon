import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import { useSearchParams } from "react-router-dom";
import { PageShell } from "@/components/shared/PageShell";
import InlineNotice from "@/components/shared/InlineNotice";
import { Button } from "@/components/ui/button";
import api from "@/services/api";
import { getIntlLocale } from "@/lib/format/locale";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { useSocket } from "@/context/SocketContext";
import { ArchiveView, AttendanceAreaNav, AttendanceCommandBar, AttendanceDashboardView, AttendancePageHeader, AttendanceTour, AttendanceViewSkeleton, AttendanceSettingsDialog, AttendanceStatsCards, AttendanceSubNav, CalendarDay, CalendarView, LeavesView, MonthlyView, NewLeaveDialog, PenaltiesView, RegisterView, useAttendanceData, useAttendanceTour, AttendanceDayDetailDialog, type SavedAttendanceView } from "@/features/attendance";
import type { AttendanceArea, AttendanceSettingsForm, AttendanceViewMode, FinancialSubTab, RecordsSubTab, WorkingHours } from "@/features/attendance/types";
import { emptyLeaveForm } from "@/features/attendance/types";
import { apiErrorDetail, buildCalendarDays, exportAttendancePDF, exportPenaltiesCsv, fetchPenaltiesForExport, resolveAttendanceRoute, statusLabel, WORKING_DAY_KEYS } from "@/features/attendance/utils/attendance";
import { buildA4Sheet, printA4Document } from "@/lib/print/a4";
import type { TranslateFn } from "@/features/attendance/utils/attendance";

const AttendanceManagement = () => {
  const { t, i18n } = useTranslation("owner");
  // One typed boundary for the attendance subtrees (they expect the narrow
  // TranslateFn, i18next's TFunction is wider) instead of a cast per prop.
  const tt = t as unknown as TranslateFn;
  const [selectedDay, setSelectedDay] = useState<CalendarDay | null>(null);
  // Bumped after a punch correction so the calendar month refetches too
  // (it keeps its own fetched records, independent of the hook's window).
  const [attendanceTick, setAttendanceTick] = useState(0);
  const language = i18n.resolvedLanguage || i18n.language || "ar";
  const locale = getIntlLocale(language);
  const { user } = useAuth();
  const { openEmployeeQuickView } = useUI();

  const data = useAttendanceData({ t: tt });
  const {
    historyRecords,
    employees,
    workingHours,
    absence,
    penaltyRate,
    lateThreshold,
    autoPenaltyEnabled,
    penaltyPinConfigured,
    leaves,
    loading,
    leavesLoading,
    loadError,
    secondaryError,
    searchTerm,
    setSearchTerm,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    calendarMonth,
    setCalendarMonth,
    leaveFilter,
    setLeaveFilter,
    archivePage,
    setArchivePage,
    archiveTotalPages,
    archiveTotal,
    pageSize,
    fetchAttendance,
    fetchLeaves,
    todayRecords,
    processedData,
    archiveRecords,
    filteredArchiveRecords,
    lateEmployees,
  } = data;

  // Guided tour (F-01): auto-starts once after the first load for users who
  // have not seen it; the page header button re-runs it anytime.
  const tour = useAttendanceTour({ autoStart: true, ready: !loading });

  const [searchParams, setSearchParams] = useSearchParams();
  // Redesigned IA: 4 areas with sub-tabs. Legacy ?tab=<view> links (old
  // bookmarks, POS deep links) still resolve via resolveAttendanceRoute.
  const [initialRoute] = useState(() =>
    resolveAttendanceRoute(searchParams.get("tab"), searchParams.get("sub")),
  );
  const [activeArea, setActiveArea] = useState<AttendanceArea>(initialRoute.area);
  const [recordsSub, setRecordsSub] = useState<RecordsSubTab>(initialRoute.recordsSub);
  const [financialSub, setFinancialSub] = useState<FinancialSubTab>(initialRoute.financialSub);

  /** The concrete view being rendered/exported (area leaf). */
  const effectiveView: AttendanceViewMode =
    activeArea === "records"
      ? recordsSub
      : activeArea === "financial"
        ? financialSub
        : activeArea;

  // Area + sub live in the URL (?tab=&sub=) so a refresh or shared link
  // lands on the same screen instead of resetting to "today".
  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (activeArea === "today") {
          next.delete("tab");
          next.delete("sub");
        } else {
          next.set("tab", activeArea);
          if (activeArea === "records") next.set("sub", recordsSub);
          else if (activeArea === "financial") next.set("sub", financialSub);
          else next.delete("sub");
        }
        return next;
      },
      { replace: true },
    );
  }, [activeArea, recordsSub, financialSub, setSearchParams]);

  const [showSettings, setShowSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState<AttendanceSettingsForm>({
    open_time: "09:00",
    close_time: "22:00",
    late_threshold: 15,
    late_penalty_per_minute: 0.5,
    auto_penalty_enabled: true,
  });
  // Per-day editor state — seeded from the live working hours, saved as-is.
  const [daysForm, setDaysForm] = useState<WorkingHours>({});
  // 4-digit cancellation PIN — write-only: the field stays empty unless the
  // user types a new PIN. The configured state comes from the server.
  const [pinForm, setPinForm] = useState("");
  const [showLeaveForm, setShowLeaveForm] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ ...emptyLeaveForm });

  // Live refresh: the backend broadcasts an event on every punch (manual,
  // fingerprint, leave decision). POS wired this up a while ago; the attendance
  // page never listened, so a punch made at the register only appeared after a
  // manual reload.
  //
  // The scan looks at the newest few notifications instead of [0] only: a
  // punch broadcast that landed behind an unrelated notification used to sit
  // invisible until the next reload. The timestamp guard keeps a burst of
  // queued events from becoming a refetch storm.
  const socketContext = useSocket();
  const socketNotifications = socketContext?.notifications;
  const lastAttendanceRefreshRef = useRef(0);
  useEffect(() => {
    const hasAttendanceEvent = (socketNotifications ?? []).slice(0, 5).some((n) => {
      const event = (n as { event?: string } | undefined)?.event;
      return event === "attendance_update" || event === "attendance_refresh";
    });
    if (!hasAttendanceEvent) return;
    const now = Date.now();
    if (now - lastAttendanceRefreshRef.current < 2000) return;
    lastAttendanceRefreshRef.current = now;
    void data.fetchAttendance();
    void data.fetchHistory();
  }, [socketNotifications]);

  const canApproveLeaves = ["OWNER", "ADMIN", "MANAGER", "ACCOUNTANT"].includes(
    String(user?.role || "").toUpperCase(),
  );

  useEffect(() => {
    if (activeArea === "leaves") {
      void fetchLeaves(leaveFilter);
    }
  }, [activeArea, leaveFilter, fetchLeaves]);

  // Seed settings + the per-day editor from the live working-hours response.
  useEffect(() => {
    const hours = workingHours || {};
    setDaysForm(hours);
    const openDay = Object.values(hours).find((d) => d?.is_open && d.open_time && d.close_time);
    setSettingsForm((s) => ({
      ...s,
      open_time: openDay?.open_time || s.open_time,
      close_time: openDay?.close_time || s.close_time,
      late_threshold: lateThreshold,
      late_penalty_per_minute: penaltyRate,
      auto_penalty_enabled: autoPenaltyEnabled,
    }));
  }, [workingHours, lateThreshold, penaltyRate, autoPenaltyEnabled]);

  const exportRows = useMemo(() => {
    if (effectiveView === "analytics") return processedData;
    if (effectiveView === "archive") return filteredArchiveRecords;
    return todayRecords;
  }, [effectiveView, processedData, filteredArchiveRecords, todayRecords]);

  const handleExportPDF = async () => {
    if (effectiveView === "penalties") {
      try {
        const items = await fetchPenaltiesForExport(startDate, endDate);
        const escapeHtml = (v: unknown) =>
          String(v ?? "—")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
        const headers = [
          t("attendance.colDateTime"),
          t("attendance.colEmployee"),
          t("attendance.lateMinutesLabel"),
          t("attendance.reason"),
          t("attendance.colPenalty"),
          t("attendance.colSource"),
          t("attendance.colStatus"),
        ];
        const bodyRows = items
          .map((p) =>
            [
              p.date || "—",
              p.employee_name || "—",
              p.late_minutes ?? 0,
              p.reason || "—",
              Number(p.penalty_amount || 0).toFixed(2),
              p.source === "manual"
                ? t("attendance.sourceManual")
                : t("attendance.sourceAuto"),
              p.is_excused ? t("attendance.waived") : t("attendance.applied"),
            ]
              .map((v) => `<td>${escapeHtml(v)}</td>`)
              .join(""),
          )
          .map((cells) => `<tr>${cells}</tr>`)
          .join("");
        const html = buildA4Sheet({
          title: `${t("attendance.title")} — ${t("attendance.penaltiesTitle")}`,
          meta: new Date().toLocaleString(locale),
          body: items.length
            ? `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${bodyRows}</tbody></table>`
            : `<p>${escapeHtml(t("attendance.penaltiesEmpty"))}</p>`,
          locale: locale.startsWith("ar") ? "ar" : "en",
          direction: locale.startsWith("ar") ? "rtl" : "ltr",
        });
        printA4Document(html, { settleMs: 120 });
        toast.success(t("attendance.pdfSuccess"));
      } catch {
        toast.error(t("attendance.exportPdfFailed"));
      }
      return;
    }
    try {
      await exportAttendancePDF({
        activeViewMode: effectiveView,
        rows: exportRows,
        locale,
        t: tt,
      });
    } catch {
      toast.error(t("attendance.exportPdfFailed"));
    }
  };

  const handleExportCsv = () => {
    if (effectiveView === "penalties") {
      void exportPenaltiesCsv({ startDate, endDate, t: tt });
      return;
    }
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      [
        t("attendance.colEmployee"),
        t("attendance.colOperation"),
        t("attendance.colDateTime"),
      ].join(","),
      ...exportRows.map((r) =>
        [
          r.employee_name || r.full_name || "—",
          statusLabel(r.status, tt),
          r.created_at ? new Date(r.created_at).toLocaleString(locale) : "—",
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
    a.download = `attendance_export_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t("attendance.exportCsvDone"));
  };

  const applySavedView = (view: SavedAttendanceView) => {
    setActiveArea(view.area);
    if (view.area === "records" && view.sub) {
      setRecordsSub(view.sub as RecordsSubTab);
    }
    if (view.area === "financial" && view.sub) {
      setFinancialSub(view.sub as FinancialSubTab);
    }
    setStartDate(view.startDate);
    setEndDate(view.endDate);
    setSearchTerm(view.searchTerm);
  };

  // Analytics-chart drill-down: build the same CalendarDay the calendar
  // grid would produce for that date and open its drawer.
  const handleTrendSelectDay = (date: string) => {
    const monthDate = new Date(`${date}T00:00:00`);
    if (Number.isNaN(monthDate.getTime())) return;
    const day = buildCalendarDays(
      historyRecords,
      monthDate,
      workingHours,
      employees.map((e) => String(e.id)),
    ).find((d) => d?.date === date);
    if (day) setSelectedDay(day);
  };

  // Shared post-correction refresh for the day drawer and the Today
  // quick-action: hook reads + calendar month + trend register.
  const handlePunchesCorrected = () => {
    setAttendanceTick((n) => n + 1);
    void fetchAttendance();
    void data.fetchHistory();
  };

  const updateDay = (
    day: string,
    patch: Partial<{ is_open: boolean; open_time: string; close_time: string }>,
  ) =>
    setDaysForm((prev) => ({
      ...prev,
      [day]: {
        is_open: patch.is_open ?? prev[day]?.is_open ?? true,
        open_time: patch.open_time ?? prev[day]?.open_time ?? "09:00",
        close_time: patch.close_time ?? prev[day]?.close_time ?? "22:00",
      },
    }));

  // Copy the first open day's times onto every open day — the common case of
  // "same hours every day" without retyping seven times.
  const applyToAllOpenDays = () => {
    const template = WORKING_DAY_KEYS.map((d) => daysForm[d]).find((d) => d?.is_open);
    if (!template) return;
    setDaysForm((prev) => {
      const next: WorkingHours = { ...prev };
      for (const day of WORKING_DAY_KEYS) {
        if (next[day]?.is_open) {
          next[day] = { ...next[day], open_time: template.open_time, close_time: template.close_time };
        }
      }
      return next;
    });
    toast.success(t("attendance.timesAppliedToAll"));
  };

  const detailOf = (err: unknown): string | null => apiErrorDetail(err);

  const handleSaveSettings = async () => {
    try {
      const workingHoursPayload: Record<string, unknown> = {};
      for (const day of WORKING_DAY_KEYS) {
        const current = daysForm[day];
        const isOpen = current?.is_open !== false;
        workingHoursPayload[day] = {
          is_open: isOpen,
          open_time: current?.open_time || settingsForm.open_time,
          close_time: current?.close_time || settingsForm.close_time,
        };
      }
      const payload: Record<string, unknown> = {
        working_hours: workingHoursPayload,
        late_threshold: settingsForm.late_threshold,
        late_penalty_per_minute: settingsForm.late_penalty_per_minute,
        auto_penalty_enabled: settingsForm.auto_penalty_enabled,
      };
      // Send the PIN only when the user typed a new one — empty means keep.
      if (pinForm && !/^(?:\d{4}|\d{6})$/.test(pinForm)) {
        toast.error(t("attendance.penaltyPinInvalid"));
        return;
      }
      if (/^(?:\d{4}|\d{6})$/.test(pinForm)) {
        payload.penalty_cancel_pin = pinForm;
      }
      await api.post("/barber-presence/working-hours", payload);
      setPinForm("");
      toast.success(t("attendance.settingsSaved"));
      setShowSettings(false);
      await fetchAttendance();
    } catch (err) {
      // Surface the backend's validation message (invalid window, short day...)
      toast.error(detailOf(err) || t("attendance.settingsFailed"));
    }
  };

  const handleCreateLeave = async () => {
    if (!leaveForm.employee_id || !leaveForm.start_date || !leaveForm.end_date) {
      return toast.error(t("attendance.completeFields"));
    }
    try {
      await api.post("/barber-presence/leaves", leaveForm);
      toast.success(t("attendance.leaveSent"));
      setShowLeaveForm(false);
      setLeaveForm({ ...emptyLeaveForm });
      await fetchLeaves(leaveFilter);
    } catch (err) {
      const apiErr = err as { message?: string };
      toast.error(
        apiErrorDetail(err) || apiErr?.message || t("attendance.leaveFailed"),
      );
    }
  };

  const handleLeaveAction = async (leaveId: string | number | undefined, action: string) => {
    if (!canApproveLeaves) {
      toast.error(t("attendance.leaveApproveNoPermission"));
      return;
    }
    try {
      await api.patch(`/barber-presence/leaves/${leaveId}`, { status: action });
      toast.success(action === "approved" ? t("attendance.leaveApproved") : t("attendance.leaveRejected"));
      await fetchLeaves(leaveFilter);
    } catch {
      toast.error(t("attendance.leaveFailed"));
    }
  };

  // Per-surface skeleton variant while the first load is in flight; the
  // shell (header/KPIs/command bar/nav) renders immediately instead of a
  // full-page loader swap.
  const skeletonVariant =
    effectiveView === "calendar"
      ? "calendar"
      : effectiveView === "register"
        ? "forms"
        : effectiveView === "today" || effectiveView === "leaves"
          ? "rows"
          : "table";

  return (
    <div>

      <AttendanceDayDetailDialog
        open={!!selectedDay}
        day={selectedDay}
        employees={employees}
        locale={locale}
        canCorrect={canApproveLeaves}
        onCorrected={handlePunchesCorrected}
        t={tt}
        onClose={() => setSelectedDay(null)}
      />
      <PageShell contained>
        <div className="space-y-4">
        <AttendancePageHeader t={tt} onShowTour={tour.start} />

        {loadError && (
          <InlineNotice tone="error">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-black">{t("attendance.loadFailed")}</p>
                <p className="mt-0.5 text-xs font-semibold opacity-90">{loadError}</p>
              </div>
              <Button size="sm" variant="outline" className="h-9 rounded-xl border-current/20" onClick={() => void fetchAttendance()}>
                {t("attendance.retry")}
              </Button>
            </div>
          </InlineNotice>
        )}
        {secondaryError && <InlineNotice tone="warning">{secondaryError}</InlineNotice>}

        <AttendanceStatsCards todayRecords={todayRecords} lateEmployees={lateEmployees} absence={absence} loading={loading} t={tt} />
        <AttendanceCommandBar
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          startDate={startDate}
          onStartDateChange={setStartDate}
          endDate={endDate}
          onEndDateChange={setEndDate}
          onExportPDF={handleExportPDF}
          onExportCSV={handleExportCsv}
          onRefresh={() => {
            void fetchAttendance();
            void data.fetchHistory();
          }}
          loading={loading}
          onShowSettings={() => setShowSettings(true)}
          area={activeArea}
          sub={effectiveView}
          onApplySavedView={applySavedView}
          t={tt}
        />
        <AttendanceAreaNav area={activeArea} onChange={setActiveArea} t={tt} />
        <AttendanceSubNav
          area={activeArea}
          sub={effectiveView}
          onChange={(sub) => {
            if (activeArea === "records") setRecordsSub(sub as RecordsSubTab);
            else if (activeArea === "financial") setFinancialSub(sub as FinancialSubTab);
          }}
          t={tt}
        />

        {loading && effectiveView !== "archive" ? (
          <AttendanceViewSkeleton
            variant={skeletonVariant}
            label={t("attendance.loadingData")}
          />
        ) : (
          <>
        {effectiveView === "today" && (
          <AttendanceDashboardView
            todayRecords={todayRecords}
            t={tt}
            locale={locale}
            onOpenEmployeeFile={(id) => openEmployeeQuickView(String(id))}
            absence={absence}
            canCorrect={canApproveLeaves}
            onCorrected={handlePunchesCorrected}
          />
        )}
        {effectiveView === "register" && (
          <RegisterView employees={employees} onRefresh={fetchAttendance} t={tt} />
        )}
        {effectiveView === "leaves" && (
          <LeavesView
            leaves={leaves}
            leaveFilter={leaveFilter}
            setLeaveFilter={setLeaveFilter}
            onNewLeave={() => setShowLeaveForm(true)}
            onLeaveAction={handleLeaveAction}
            canApprove={canApproveLeaves}
            loading={leavesLoading}
            t={tt}
            locale={locale}
          />
        )}
        {effectiveView === "calendar" && (
          <CalendarView
            records={historyRecords}
            calendarMonth={calendarMonth}
            setCalendarMonth={setCalendarMonth}
            workingHours={workingHours}
            t={tt}
            locale={locale}
            employees={employees}
            allEmployeeIds={employees.map((e) => String(e.id))}
            refreshKey={attendanceTick}
            onSelectDay={setSelectedDay}
          />
        )}
        {effectiveView === "analytics" && (
          <MonthlyView processedData={processedData} records={historyRecords} startDate={startDate} endDate={endDate} refreshKey={attendanceTick} onSelectDay={handleTrendSelectDay} employees={employees} workingHours={workingHours} t={tt} locale={locale} language={language} />
        )}
        {effectiveView === "penalties" && (
          <PenaltiesView t={tt} locale={locale} language={language} employees={employees} />
        )}
        {effectiveView === "archive" && (
          <ArchiveView
            t={tt}
            locale={locale}
            language={language}
            searchTerm={searchTerm}
          />
        )}
          </>
        )}
        </div>
      </PageShell>

      <AttendanceSettingsDialog
        open={showSettings}
        onOpenChange={setShowSettings}
        daysForm={daysForm}
        onUpdateDay={updateDay}
        onApplyToAllOpenDays={applyToAllOpenDays}
        settingsForm={settingsForm}
        onSettingsFormChange={setSettingsForm}
        pinForm={pinForm}
        onPinFormChange={setPinForm}
        penaltyPinConfigured={penaltyPinConfigured}
        onSave={handleSaveSettings}
        t={tt}
      />

      <NewLeaveDialog
        open={showLeaveForm}
        onOpenChange={setShowLeaveForm}
        form={leaveForm}
        onFormChange={setLeaveForm}
        employees={employees}
        onSubmit={() => void handleCreateLeave()}
        t={tt}
      />

      <AttendanceTour open={tour.open} onClose={tour.stop} />
    </div>
  );
};

export default AttendanceManagement;
