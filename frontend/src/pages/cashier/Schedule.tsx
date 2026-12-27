import {
  DndContext,
  DragOverlay,
  closestCorners,
} from "@dnd-kit/core";
import { Fragment } from "react";
import type { ElementType } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { PageShell } from "@/components/shared/PageShell";
import InlineNotice from "@/components/shared/InlineNotice";
import { cn } from "@/lib/core/utils";

import Toolbar from "@/pages/cashier/schedule/Toolbar";
import { SavedViewsMenu } from "@/features/operational-reports";
import { slotLabelToTime24 } from "@/pages/cashier/schedule/scheduleUtils";
import ScheduleStatsBar from "@/pages/cashier/schedule/ScheduleStatsBar";
import DayBoard from "@/pages/cashier/schedule/DayBoard";
import WeekBoard from "@/pages/cashier/schedule/WeekBoard";
import ListView from "@/pages/cashier/schedule/ListView";
import ScheduleModal from "@/pages/cashier/schedule/ScheduleModal";
import AgendaPanel from "@/pages/cashier/schedule/AgendaPanel";
import { ContentPanel, PageHeader } from "@/components/shared/PremiumUI";
import { CalendarDays } from "lucide-react";

import {
  useSchedule,
  ScheduleHeaderActions,
  ScheduleLoadingSkeleton,
  ScheduleDragPreview,
} from "@/features/schedule";

// Same transition for every view; vertical (direction-agnostic) rather than
// horizontal so it never reverses in Arabic/RTL.
const VIEW_MOTION = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] as const },
};

