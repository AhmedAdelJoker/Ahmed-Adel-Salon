import React from "react";
import { useTranslation } from "react-i18next";
import { Calendar, Clock, RefreshCw, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn, formatTime12h } from "@/lib/core/utils";
import { TODAY, timeOnly } from "@/features/bookings";
import api from "@/services/api";

export default function RescheduleBookingDialog({
  open,
  onOpenChange,
  booking,
  employees,
  onSave,
  saving,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  booking: any;
  employees: any[];
  onSave: (
    bookingId: string | number,
    newDate: string,
    newTime: string,
    barberId?: string | number
  ) => void;
  saving: boolean;
}) {
  const { t } = useTranslation("bookings");
  const [newDate, setNewDate] = React.useState("");
  const [newTime, setNewTime] = React.useState("");
  const [newBarberId, setNewBarberId] = React.useState("");
  const [availableSlots, setAvailableSlots] = React.useState<string[]>([]);
  const [slotsError, setSlotsError] = React.useState<string | null>(null);
  const [slotsLoading, setSlotsLoading] = React.useState(false);
  const [slotsLoaded, setSlotsLoaded] = React.useState(false);

  // The dialog stays mounted even while closed (booking is then null), and
  // the same instance may be re-opened for a different booking — so state
  // must be re-derived from the current booking every time it opens.
  React.useEffect(() => {
    if (!open || !booking) return;
    setNewDate(booking.appointment_date || "");
    setNewTime(timeOnly(booking.appointment_time));
    setNewBarberId(String(booking.barber_id));
    setAvailableSlots([]);
    setSlotsError(null);
    setSlotsLoading(false);
    setSlotsLoaded(false);
  }, [open, booking]);

  if (!open || !booking) return null;

  // Same axios client (base URL + auth) and same array contract as the
  // create form. The previous raw fetch hard-coded /api/v1, dropped the auth
  // header, and expected { slots } while the backend returns an array.
  const loadSlots = async (barberId: string, date: string) => {
    if (!barberId || !date) return;
    setSlotsLoading(true);
    setSlotsError(null);
    setSlotsLoaded(false);
    try {
      const res = await api.get("/appointments/available-slots", {
        params: { barber_id: barberId, date },
      });
      const data = res.data;
      setAvailableSlots(Array.isArray(data) ? data : data?.slots || []);
    } catch {
      setAvailableSlots([]);
      setSlotsError(t("reschedule.slotsError"));
    } finally {
      setSlotsLoading(false);
      setSlotsLoaded(true);
    }
  };

  const handleDateChange = (date: string) => {
    setNewDate(date);
    if (newBarberId) void loadSlots(newBarberId, date);
  };

  const handleBarberChange = (id: string) => {
    setNewBarberId(id);
    if (newDate) void loadSlots(id, newDate);
  };

  const handleSave = () => {
    if (!newDate || !newTime) return;
    onSave(booking.id, newDate, newTime, newBarberId);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-[520px] rounded-[2rem] p-0 border-0 bg-raised shadow-premium overflow-hidden flex flex-col max-h-[90vh]"
      >
        <DialogHeader
          className="p-6 sm:p-8 pb-5 bg-gradient-to-br from-accent to-accent-strong relative overflow-hidden shrink-0"
        >
          <div
            className="absolute top-0 end-0 w-48 h-48 bg-white/10 rounded-full -me-24 -mt-24 blur-3xl"
          />
          <DialogTitle
            className="text-xl sm:text-2xl font-bold text-white relative z-10 flex items-center gap-3 leading-none"
          >
            <div
              className="h-10 w-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center text-white shrink-0"
            >
              <Calendar size={20} fill="currentColor" />
            </div>
            <span>{t("reschedule.title")}</span>
          </DialogTitle>
          <DialogDescription
            className="text-white/70 font-medium text-xs sm:text-sm mt-1.5"
          >
            {t("reschedule.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 overflow-y-auto custom-scrollbar flex-1">
          {/* Left: Date & Barber */}
          <div className="space-y-6">
            <div className="space-y-3">
              <label
                className="text-xs font-bold text-content-secondary block"
              >
                {t("reschedule.newDate")}
              </label>
              <Input
                type="date"
                min={TODAY}
                className="h-12 rounded-xl bg-sunken border-line font-bold text-xs px-3"
                value={newDate}
                onChange={(e) => handleDateChange(e.target.value)}
              />
            </div>

            <div className="space-y-3">
              <label
                className="text-xs font-bold text-content-secondary block"
              >
                {t("reschedule.barber")}
              </label>
              <Select value={newBarberId} onValueChange={handleBarberChange}>
                <SelectTrigger
                  className="h-12 rounded-xl bg-sunken border-line font-bold text-xs"
                >
                  <SelectValue placeholder={t("reschedule.barberPlaceholder")} />
                </SelectTrigger>
                <SelectContent
                  className="rounded-xl border-line shadow-premium"
                >
                  {employees.map((e: any) => (
                    <SelectItem
                      key={e.id}
                      value={String(e.id)}
                      className="font-bold text-xs py-2.5"
                    >
                      {e.display_name || e.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {slotsError && (
              <div
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-danger-bg border border-danger-line text-label-sm font-bold text-danger"
              >
                {slotsError}
              </div>
            )}

            {availableSlots.length > 0 && (
              <div className="space-y-2">
                <label
                  className="text-xs font-bold text-content-secondary block"
                >
                  {t("reschedule.availableSlots")}
                </label>
                <div
                  className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-48 overflow-y-auto custom-scrollbar p-1 border border-line/40 rounded-xl bg-sunken/30"
                >
                  {availableSlots.map((slot: string) => (
                    <button
                      key={slot}
                      onClick={() => setNewTime(slot)}
                      aria-pressed={newTime === slot}
                      className={cn(
                        "p-2 rounded-lg text-xs font-bold border transition-all text-center dir-ltr",
                        newTime === slot
                          ? "bg-accent border-accent text-content-on-accent shadow-sm"
                          : "bg-raised border-line text-content hover:border-accent/50",
                      )}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {slotsLoading && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-sunken border border-line text-label-sm font-bold text-content-secondary">
                <RefreshCw size={14} className="animate-spin shrink-0" />
                {t("reschedule.loadingSlots")}
              </div>
            )}

            {!slotsLoading && slotsLoaded && !availableSlots.length && !slotsError && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-warning-bg border border-warning-line text-label-sm font-bold text-warning">
                <Clock size={14} className="shrink-0" />
                {t("reschedule.noSlots")}
              </div>
            )}
          </div>

          {/* Right: Time preview & Summary */}
          <div className="space-y-6">
            <div className="space-y-3">
              <label
                className="text-xs font-bold text-content-secondary block"
              >
                {t("reschedule.chosenTime")}
              </label>
              <div
                className="flex items-center gap-3 p-4 rounded-xl bg-sunken border border-line"
              >
                <Clock size={24} className="text-accent shrink-0" />
                <div>
                  <p
                    className="text-label-sm font-bold text-content-secondary uppercase"
                  >
                    {t("reschedule.appointmentTime")}
                  </p>
                  <p className="text-2xl font-bold text-content tabular-nums dir-ltr shrink-0">
                    {newTime || "—"}
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-accent/5 border border-accent/10 rounded-2xl p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-label-sm font-bold text-content-secondary">
                  {t("reschedule.currentAppointment")}
                </span>
                <span className="text-xs font-bold text-content-secondary dir-ltr">
                  {formatTime12h(timeOnly(booking.appointment_time))}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-label-sm font-bold text-content-secondary">
                  {t("reschedule.newAppointment")}
                </span>
                <span className="text-xs font-bold text-accent dir-ltr">
                  {t("reschedule.newDateTime", {
                    date: newDate,
                    time: newTime || "—",
                  })}
                </span>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter
          className="p-4 sm:p-6 bg-sunken/40 border-t border-line/50 flex flex-row items-center justify-between gap-3 shrink-0"
        >
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="flex-1 rounded-xl font-bold text-xs h-11"
          >
            {t("reschedule.cancel")}
          </Button>
          <Button
            onClick={handleSave}
            loading={saving}
            disabled={
              !newDate || !newTime
            }
            className="flex-1 rounded-xl font-bold text-xs h-11 shadow-accent text-xs flex items-center gap-2"
          >
            <Zap size={16} />
            <span>{t("reschedule.confirm")}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
