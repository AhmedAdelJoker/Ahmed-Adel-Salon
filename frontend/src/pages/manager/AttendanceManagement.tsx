import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import { useSearchParams } from "react-router-dom";
import { PageShell } from "@/components/shared/PageShell";
import InlineNotice from "@/components/shared/InlineNotice";
import { cn } from "@/lib/core/utils";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import api from "@/services/api";
import { getIntlLocale } from "@/lib/format/locale";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { useSocket } from "@/context/SocketContext";
import { ArchiveView, AttendanceDashboardView, AttendanceLoading, AttendancePageHeader, AttendanceStatsCards, AttendanceViewTabs, CalendarDay, CalendarView, LeavesView, MonthlyView, PenaltiesView, RegisterView, useAttendanceData, AttendanceDayDetailDialog } from "@/features/attendance";
import type { AttendanceSettingsForm, AttendanceViewMode, WorkingHours } from "@/features/attendance/types";
import { emptyLeaveForm } from "@/features/attendance/types";
import { exportAttendancePDF } from "@/features/attendance/utils/attendance";
import type { TranslateFn } from "@/features/attendance/utils/attendance";

const AttendanceManagement = () => {
  const { t, i18n } = useTranslation("owner");
  // One typed boundary for the attendance subtrees (they expect the narrow
  // TranslateFn, i18next's TFunction is wider) instead of a cast per prop.
  const tt = t as unknown as TranslateFn;
  const [selectedDay, setSelectedDay] = useState<CalendarDay | null>(null);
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

  const [searchParams, setSearchParams] = useSearchParams();
  const [activeViewMode, setActiveViewMode] = useState<AttendanceViewMode>(() => {
    const tab = searchParams.get("tab");
    const modes: AttendanceViewMode[] = [
      "today",
      "register",
      "leaves",
      "calendar",
      "analytics",
      "penalties",
      "archive",
    ];
    return tab && modes.includes(tab as AttendanceViewMode)
      ? (tab as AttendanceViewMode)
      : "today";
  });

  // The active tab lives in the URL (?tab=) so a refresh or a shared link
  // lands on the same attendance view instead of resetting to "today".
  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (activeViewMode === "today") next.delete("tab");
        else next.set("tab", activeViewMode);
        return next;
      },
      { replace: true },
    );
  }, [activeViewMode, setSearchParams]);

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
    if (activeViewMode === "leaves") {
      void fetchLeaves(leaveFilter);
    }
  }, [activeViewMode, leaveFilter, fetchLeaves]);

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
    if (activeViewMode === "analytics") return processedData;
    if (activeViewMode === "archive") return filteredArchiveRecords;
    return todayRecords;
  }, [activeViewMode, processedData, filteredArchiveRecords, todayRecords]);

  const handleExportPDF = async () => {
    try {
      await exportAttendancePDF({
        activeViewMode,
        rows: exportRows,
        locale,
        t: tt,
      });
    } catch {
      toast.error(t("attendance.exportPdfFailed"));
    }
  };

  const DAY_KEYS = [
    "saturday",
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
  ] as const;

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
    const template = DAY_KEYS.map((d) => daysForm[d]).find((d) => d?.is_open);
    if (!template) return;
    setDaysForm((prev) => {
      const next: WorkingHours = { ...prev };
      for (const day of DAY_KEYS) {
        if (next[day]?.is_open) {
          next[day] = { ...next[day], open_time: template.open_time, close_time: template.close_time };
        }
      }
      return next;
    });
    toast.success(t("attendance.timesAppliedToAll"));
  };

  const detailOf = (err: unknown): string | null => {
    const e = err as { response?: { data?: { detail?: unknown } } };
    const d = e?.response?.data?.detail;
    return typeof d === "string" ? d : null;
  };

  const handleSaveSettings = async () => {
    try {
      const workingHoursPayload: Record<string, unknown> = {};
      for (const day of DAY_KEYS) {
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
      if (pinForm && !/^\d{4}$/.test(pinForm)) {
        toast.error(t("attendance.penaltyPinInvalid"));
        return;
      }
      if (/^\d{4}$/.test(pinForm)) {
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
      const apiErr = err as { response?: { data?: { detail?: unknown } }; message?: string };
      toast.error(
        (typeof apiErr?.response?.data?.detail === "string" && apiErr.response.data.detail) ||
          apiErr?.message ||
          t("attendance.leaveFailed"),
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

  if (loading) {
    return (
      <PageShell contained>
        <AttendanceLoading />
      </PageShell>
    );
  }

  return (
    <div>

      <AttendanceDayDetailDialog
        open={!!selectedDay}
        day={selectedDay}
        employees={employees}
        t={tt}
        onClose={() => setSelectedDay(null)}
      />
      <PageShell contained>
        <div className="space-y-4">
        <AttendancePageHeader
          onShowSettings={() => setShowSettings(true)}
          onExportPDF={handleExportPDF}
          onRefresh={() => {
            void fetchAttendance();
            void data.fetchHistory();
          }}
          loading={loading}
          t={tt}
        />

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

        <AttendanceStatsCards todayRecords={todayRecords} lateEmployees={lateEmployees} t={tt} />
        <AttendanceViewTabs activeViewMode={activeViewMode} onChange={setActiveViewMode} t={tt} />

        {activeViewMode === "today" && (
          <AttendanceDashboardView
            todayRecords={todayRecords}
            t={tt}
            locale={locale}
            onOpenEmployeeFile={(id) => openEmployeeQuickView(String(id))}
            absence={absence}
          />
        )}
        {activeViewMode === "register" && (
          <RegisterView employees={employees} onRefresh={fetchAttendance} t={tt} />
        )}
        {activeViewMode === "leaves" && (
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
        {activeViewMode === "calendar" && (
          <CalendarView
            records={historyRecords}
            calendarMonth={calendarMonth}
            setCalendarMonth={setCalendarMonth}
            workingHours={workingHours}
            t={tt}
            locale={locale}
            employees={employees}
            allEmployeeIds={employees.map((e) => String(e.id))}
            onSelectDay={setSelectedDay}
          />
        )}
        {activeViewMode === "analytics" && (
          <MonthlyView processedData={processedData} t={tt} locale={locale} language={language} />
        )}
        {activeViewMode === "penalties" && (
          <PenaltiesView t={tt} locale={locale} language={language} employees={employees} />
        )}
        {activeViewMode === "archive" && (
          <ArchiveView
            t={tt}
            locale={locale}
            language={language}
          />
        )}
        </div>
      </PageShell>

      <Dialog open={showSettings} onOpenChange={setShowSettings}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black">{t("attendance.settingsTitle")}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[70vh] space-y-5 overflow-y-auto pe-1">
            {/* ===== ساعات العمل لكل يوم ===== */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-black uppercase tracking-wide text-content-secondary">{t("attendance.hoursPerDay")}</p>
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-[11px] font-bold" onClick={applyToAllOpenDays}>
                  {t("attendance.applyToAllDays")}
                </Button>
              </div>
              {DAY_KEYS.map((day) => {
                const dayForm = daysForm[day];
                const isOpen = dayForm?.is_open !== false;
                return (
                  <div
                    key={day}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border border-line bg-muted/5 p-2",
                      !isOpen && "opacity-60",
                    )}
                  >
                    <Switch
                      checked={isOpen}
                      onCheckedChange={(v: boolean) => updateDay(day, { is_open: v })}
                      aria-label={t("workingHours.toggleAria", { day: t(`workingHours.day.${day}`) })}
                    />
                    <span className="w-16 shrink-0 text-xs font-black text-content">
                      {t(`workingHours.day.${day}`)}
                    </span>
                    <Input
                      type="time"
                      value={dayForm?.open_time || "09:00"}
                      onChange={(e) => updateDay(day, { open_time: e.target.value })}
                      disabled={!isOpen}
                      aria-label={t("attendance.openingTime")}
                      className="h-9 rounded-lg text-sm"
                    />
                    <span className="text-content-secondary">←</span>
                    <Input
                      type="time"
                      value={dayForm?.close_time || "22:00"}
                      onChange={(e) => updateDay(day, { close_time: e.target.value })}
                      disabled={!isOpen}
                      aria-label={t("attendance.closingTime")}
                      className="h-9 rounded-lg text-sm"
                    />
                  </div>
                );
              })}
            </div>

            {/* ===== سياسة التأخير ===== */}
            <div className="space-y-3 border-t border-line pt-4">
              <p className="text-[11px] font-black uppercase tracking-wide text-content-secondary">{t("attendance.policyTitle")}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="set-late" className="mb-1 block text-[11px] font-bold text-content-secondary">
                    {t("attendance.lateLimit")}
                  </label>
                  <Input id="set-late" type="number" min={0} max={240} value={settingsForm.late_threshold} onChange={(e) => setSettingsForm({ ...settingsForm, late_threshold: Number(e.target.value) })} className="h-11 rounded-xl" />
                </div>
                <div>
                  <label htmlFor="set-penalty" className="mb-1 block text-[11px] font-bold text-content-secondary">
                    {t("attendance.penaltyPerMinute")}
                  </label>
                  <Input id="set-penalty" type="number" min={0} max={100} step="0.25" value={settingsForm.late_penalty_per_minute} onChange={(e) => setSettingsForm({ ...settingsForm, late_penalty_per_minute: Number(e.target.value) })} className="h-11 rounded-xl" />
                </div>
              </div>
              <p className="text-[11px] font-medium text-content-secondary">{t("attendance.penaltyPerMinuteHint")}</p>
              <label htmlFor="set-auto-penalty" className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-muted/10 p-3">
                <Switch
                  id="set-auto-penalty"
                  checked={settingsForm.auto_penalty_enabled}
                  onCheckedChange={(v: boolean) => setSettingsForm({ ...settingsForm, auto_penalty_enabled: v })}
                />
                <span className="min-w-0">
                  <span className="block text-xs font-black text-content">{t("attendance.autoPenaltyLabel")}</span>
                  <span className="mt-0.5 block text-[11px] font-medium text-content-secondary">{t("attendance.autoPenaltyHint")}</span>
                </span>
              </label>

              {/* ===== رقم إلغاء الجزاء (4 أرقام) ===== */}
              <div className="space-y-1.5 rounded-xl border border-line bg-muted/10 p-3">
                <label htmlFor="set-pin" className="flex items-center justify-between gap-2 text-xs font-black text-content">
                  <span>{t("attendance.penaltyPinLabel")}</span>
                  <span className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-black",
                    penaltyPinConfigured ? "bg-success-bg text-success" : "bg-warning-bg text-warning",
                  )}>
                    {penaltyPinConfigured ? t("attendance.penaltyPinSet") : t("attendance.penaltyPinMissing")}
                  </span>
                </label>
                <Input
                  id="set-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  autoComplete="new-password"
                  value={pinForm}
                  onChange={(e) => setPinForm(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder={penaltyPinConfigured ? "••••" : "1234"}
                  className="h-11 rounded-xl tracking-[0.5em]"
                  aria-label={t("attendance.penaltyPinLabel")}
                />
                <p className="text-[11px] font-medium text-content-secondary">{t("attendance.penaltyPinHint")}</p>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => setShowSettings(false)}>
                {t("attendance.cancel")}
              </Button>
              <Button className="h-11 flex-1 rounded-xl" onClick={handleSaveSettings}>
                {t("attendance.save")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showLeaveForm} onOpenChange={setShowLeaveForm}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black">{t("attendance.newLeave")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label htmlFor="lv-emp" className="mb-1 block text-[11px] font-black uppercase tracking-wide text-content-secondary">
                {t("attendance.employee")}
              </label>
              <Select value={leaveForm.employee_id} onValueChange={(v) => setLeaveForm({ ...leaveForm, employee_id: v })}>
                <SelectTrigger id="lv-emp" className="h-11 rounded-xl">
                  <SelectValue placeholder={t("attendance.selectEmployeeLabel")} />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((emp) => (
                    <SelectItem key={emp.id} value={String(emp.id)}>
                      {emp.full_name || emp.name || `#${emp.id}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label htmlFor="lv-type" className="mb-1 block text-[11px] font-black uppercase tracking-wide text-content-secondary">
                {t("attendance.leaveType")}
              </label>
              <Select value={leaveForm.type} onValueChange={(v) => setLeaveForm({ ...leaveForm, type: v })}>
                <SelectTrigger id="lv-type" className="h-11 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vacation">{t("attendance.vacation")}</SelectItem>
                  <SelectItem value="sick">{t("attendance.sick")}</SelectItem>
                  <SelectItem value="other">{t("attendance.other")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="lv-from" className="mb-1 block text-[11px] font-black uppercase tracking-wide text-content-secondary">
                  {t("attendance.from")}
                </label>
                <Input id="lv-from" type="date" value={leaveForm.start_date} onChange={(e) => setLeaveForm({ ...leaveForm, start_date: e.target.value })} className="h-11 rounded-xl" />
              </div>
              <div>
                <label htmlFor="lv-to" className="mb-1 block text-[11px] font-black uppercase tracking-wide text-content-secondary">
                  {t("attendance.to")}
                </label>
                <Input id="lv-to" type="date" value={leaveForm.end_date} onChange={(e) => setLeaveForm({ ...leaveForm, end_date: e.target.value })} className="h-11 rounded-xl" />
              </div>
            </div>
            <div>
              <label htmlFor="lv-reason" className="mb-1 block text-[11px] font-black uppercase tracking-wide text-content-secondary">
                {t("attendance.reason")}
              </label>
              <textarea
                id="lv-reason"
                value={leaveForm.reason}
                onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                className="mt-1 min-h-[88px] w-full rounded-xl border border-line bg-raised p-3 text-sm font-medium"
                placeholder={t("attendance.reasonPlaceholder")}
              />
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => setShowLeaveForm(false)}>
                {t("attendance.cancel")}
              </Button>
              <Button className="h-11 flex-1 rounded-xl" onClick={handleCreateLeave}>
                {t("attendance.send")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AttendanceManagement;