function SchedulePage({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate();
  const { t } = useTranslation("schedule");
  const reduceMotion = useReducedMotion();
  const viewMotion = reduceMotion
    ? {
        initial: false as const,
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: 0 },
      }
    : VIEW_MOTION;
  const {
    selectedDate,
    setSelectedDate,
    appointments,
    barbers,
    loading,
    loadError,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    viewMode,
    setViewMode,
    barberFilter,
    setBarberFilter,
    range,
    setRange,
    sidebarOpen,
    setSidebarOpen,
    draggingId,
    selectedAppointment,
    setSelectedAppointment,
    lastUpdated,
    rangeConfig,
    filteredAppointments,
    barbersWithAppointments,
    stats,
    draggedAppointment,
    hasActiveFilters,
    loadData,
    handleDragStart,
    handleDragEnd,
    handleDragCancel,
    sensors,
    handleExport,
    handleClearFilters,
    isConnected,
  } = useSchedule();

  // Create-at-slot: clicking (or Enter on) an empty slot opens the unified
  // appointments create dialog prefilled with that date/barber/time.
  const handleCreateAtSlot = (barberId: string | number, slot: string) => {
    navigate("/appointments?view=list", {
      state: {
        createAtSlot: {
          date: selectedDate,
          barberId,
          time: slotLabelToTime24(slot),
        },
      },
    });
  };

  // Embedded in /appointments, the host already renders PageShell: rendering
  // a second one doubled the padding and container. Use a plain fragment.
  const Shell = (embedded ? Fragment : PageShell) as ElementType;
  const shellProps: Record<string, unknown> = embedded
    ? {}
    : { className: "relative" };

  return (
    <Shell {...shellProps}>
      {!embedded && (
        <PageHeader
          title={t("page.title")}
          subtitle={t("page.subtitle")}
          icon={CalendarDays}
          actions={
            <ScheduleHeaderActions
              onBackToBookings={() => navigate("/appointments?view=list")}
              onNewBooking={() =>
                navigate("/appointments?view=list", {
                  state: {
                    createAtSlot: {
                      date: selectedDate,
                      barberId: barberFilter === "all" ? undefined : barberFilter,
                    },
                  },
                })
              }
            />
          }
        />
      )}

      <ScheduleStatsBar stats={stats} />

      {loadError && !loading && (
        <InlineNotice tone="error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 text-xs font-bold">{loadError}</span>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex h-9 shrink-0 items-center rounded-lg border border-danger/30 bg-raised px-3 text-label-sm font-black text-danger transition-colors hover:bg-danger/10"
            >
              {t("toasts.retry")}
            </button>
          </div>
        </InlineNotice>
      )}

      <ContentPanel noPadding className="overflow-hidden">
        <div className="p-4 sm:p-5">
          <Toolbar
            search={search}
            setSearch={setSearch}
            barberFilter={barberFilter}
            setBarberFilter={setBarberFilter}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            barbers={barbers}
            selectedDate={selectedDate}
            setSelectedDate={setSelectedDate}
            viewMode={viewMode}
            setViewMode={setViewMode}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={handleClearFilters}
            onExport={handleExport}
            live={isConnected}
            lastUpdated={lastUpdated}
            onRefresh={loadData}
            range={range}
            setRange={setRange}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((o) => !o)}
            savedViews={
              <SavedViewsMenu
                kind="appointments"
                current={{
                  selectedDate,
                  viewMode,
                  statusFilter,
                  barberFilter,
                  range,
                  search,
                }}
                onApply={(payload) => {
                  if (typeof payload.selectedDate === "string")
                    setSelectedDate(payload.selectedDate);
                  if (
                    payload.viewMode === "day" ||
                    payload.viewMode === "week" ||
                    payload.viewMode === "list"
                  )
                    setViewMode(payload.viewMode);
                  if (typeof payload.statusFilter === "string")
                    setStatusFilter(payload.statusFilter);
                  if (typeof payload.barberFilter === "string")
                    setBarberFilter(payload.barberFilter);
                  if (typeof payload.range === "string") setRange(payload.range);
                  if (typeof payload.search === "string") setSearch(payload.search);
                }}
              />
            }
          />
        </div>
      </ContentPanel>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <ContentPanel
            title={t("contentPanel.title")}
            subtitle={
              viewMode === "day"
                ? t("contentPanel.subtitleDay")
                : viewMode === "week"
                  ? t("contentPanel.subtitleWeek")
                  : t("contentPanel.subtitleList")
            }
            noPadding
            className={cn("min-w-0")}
          >
            <div className="p-3 sm:p-4">
              <AnimatePresence mode="wait">
                {loading ? (
                  <motion.div key="loading" {...viewMotion}>
                    <ScheduleLoadingSkeleton />
                  </motion.div>
                ) : (
                  <motion.div
                    key={`${viewMode}-${selectedDate}-${range}`}
                    {...viewMotion}
                  >
                    {viewMode === "day" && (
                      <DayBoard
                        slots={rangeConfig.slots}
                        barbers={barbersWithAppointments}
                        operatingHours={rangeConfig}
                        onDrop={handleCreateAtSlot}
                        draggingId={draggingId}
                        isDraggingAny={!!draggingId}
                        onOpenDetails={setSelectedAppointment}
                      />
                    )}
                    {viewMode === "week" && (
                      <WeekBoard
                        appointments={filteredAppointments}
                        selectedDate={selectedDate}
                        onOpenDetails={setSelectedAppointment}
                      />
                    )}
                    {viewMode === "list" && (
                      <ListView
                        appointments={filteredAppointments}
                        selectedDate={selectedDate}
                        onOpenDetails={setSelectedAppointment}
                      />
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </ContentPanel>

          {sidebarOpen && (
            <AnimatePresence>
              <motion.div
                key="sidebar"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="min-w-0"
              >
                <AgendaPanel
                  selectedDate={selectedDate}
                  onSelectDay={setSelectedDate}
                  appointments={appointments}
                  barbers={barbers}
                  onOpenDetails={setSelectedAppointment}
                  isDragActive={!!draggingId}
                  onClose={() => setSidebarOpen(false)}
                />
              </motion.div>
            </AnimatePresence>
          )}
        </div>

        <DragOverlay dropAnimation={null}>
          <ScheduleDragPreview appointment={draggedAppointment} />
        </DragOverlay>
      </DndContext>

      <ScheduleModal
        appointment={selectedAppointment}
        onClose={() => setSelectedAppointment(null)}
        onEdit={() => {
          setSelectedAppointment(null);
          loadData();
        }}
        onCancel={() => {
          setSelectedAppointment(null);
          loadData();
        }}
        onTransferPOS={() => {
          setSelectedAppointment(null);
          loadData();
        }}
        onStatusChange={() => {
          setSelectedAppointment(null);
          loadData();
        }}
      />
    </Shell>
  );
}

export default function SchedulePageSafe({ embedded = false }: { embedded?: boolean }) {
  return (
    <ErrorBoundary>
      <SchedulePage embedded={embedded} />
    </ErrorBoundary>
  );
}
