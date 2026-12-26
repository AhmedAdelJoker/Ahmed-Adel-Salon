import { Calendar } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { PageHeader, PremiumCard } from "@/components/shared/PremiumUI";
import { PageShell } from "@/components/shared/PageShell";
import SchedulePageSafe from "@/pages/cashier/Schedule";

import {
  SalonCapacityBanner,
  BookingsStatsGrid,
  BookingsHeaderActions,
  BookingsToolbar,
  BookingsBoardContent,
  BookingFormDialog,
  CancelBookingDialog,
} from "@/features/bookings/components";
import { BookingsProvider, useBookings } from "@/features/bookings/state/BookingsContext";
import { SavedViewsMenu } from "@/features/operational-reports";

/**
 * Unified appointments surface: ?view=list (cards/board) or ?view=timeline
 * (the former /schedule page, embedded). /bookings and /schedule redirect
 * here; the create/edit dialogs stay mounted for both surfaces.
 *
 * The page itself is pure composition: `BookingsProvider` owns the single
 * `useBookingsData` instance and every presentational component reads from
 * the context — no prop drilling through this file.
 */
export default function Bookings() {
  return (
    <BookingsProvider>
      <BookingsPage />
    </BookingsProvider>
  );
}

function BookingsPage() {
  const {
    connected,
    dateFilter,
    setDateFilter,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    activeTab,
    setActiveTab,
    quickFilter,
    setQuickFilter,
    searchTerm,
    setSearchTerm,
    selectedEmployeeId,
    setSelectedEmployeeId,
    viewMode,
    setViewMode,
  } = useBookings();
  const { t } = useTranslation("bookings");

  const [searchParams, setSearchParams] = useSearchParams();
  const surfaceView = searchParams.get("view") === "timeline" ? "timeline" : "list";
  const setSurfaceView = (v: string) => {
    // Functional update: the filter model also writes these params, and a
    // stale copy of the current params would drop its latest changes.
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v === "timeline") next.set("view", "timeline");
        else next.delete("view");
        return next;
      },
      { replace: true },
    );
  };

  return (
    <PageShell className="overflow-x-hidden">
      {/* ── HEADER WITH ALL ACTION TEXTS ALWAYS VISIBLE ── */}
      <PageHeader
        className={undefined}
        title={surfaceView === "timeline" ? t("page.titleTimeline") : t("page.title")}
        subtitle={surfaceView === "timeline" ? t("page.subtitleTimeline") : t("page.subtitle")}
        badge={connected ? t("page.badgeOn") : t("page.badgeOff")}
        icon={Calendar}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {surfaceView === "list" && (
              <SavedViewsMenu
              kind="bookings"
              current={{
                dateFilter,
                startDate,
                endDate,
                activeTab,
                quickFilter,
                searchTerm,
                selectedEmployeeId,
                viewMode,
              }}
              onApply={(payload) => {
                if (typeof payload.dateFilter === "string") setDateFilter(payload.dateFilter);
                if (typeof payload.startDate === "string") setStartDate(payload.startDate);
                if (typeof payload.endDate === "string") setEndDate(payload.endDate);
                if (typeof payload.activeTab === "string") setActiveTab(payload.activeTab);
                if (typeof payload.quickFilter === "string") setQuickFilter(payload.quickFilter);
                if (typeof payload.searchTerm === "string") setSearchTerm(payload.searchTerm);
                if (typeof payload.selectedEmployeeId === "string")
                  setSelectedEmployeeId(payload.selectedEmployeeId);
                if (payload.viewMode === "grid" || payload.viewMode === "board")
                  setViewMode(payload.viewMode);
                setSurfaceView("list");
              }}
            />
            )}
            <BookingsHeaderActions
              surfaceView={surfaceView}
              onSurfaceViewChange={setSurfaceView}
            />
          </div>
        }
      />

      {surfaceView === "timeline" ? (
        <SchedulePageSafe embedded />
      ) : (
        <>
      {/* ── SALON CAPACITY GAUGE ── */}
      <SalonCapacityBanner />

      {/* ── STATS OVERVIEW (CLICKABLE INTERACTIVE CARDS) ── */}
      <BookingsStatsGrid />

      {/* ── MAIN CONTENT CARD & TOOLBAR ── */}
      <PremiumCard noPadding className={undefined}>
        {/* Responsive Toolbar with Horizontal Scroll Support */}
        <BookingsToolbar />

        {/* View Grid / Board Content */}
        <BookingsBoardContent />
      </PremiumCard>
        </>
      )}

      {/* ── ADVANCED BOOKING MODAL (RESPONSIVE DIALOG) ── */}
      <BookingFormDialog />

      <CancelBookingDialog />
    </PageShell>
  );
}
