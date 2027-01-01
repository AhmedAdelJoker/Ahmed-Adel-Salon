import {
  useBarberDashboard,
  SalaryHighlight,
  DashboardStats,
  QueueTab,
  PerformanceTab,
  PremiumHome,
} from "@/features/barber-dashboard";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Zap, Scissors, BarChart3, CalendarDays, RefreshCw, Play } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/shared/AsyncState";
import { PageShell } from "@/components/shared/PageShell";
import { barberService } from "@/services/barberService";
import { usePreferences } from "@/context/PreferencesContext";
import {
  elapsedSecondsFrom,
  formatTime,
  type TimerSnapshot,
} from "@/features/barber-workstation";

const BarberDashboard = () => {
  const { t } = useTranslation("dashboards");
  const navigate = useNavigate();
  // Design variant is a per-device choice (localStorage), default enterprise.
  // Both variants share the header, the hook and the timer state below.
  const { barberHomeStyle } = usePreferences();
  const {
    user,
    stats,
    projectedSalary,
    performanceData,
    activeTab,
    setActiveTab,
    fetchDashboardData,
    handleStatusChange,
    queueRows,
    waitingCount,
    completedCount,
    totalRevenue,
    totalServices,
    loading,
    loadError,
  } = useBarberDashboard();

  /**
   * The job currently being served, surfaced above the tabs (Design A hero).
   *
   * The queue rows carry the booked clock time, not `started_at`, so when a
   * row is in service we fetch its detail once and tick the elapsed time
   * from the server timer fields — a paused job shows the frozen total
   * instead of a clock that restarted at zero.
   */
  const inServiceRow = queueRows.find(
    (row) => row.status === "in-service" || row.status === "in_progress",
  );
  const [timerSnapshot, setTimerSnapshot] = useState<TimerSnapshot | null>(null);

  useEffect(() => {
    if (!inServiceRow?.id) {
      setTimerSnapshot(null);
      return;
    }
    let alive = true;
    barberService
      .getAppointmentById(inServiceRow.id)
      .then((res) => {
        if (alive) setTimerSnapshot(((res as any)?.data ?? null) as TimerSnapshot | null);
      })
      .catch(() => {
        if (alive) setTimerSnapshot(null);
      });
    return () => {
      alive = false;
    };
  }, [inServiceRow?.id]);

  const [nowTick, setNowTick] = useState(() => Date.now());
  const timerPausedNow = Boolean(timerSnapshot?.timer_paused_at);
  useEffect(() => {
    if (!timerSnapshot?.started_at || timerPausedNow) return;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [timerSnapshot?.started_at, timerPausedNow]);

  // A failed load used to render an empty queue, which the barber reads as
  // "no customers waiting" rather than "the request failed".
  if (loadError && !loading) {
    return (
      <div className="mx-auto max-w-7xl px-3 pt-4 sm:px-4 lg:px-6">
        <ErrorState
          title={t("barber.loadFailedTitle")}
          message={loadError}
          onRetry={fetchDashboardData}
        />
      </div>
    );
  }

  return (
    <div>
      <PageShell contained>
        {/* Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="h-12 w-12 sm:h-14 sm:w-14 shrink-0 bg-gradient-to-br from-accent to-accent/70 rounded-2xl flex items-center justify-center shadow-lg">
              <Scissors className="text-inverse w-6 h-6 sm:w-7 sm:h-7" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-black text-content tracking-tight truncate">
                {t("barber.welcome", {
                  name: user?.full_name || t("barber.welcomeFallback"),
                })}
              </h1>
              <p className="text-[11px] sm:text-sm text-content-secondary font-bold">
                {t("barber.subtitle")}
              </p>
            </div>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            {/* The one jump to the full schedule surface, after the in-page
                schedule tab was removed above. */}
            <Button
              variant="outline"
              className="h-11 flex-1 sm:flex-none rounded-xl px-4 text-xs font-black"
              onClick={() => navigate("/barber/bookings")}
            >
              <CalendarDays size={14} className="ms-1.5" />
              {t("barber.actions.myBookings")}
            </Button>
            <Badge
              className={
                stats.isCheckedIn
                  ? "flex-1 sm:flex-none justify-center h-11 px-4 rounded-xl bg-success-soft text-success border-none font-black text-[11px] gap-2"
                  : stats.presenceStatus === "break"
                    ? "flex-1 sm:flex-none justify-center h-11 px-4 rounded-xl bg-warning-soft text-warning border-none font-black text-[11px] gap-2"
                    : "flex-1 sm:flex-none justify-center h-11 px-4 rounded-xl bg-sunken text-content-secondary border-none font-black text-[11px] gap-2"
              }
            >
              <div
                className={
                  stats.isCheckedIn
                    ? "h-2 w-2 rounded-full bg-success animate-pulse"
                    : stats.presenceStatus === "break"
                      ? "h-2 w-2 rounded-full bg-warning"
                      : "h-2 w-2 rounded-full bg-content-secondary"
                }
              />
              {stats.isCheckedIn
                ? t("barber.presenceCheckedIn")
                : stats.presenceStatus === "break"
                  ? t("barber.presenceBreak")
                  : stats.presenceStatus === "out"
                    ? t("barber.presenceEnded")
                    : t("barber.presenceNotCheckedIn")}
            </Badge>
            <Button
              variant="outline"
              size="icon"
              className="h-11 w-11 shrink-0 rounded-xl"
              onClick={fetchDashboardData}
              aria-label={t("shared.refreshData")}
              title={t("shared.refreshData")}
            >
              <RefreshCw size={16} />
            </Button>
          </div>
        </div>

        {barberHomeStyle === "premium" ? (
          <PremiumHome
            stats={stats}
            queueRows={queueRows}
            waitingCount={waitingCount}
            performanceData={performanceData}
            timerSnapshot={timerSnapshot}
            nowTick={nowTick}
            navigate={navigate}
          />
        ) : (
          <>
        {/* Projected Salary Highlight */}
        <SalaryHighlight projectedSalary={projectedSalary} />

        {/* Stats Cards */}
        <DashboardStats stats={stats} />

        {/* Current job (Design A hero): the one thing on the chair right now,
            above the tabs, with the live server timer and a single tap into
            the workstation. Renders only while a job is actually in service. */}
        {inServiceRow && (
          <div className="rounded-2xl border border-accent/30 bg-accent/5 p-4 sm:p-5 shadow-soft">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/15">
                  <Scissors size={22} className="text-accent" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-base font-black text-content">
                    {inServiceRow.customer_name || t("barber.queue.walkInCustomer")}
                  </p>
                  <p className="truncate text-xs font-bold text-content-secondary">
                    {inServiceRow.service_name || t("barber.queue.salonService")}
                    {inServiceRow.start_time ? ` · ${inServiceRow.start_time}` : ""}
                  </p>
                  <Badge className="mt-1.5 h-5 border-none bg-info-soft px-2 text-[10px] font-black text-info">
                    {timerPausedNow
                      ? t("barber.currentJob.paused")
                      : t("barber.currentJob.inService")}
                  </Badge>
                </div>
              </div>
              <div className="flex items-center gap-4">
                {timerSnapshot?.started_at && (
                  <span
                    className="font-mono text-3xl font-black tabular-nums text-content"
                    aria-live="off"
                  >
                    {formatTime(elapsedSecondsFrom(timerSnapshot, nowTick))}
                  </span>
                )}
                <Button
                  className="h-11 shrink-0 rounded-xl px-5 text-xs font-black"
                  onClick={() =>
                    navigate(`/barber/workstation?appointmentId=${inServiceRow.id}`)
                  }
                >
                  <Play size={14} className="ms-1.5" />
                  {t("barber.currentJob.openWorkstation")}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Main Content Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="grid w-full grid-cols-2 rounded-2xl bg-raised border border-line p-1">
            <TabsTrigger
              value="queue"
              className="min-h-11 rounded-xl font-black text-[11px] sm:text-xs data-[state=active]:bg-accent data-[state=active]:text-white"
            >
              <Zap size={14} className="ms-1.5" /> {t("barber.tabs.queue")}
            </TabsTrigger>
            <TabsTrigger
              value="performance"
              className="min-h-11 rounded-xl font-black text-[11px] sm:text-xs data-[state=active]:bg-accent data-[state=active]:text-white"
            >
              <BarChart3 size={14} className="ms-1.5" /> {t("barber.tabs.performance")}
            </TabsTrigger>
            {/* "جدولي" tab removed: it rendered the shop's business hours
                (business_settings) under a label the barber reads as their
                own schedule, and its appointment list duplicated the queue
                above. /barber/bookings is the one schedule surface, and my
                own weekly hours live on /barber/availability. */}
          </TabsList>

          {/* Queue Tab */}
          <TabsContent value="queue" className="space-y-4">
            <QueueTab
              queueRows={queueRows}
              waitingCount={waitingCount}
              completedCount={completedCount}
              fetchDashboardData={fetchDashboardData}
              handleStatusChange={handleStatusChange}
            />
          </TabsContent>

          {/* Performance Tab */}
          <TabsContent value="performance" className="space-y-4">
            <PerformanceTab
              performanceData={performanceData}
              totalRevenue={totalRevenue}
              totalServices={totalServices}
            />
          </TabsContent>
          </Tabs>
          </>
        )}
      </PageShell>
    </div>
  );
};
export default BarberDashboard;
