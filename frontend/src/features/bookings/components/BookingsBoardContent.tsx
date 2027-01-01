import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { formatCurrency, formatDate, formatTime12h } from "@/lib/core/utils";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Calendar, Clock, Edit3, Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getBookingCustomerName,
  timeOnly,
} from "@/features/bookings";
import BookingCardFull from "@/features/bookings/components/BookingCardFull";
import RescheduleBookingDialog from "@/features/bookings/components/RescheduleBookingDialog";
import { useBookings } from "@/features/bookings/state/BookingsContext";
import { useAuth } from "@/context/AuthContext";
import { canWriteBookings } from "@/features/bookings/utils/board";

export default function BookingsBoardContent() {
  const {
    appointmentsQuery,
    viewMode,
    filteredBookings,
    employees,
    openEdit,
    openCreate,
    handleChangeBookingStatus,
    handleActivateBooking,
    handleTransferToPOS,
    handleOpenCustomerProfile,
    handleRescheduleBooking,
    canEditBooking,
    actionLoading,
    handleDragStart,
    handleDrop,
    handleDragOver,
    resetFilters,
    setDetailBooking,
    selectedBookingIds,
    toggleBookingSelected,
  } = useBookings();
  const isLoading = appointmentsQuery.isLoading;
  const isError = appointmentsQuery.isError;
  const onRetry = () => void appointmentsQuery.refetch();
  const { t } = useTranslation("bookings");
  const { user } = useAuth();
  // Reassign-by-drag and multi-select are desk writes; barbers keep read +
  // their own status actions (APPT-19).
  const canWrite = canWriteBookings(user?.role);
  const [isRescheduleOpen, setIsRescheduleOpen] = useState(false);
  const [rescheduleBooking, setRescheduleBooking] = useState<any>(null);
  // Client-side pagination: the grid renders a fixed page of cards and lets
  // the cashier load more instead of mounting hundreds of cards at once.
  const PAGE_SIZE = 24;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  useEffect(() => setVisibleCount(PAGE_SIZE), [filteredBookings]);

  const handleRescheduleSave = (bookingId: string | number, newDate: string, newTime: string, barberId?: string | number) => {
    if (!rescheduleBooking) return;
    handleRescheduleBooking(rescheduleBooking, newDate, newTime, barberId);
    setRescheduleBooking(null);
    setIsRescheduleOpen(false);
  };

  return (
    <div className="p-4 sm:p-6">
        {isError ? (
          <EmptyState
            variant="section"
            icon={Calendar}
            title={t("board.loadFailedTitle")}
            message={t("board.loadFailedMessage")}
            action={
              onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-xs font-bold text-primary-foreground transition-colors hover:bg-accent-strong"
                >
                  {t("board.loadFailedRetry")}
                </button>
              ) : undefined
            }
          />
        ) : isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4 sm:gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="rounded-[2rem] border border-line bg-raised p-5 space-y-4"
              >
                <div className="flex items-center gap-3">
                  <Skeleton className="h-11 w-11 rounded-xl" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                </div>
                <div className="space-y-2 pt-2">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-5/6" />
                </div>
                <div className="flex gap-2 pt-2">
                  <Skeleton className="h-10 flex-1 rounded-xl" />
                  <Skeleton className="h-10 w-10 rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <motion.div
            key={viewMode}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            {viewMode === "grid" ? (
              <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 sm:gap-6">
                {filteredBookings.length === 0 ? (
                  <EmptyState
                    variant="section"
                    icon={Calendar}
                    title={t("board.gridEmptyTitle")}
                    message={t("board.gridEmptyMessage")}
                    action={
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <Button
                          onClick={() => openCreate()}
                          className="h-10 rounded-xl px-4 text-xs font-bold"
                        >
                          {t("header.newBooking")}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={resetFilters}
                          className="h-10 rounded-xl px-4 text-xs font-bold"
                        >
                          {t("toolbar.clearFilters")}
                        </Button>
                      </div>
                    }
                  />
                ) : (
                  filteredBookings.slice(0, visibleCount).map((b: any) => (
                    <BookingCardFull
                      key={b.id}
                      booking={b}
                      onEdit={() => openEdit(b)}
                      onStatus={handleChangeBookingStatus}
                      onActivate={handleActivateBooking}
                      onTransferToPOS={handleTransferToPOS}
                      onOpenCustomer={handleOpenCustomerProfile}
                      onReschedule={(booking: any) => {
                        setRescheduleBooking(booking);
                        setIsRescheduleOpen(true);
                      }}
                      onDetails={(booking: any) => setDetailBooking(booking)}
                      selected={selectedBookingIds.includes(b.id)}
                      onToggleSelect={canWrite ? toggleBookingSelected : undefined}
                      canEdit={canEditBooking(b)}
                      loading={actionLoading}
                    />
                  ))
                )}
              </div>

              {filteredBookings.length > visibleCount && (
                <div className="flex justify-center">
                  <button
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    className="h-10 px-6 rounded-xl bg-sunken text-content font-bold text-xs border border-line hover:border-accent hover:text-accent transition-all"
                    aria-label={t("board.showMoreAria", {
                      count: filteredBookings.length - visibleCount,
                    })}
                  >
                    {t("board.showMore", {
                      count: filteredBookings.length - visibleCount,
                    })}
                  </button>
                </div>
              )}
              </div>
            ) : (
              /* Board / Kanban View (snap-scroll on mobile, no double scroll) */
              <div className="flex gap-4 sm:gap-6 overflow-x-auto pb-4 custom-scrollbar snap-x snap-mandatory">
                {employees.map((emp: any) => {
                  const empBookings = filteredBookings.filter(
                    (b: any) => b.barber_id === emp.id,
                  );
                  const empRevenue = empBookings.reduce(
                    (sum: number, b: any) =>
                      sum + Number(b.total_estimated_price || 0),
                    0,
                  );
                  return (
                    <div
                      key={emp.id}
                      onDragOver={canWrite ? handleDragOver : undefined}
                      onDrop={canWrite ? (e) => handleDrop(e, emp.id) : undefined}
                      className="flex-shrink-0 w-[80vw] xs:w-72 sm:w-80 snap-center flex flex-col bg-sunken/40 p-4 rounded-[2rem] border border-line/60 transition-all hover:bg-sunken/70 shadow-sm h-[calc(100dvh-31rem)] min-h-[22rem]"
                    >
                      <div className="flex items-center justify-between p-2 border-b border-line/40 pb-3 shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                          <EmployeeAvatar
                            name={emp.display_name || emp.full_name}
                            size="sm"
                            imageUrl={undefined}
                            role={undefined}
                            className={undefined}
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="text-xs font-bold text-content truncate">
                              {emp.display_name || emp.full_name}
                            </span>
                            <span className="text-label-sm font-bold text-content-secondary">
                              {t("board.bookingsCount", {
                                count: empBookings.length,
                              })}
                            </span>
                          </div>
                        </div>
                        <Badge
                          variant="outline"
                          className="bg-raised text-label-sm font-bold shrink-0"
                        >
                          {empBookings.length}
                        </Badge>
                      </div>

                      <div className="space-y-3 flex-1 overflow-y-auto custom-scrollbar p-1 min-h-0">
                        {empBookings.length === 0 ? (
                          <EmptyState variant="section" icon={Clock} title={t("board.kanbanEmpty")} />
                        ) : (
                          empBookings.map((b: any) => (
                            <div
                              key={b.id}
                              draggable={canWrite}
                              tabIndex={0}
                              data-appointment-card="true"
                              data-appointment-id={b.id}
                              onDragStart={
                                canWrite
                                  ? (e) => handleDragStart(e, b.id)
                                  : undefined
                              }
                              className="bg-raised p-4 rounded-2xl border border-line shadow-sm cursor-grab active:cursor-grabbing transition-all hover:shadow-md group relative space-y-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                            >
                              <div className="flex justify-between items-start gap-2">
                                <span className="text-xs font-bold text-content break-words min-w-0">
                                  {getBookingCustomerName(b)}
                                </span>
                                <Badge className="text-label-sm font-bold h-5 px-2 bg-accent text-content-on-accent border-none shrink-0 dir-ltr">
                                  {formatTime12h(timeOnly(b.appointment_time))}
                                </Badge>
                              </div>

                              <div className="flex items-center justify-between text-content-secondary text-label-sm font-bold border-t border-b border-line/30 py-2 gap-2">
                                <span className="flex items-center gap-1 min-w-0 truncate">
                                  <Calendar size={12} /> {formatDate(b.appointment_date)}
                                </span>
                                <span className="flex items-center gap-1 text-accent shrink-0">
                                  <Clock size={12} />{" "}
                                  {b.total_estimated_duration_minutes || 30}{" "}
                                  {t("card.minutesShort")}
                                </span>
                              </div>

                              <div className="flex justify-between items-center gap-2 pt-1">
                                <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto custom-scrollbar min-w-0">
                                  {b.services?.map((s: any, i: number) => (
                                    <span
                                      key={i}
                                      className="text-label-sm font-bold px-2 py-0.5 bg-sunken rounded-md text-content-secondary"
                                    >
                                      {s.service_name_snapshot ||
                                        t("card.service")}
                                    </span>
                                  ))}
                                </div>
                                <button
                                  onClick={() => setDetailBooking(b)}
                                  className="p-1.5 rounded-lg bg-sunken text-content-secondary hover:bg-accent hover:text-content-on-accent transition-all shrink-0"
                                  title={t("details.openAria")}
                                  aria-label={t("details.openAria")}
                                >
                                  <Eye size={13} />
                                </button>
                                <button
                                  onClick={() => openEdit(b)}
                                  className="p-1.5 rounded-lg bg-sunken text-content-secondary hover:bg-accent hover:text-content-on-accent transition-all shrink-0"
                                  title={t("card.edit")}
                                  aria-label={t("card.edit")}
                                >
                                  <Edit3 size={13} />
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="pt-3 mt-1 border-t border-line/40 flex items-center justify-between text-label-sm font-bold text-content-secondary shrink-0">
                        <span>{t("board.expectedRevenue")}</span>
                        <span className="text-accent tabular-nums">
                          {formatCurrency(empRevenue)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}

      <RescheduleBookingDialog
        open={isRescheduleOpen}
        onOpenChange={setIsRescheduleOpen}
        booking={rescheduleBooking}
        employees={employees}
        onSave={handleRescheduleSave}
        saving={actionLoading === `${rescheduleBooking?.id}-reschedule`}
      />
    </div>
  );
}