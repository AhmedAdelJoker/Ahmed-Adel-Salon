import { useState } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Edit3,
  CheckSquare,
  Square,
  ExternalLink,
  Eye,
  MessageCircle,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import {
  cn,
  formatCurrency,
  formatDate,
  formatTime12h,
} from "@/lib/core/utils";
import { useAuth } from "@/context/AuthContext";
import {
  TODAY,
  canUsePOS,
  normalizeStatus,
  timeOnly,
  getExpectedEndTime,
  statusConfig,
  getBookingCustomerName,
  sendWhatsAppMessage,
} from "@/features/bookings";

/* ── REDESIGNED BOOKING CARD WITH EXPANDABLE SERVICES & ZERO DATA LOSS ── */
export default function BookingCardFull({
  booking,
  onEdit,
  onStatus,
  onActivate,
  onTransferToPOS,
  onOpenCustomer,
  onReschedule,
  onDetails,
  onToggleSelect,
  selected,
  canEdit,
  loading,
}: any) {
  const { t } = useTranslation("bookings");
  const { user } = useAuth();
  const canPOS = canUsePOS(user?.role);
  const [showAllServices, setShowAllServices] = useState(false);
  const config = statusConfig(booking.status);
  const status = normalizeStatus(booking.status);
  const isOnline = booking.booking_source === "online";

  const isToday = booking.appointment_date === TODAY;
  const now = new Date();
  const [h, m] = String(booking.appointment_time || "").split(":");
  const apptTime = new Date();
  apptTime.setHours(parseInt(h || "0"), parseInt(m || "0"), 0);

  const diffMinutes = Math.round((apptTime.getTime() - now.getTime()) / (1000 * 60));
  const isLate =
    isToday &&
    diffMinutes < 0 &&
    (status === "WAITING" || status === "CONFIRMED");
  const isLateHour = isLate && Math.abs(diffMinutes) > 60; // More than 1 hour late
  const isSoon =
    isToday &&
    diffMinutes > 0 &&
    diffMinutes <= 15 &&
    (status === "WAITING" || status === "CONFIRMED");

  const duration = booking.total_estimated_duration_minutes || 30;
  const expectedEnd = formatTime12h(
    getExpectedEndTime(timeOnly(booking.appointment_time), duration),
  );
  const servicesList = booking.services || [];

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      tabIndex={0}
      data-appointment-card="true"
      data-appointment-id={booking.id}
      className={cn(
        "group relative bg-raised border border-line rounded-3xl p-4 sm:p-5 transition-all duration-300 hover:shadow-premium hover:border-accent/30 flex flex-col justify-between gap-3.5 overflow-x-hidden overflow-y-visible min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        isLateHour &&
          "bg-danger/[0.05] border-danger-line ring-2 ring-danger/30",
        isLate &&
          !isLateHour &&
          "bg-danger/[0.03] border-danger-line ring-1 ring-danger/20",
        isSoon &&
          "bg-warning/[0.03] border-warning-line shadow-[0_0_30px_rgba(245,158,11,0.08)]",
      )}
    >
      {/* Late Warning Banner */}
      {isLateHour && (
        <div className="absolute top-0 left-0 right-0 bg-danger text-white text-label-sm font-bold text-center py-1 rounded-t-3xl">
          {t("card.lateBanner")}
        </div>
      )}
      {/* Background Glow */}
      <div
        className={cn(
          "absolute top-0 right-0 w-28 h-28 blur-2xl opacity-10 transition-all duration-500 group-hover:opacity-25 -mr-10 -mt-10 rounded-full pointer-events-none",
          isOnline ? "bg-info" : "bg-accent",
        )}
      />

      {/* Row 1: Customer Header & Direct Links */}
      <div className="flex items-start justify-between gap-2 relative z-10">
        {onToggleSelect && (
          <button
            type="button"
            onClick={() => onToggleSelect(booking.id)}
            aria-pressed={!!selected}
            aria-label={t("bulk.selectAria")}
            className={cn(
              "mt-0.5 shrink-0 rounded-lg p-0.5 transition-colors",
              selected
                ? "text-accent"
                : "text-content-secondary/50 hover:text-content",
            )}
          >
            {selected ? <CheckSquare size={16} /> : <Square size={16} />}
          </button>
        )}
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => onOpenCustomer(booking.customer_id)}
              className="text-sm sm:text-base font-bold text-content group-hover:text-accent transition-colors cursor-pointer flex items-center gap-1 text-start min-w-0"
              aria-label={t("card.viewCustomerAria", {
                name: getBookingCustomerName(booking),
              })}
              title={t("card.viewCustomerTitle")}
            >
              <span className="break-words leading-snug">
                {getBookingCustomerName(booking)}
              </span>
              <ExternalLink
                size={12}
                className="opacity-0 group-hover:opacity-100 transition-opacity text-accent shrink-0"
              />
            </button>
          </div>

          {/* Phone & WhatsApp Quick Menu */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-content-secondary dir-ltr text-right">
              {booking.customer_phone || t("card.phoneUnavailable")}
            </span>

            {booking.customer_phone && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="h-6 px-2 rounded-full bg-success-bg text-success hover:bg-success hover:text-white transition-all flex items-center gap-1 text-label-sm font-bold shadow-sm"
                    title={t("card.whatsappAria")}
                    aria-label={t("card.whatsappAria")}
                  >
                    <MessageCircle size={12} />
                    <span>{t("card.whatsapp")}</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="rounded-2xl p-1.5 shadow-premium border-line"
                >
                  <DropdownMenuItem
                    onClick={() => sendWhatsAppMessage(booking, "reminder")}
                    className="text-xs font-bold cursor-pointer py-2 flex items-center gap-2"
                  >
                    <Clock size={14} className="text-warning" />
                    <span>{t("card.reminder")}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => sendWhatsAppMessage(booking, "confirm")}
                    className="text-xs font-bold cursor-pointer py-2 flex items-center gap-2"
                  >
                    <CheckCircle2 size={14} className="text-success" />
                    <span>{t("card.confirm")}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => sendWhatsAppMessage(booking, "thank_you")}
                    className="text-xs font-bold cursor-pointer py-2 flex items-center gap-2"
                  >
                    <Sparkles size={14} className="text-accent" />
                    <span>{t("card.thankYou")}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {/* Source Badge & Late Alert Badge */}
        <div className="flex flex-col items-end gap-1 shrink-0">
          {isOnline && (
            <Badge
              variant="outline"
              className="text-label-sm font-bold text-info-content bg-info-bg border-info-line px-2 h-5"
            >
              {t("card.online")}
            </Badge>
          )}
          {isLate && (
            <Badge className="text-label-sm font-bold bg-danger text-white border-none px-1.5 h-4 motion-safe:animate-pulse">
              {t("card.lateMinutes", { minutes: Math.abs(diffMinutes) })}
            </Badge>
          )}
        </div>
      </div>

      {/* Row 2: Structured Timing Pill & Date */}
      <div className="space-y-1">
        <div
          className={cn(
            "flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold border transition-all dir-ltr gap-2",
            isLate
              ? "bg-danger text-white border-danger-line shadow-md"
              : "bg-sunken/70 border-line/60 text-content",
          )}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Clock
              size={13}
              className={isLate ? "text-white" : "text-accent"}
            />
            <span className="whitespace-nowrap">
              {formatTime12h(timeOnly(booking.appointment_time))}
            </span>
            <span className="opacity-50 shrink-0">→</span>
            <span className="whitespace-nowrap">{expectedEnd}</span>
          </div>
          <span className="text-label-sm opacity-70 dir-rtl shrink-0">
            ({duration} {t("card.minutesShort")})
          </span>
        </div>
        <div className="flex justify-between items-center text-label-sm font-bold text-content-secondary px-1 gap-2">
          <span className="flex items-center gap-1 min-w-0 truncate">
            <Calendar size={11} /> {formatDate(booking.appointment_date)}
          </span>
          {booking.total_estimated_price > 0 && (
            <span className="text-accent font-bold tabular-nums shrink-0">
              {formatCurrency(booking.total_estimated_price)}
            </span>
          )}
        </div>
      </div>

      {/* Row 3: ALL Services List (Scrollable / Expandable - NO Hidden Services!) */}
      <div className="space-y-1 relative z-10 min-w-0">
        <div
          className={cn(
            "flex flex-wrap gap-1.5 transition-all",
            !showAllServices && servicesList.length > 3
              ? "max-h-24 overflow-y-auto custom-scrollbar p-0.5"
              : "max-h-none",
          )}
        >
          {servicesList.map((s: any, i: number) => (
            <Badge
              key={i}
              variant="secondary"
              className="rounded-lg py-0.5 px-2 bg-sunken border border-line/40 text-label-sm font-bold text-content-secondary h-6 flex items-center"
            >
              {s.service_name_snapshot || t("card.service")}
            </Badge>
          ))}
        </div>

        {servicesList.length > 3 && (
          <button
            onClick={() => setShowAllServices(!showAllServices)}
            aria-expanded={showAllServices}
            className="text-label-sm font-bold text-accent hover:underline flex items-center gap-0.5 pt-0.5"
          >
            {showAllServices ? (
              <>
                <span>{t("card.showLess")}</span> <ChevronUp size={10} />
              </>
            ) : (
              <>
                <span>{t("card.showAll", { count: servicesList.length })}</span>{" "}
                <ChevronDown size={10} />
              </>
            )}
          </button>
        )}
      </div>

      {/* Row 4: Barber Info & Status */}
      <div className="p-2.5 rounded-xl bg-sunken/40 border border-line/50 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <EmployeeAvatar
            name={booking.barber_name}
            size="xs"
            className="h-7 w-7 rounded-lg border border-white shadow-sm shrink-0"
            imageUrl={undefined}
            role={undefined}
          />
          <div className="min-w-0">
            <p className="text-label-sm font-bold text-content-secondary leading-none mb-0.5">
              {t("card.barberLabel")}
            </p>
            <p className="text-xs font-bold text-content break-words leading-tight">
              {booking.barber_name || t("card.barberUnassigned")}
            </p>
          </div>
        </div>

        <Badge
          className={cn(
            "rounded-lg px-2 py-0.5 text-label-sm font-bold border shrink-0",
            config.bg,
            config.color,
          )}
        >
          {t(config.label)}
        </Badge>
      </div>

      {/* Row 5: Dynamic Integrated Actions (POS / Activation / Edit) */}
      <div className="flex flex-col gap-2 pt-1 border-t border-line/40">
        <div className="flex items-center gap-2">
          {status !== "DONE" && status !== "CANCELLED" ? (
            <>
              {status === "WAITING" || status === "CONFIRMED" ? (
                <Button
                  onClick={() => onActivate(booking)}
                  loading={loading === `${booking.id}-activate`}
                  className="flex-1 h-10 rounded-xl bg-accent hover:bg-accent/90 text-content-on-accent font-bold text-xs shadow-md flex items-center justify-center gap-1.5 min-w-0"
                  aria-label={t("card.activateAria")}
                >
                  <span className="whitespace-nowrap">
                    {t("card.activate")}
                  </span>
                  <ArrowUpRight size={14} className="shrink-0" />
                </Button>
              ) : canPOS ? (
                <Button
                  onClick={() => onTransferToPOS(booking)}
                  className="flex-1 h-10 rounded-xl bg-success hover:bg-success/90 text-white font-bold text-xs shadow-md flex items-center justify-center gap-1.5 min-w-0"
                  aria-label={t("card.transferPOSAria")}
                >
                  <CreditCard size={14} className="shrink-0" />
                  <span className="whitespace-nowrap">
                    {t("card.transferPOS")}
                  </span>
                </Button>
              ) : null}

              <div className="flex gap-1 shrink-0">
                {onDetails && (
                  <Button
                    variant="ghost"
                    onClick={() => onDetails(booking)}
                    className="h-10 w-10 p-0 rounded-xl bg-sunken text-content-secondary hover:bg-raised hover:text-accent border border-line/50"
                    title={t("details.openAria")}
                    aria-label={t("details.openAria")}
                  >
                    <Eye size={15} />
                  </Button>
                )}
                {canEdit && (
                  <Button
                    variant="ghost"
                    onClick={onEdit}
                    className="h-10 w-10 p-0 rounded-xl bg-sunken text-content-secondary hover:bg-raised hover:text-accent border border-line/50"
                    title={t("card.edit")}
                    aria-label={t("card.edit")}
                  >
                    <Edit3 size={15} />
                  </Button>
                )}
                {isLateHour && onReschedule && (
                  <Button
                    variant="ghost"
                    onClick={() => onReschedule(booking)}
                    className="h-10 w-10 p-0 rounded-xl bg-warning-bg text-warning hover:bg-warning-bg hover:border-warning border border-warning-line"
                    title={t("card.reschedule")}
                    aria-label={t("card.rescheduleAria")}
                  >
                    <Calendar size={15} />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  onClick={() => onStatus(booking, "CANCELLED")}
                  className="h-10 w-10 p-0 rounded-xl bg-danger-bg text-danger hover:bg-danger-bg hover:border-danger border border-danger-line"
                  title={t("card.cancel")}
                  aria-label={t("card.cancel")}
                >
                  <Trash2 size={15} />
                </Button>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center h-10 rounded-xl bg-sunken/40 border border-dashed border-line text-xs font-bold text-content-secondary">
              {status === "DONE"
                ? t("card.done")
                : t("card.cancelledByUs")}
            </div>
          )}
        </div>
        {!canEdit && status !== "DONE" && status !== "CANCELLED" && (
          <p className="text-label-sm font-bold text-danger text-center">
            {t("card.pastEdit")}
          </p>
        )}
      </div>
    </motion.div>
  );
}
