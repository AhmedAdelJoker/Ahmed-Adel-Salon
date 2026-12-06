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
import { useBookingsData } from "@/features/bookings/hooks/useBookingsData";
import { SavedViewsMenu } from "@/features/operational-reports";

export default function Bookings() {
  const {
    navigate,
    location,
    socket,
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
    refreshing,
    lastUpdated,
    bookings,
    employees,
    services,
    categories,
    appointmentsQuery,
    salonCapacity,
    stats,
    tabCounts,
    filteredBookings,
    invalidateAppointments,
    refreshBookings,
    phoneInputRef,
    searchInputRef,
    isModalOpen,
    setIsModalOpen,
    isCancelDialogOpen,
    setIsCancelDialogOpen,
    bookingToCancel,
    setBookingToCancel,
    cancellationReason,
    setCancellationReason,
    editingBooking,
    setEditingBooking,
    saving,
    setSaving,
    actionLoading,
    setActionLoading,
    duplicateBooking,
    setDuplicateBooking,
    viewMode,
    setViewMode,
    formData,
    setFormData,
    customerMode,
    setCustomerMode,
    foundCustomer,
    setFoundCustomer,
    conflictMsg,
    setConflictMsg,
    selectedServiceCategory,
    setSelectedServiceCategory,
    customerSuggestions,
    setCustomerSuggestions,
    availableSlots,
    setAvailableSlots,
    slotsError,
    groupedServices,
    handleTransferToPOS,
    handleOpenCustomerProfile,
    handleActivateBooking,
    handleRescheduleBooking,
    canEditBooking,
    isBookingLate,
    handleDragStart,
    handleDrop,
    handleDragOver,
    handleChangeBookingStatus,
    confirmCancellation,
    checkConflict,
    checkCustomerDuplicate,
    fetchAvailableSlots,
    calculateEndTime,
    handlePhoneSearch,
    onPhoneChange,
    selectSuggestedCustomer,
    handleSaveBooking,
    openCreate,
    openEdit,
  } = useBookingsData();
  const { t } = useTranslation("bookings");

  // Unified appointments surface: ?view=list (cards/board) or ?view=timeline
  // (the former /schedule page, embedded). /bookings and /schedule redirect
  // here; the create/edit dialogs below stay mounted for both surfaces.
  const [searchParams, setSearchParams] = useSearchParams();
  const surfaceView = searchParams.get("view") === "timeline" ? "timeline" : "list";
  const setSurfaceView = (v: string) => {
    const next = new URLSearchParams(searchParams);
    if (v === "timeline") next.set("view", "timeline");
    else next.delete("view");
    setSearchParams(next, { replace: true });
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
            <BookingsHeaderActions
              viewMode={viewMode}
              setViewMode={setViewMode}
              onNavigate={navigate}
              onCreate={openCreate}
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
      <SalonCapacityBanner salonCapacity={salonCapacity} />

      {/* ── STATS OVERVIEW (CLICKABLE INTERACTIVE CARDS) ── */}
      <BookingsStatsGrid
        stats={stats}
        setActiveTab={setActiveTab}
        setQuickFilter={setQuickFilter}
      />

      {/* ── MAIN CONTENT CARD & TOOLBAR ── */}
      <PremiumCard noPadding className={undefined}>
        {/* Responsive Toolbar with Horizontal Scroll Support */}
        <BookingsToolbar
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          selectedEmployeeId={selectedEmployeeId}
          setSelectedEmployeeId={setSelectedEmployeeId}
          employees={employees}
          dateFilter={dateFilter}
          setDateFilter={setDateFilter}
          startDate={startDate}
          setStartDate={setStartDate}
          endDate={endDate}
          setEndDate={setEndDate}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          quickFilter={quickFilter}
          setQuickFilter={setQuickFilter}
          tabCounts={tabCounts}
          connected={connected}
          lastUpdated={lastUpdated}
          refreshing={refreshing}
          refreshBookings={refreshBookings}
          searchInputRef={searchInputRef}
        />

        {/* View Grid / Board Content */}
        <BookingsBoardContent
          isLoading={appointmentsQuery.isLoading}
          isError={appointmentsQuery.isError}
          onRetry={() => void appointmentsQuery.refetch()}
          viewMode={viewMode}
          filteredBookings={filteredBookings}
          employees={employees}
          openEdit={openEdit}
          handleChangeBookingStatus={handleChangeBookingStatus}
          handleActivateBooking={handleActivateBooking}
          handleTransferToPOS={handleTransferToPOS}
          handleOpenCustomerProfile={handleOpenCustomerProfile}
          handleRescheduleBooking={handleRescheduleBooking}
          canEditBooking={canEditBooking}
          actionLoading={actionLoading}
          handleDragStart={handleDragStart}
          handleDrop={handleDrop}
          handleDragOver={handleDragOver}
        />
      </PremiumCard>
        </>
      )}

      {/* ── ADVANCED BOOKING MODAL (RESPONSIVE DIALOG) ── */}
      <BookingFormDialog
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        editingBooking={editingBooking}
        formData={formData}
        setFormData={setFormData}
        customerMode={customerMode}
        foundCustomer={foundCustomer}
        customerSuggestions={customerSuggestions}
        duplicateBooking={duplicateBooking}
        conflictMsg={conflictMsg}
        availableSlots={availableSlots}
        slotsError={slotsError}
        employees={employees}
        services={services}
        categories={categories}
        groupedServices={groupedServices}
        selectedServiceCategory={selectedServiceCategory}
        setSelectedServiceCategory={setSelectedServiceCategory}
        onPhoneChange={onPhoneChange}
        selectSuggestedCustomer={selectSuggestedCustomer}
        checkConflict={checkConflict}
        checkCustomerDuplicate={checkCustomerDuplicate}
        fetchAvailableSlots={fetchAvailableSlots}
        calculateEndTime={calculateEndTime}
        onSave={handleSaveBooking}
        saving={saving}
        phoneInputRef={phoneInputRef}
      />

      <CancelBookingDialog
        open={isCancelDialogOpen}
        onOpenChange={setIsCancelDialogOpen}
        bookingToCancel={bookingToCancel}
        cancellationReason={cancellationReason}
        setCancellationReason={setCancellationReason}
        onConfirm={confirmCancellation}
        saving={saving}
      />
    </PageShell>
  );
}