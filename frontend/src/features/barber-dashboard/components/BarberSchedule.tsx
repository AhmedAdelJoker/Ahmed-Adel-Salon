import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { barberService } from "@/services/barberService";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CalendarDays, Calendar, Clock, Clock3, RefreshCw } from "lucide-react";
import { motion } from "framer-motion";
import { useAppLocale } from "@/hooks/useAppLocale";
import { STATUS_LABELS, STATUS_VARIANTS } from "@/lib/barberStatus";

interface ScheduleWorkingHours {
  open_time?: string | null;
  close_time?: string | null;
  is_open?: boolean;
  [key: string]: unknown;
}

interface ScheduleAppointment {
  id: string | number;
  customer_name: string;
  start_time: string;
  service_name: string;
  status: string;
  notes?: string | null;
  [key: string]: unknown;
}

interface ScheduleData {
  working_hours?: ScheduleWorkingHours | null;
  appointments?: ScheduleAppointment[];
  [key: string]: unknown;
}

export const BarberSchedule = () => {
  const { t } = useTranslation("dashboards");
  const { locale } = useAppLocale();
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split("T")[0]);

  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchSchedule = useCallback(async () => {
    try {
      setLoading(true);

      const dateParam = selectedDate;
      const res = await (barberService.getSchedule as unknown as (date: string) => Promise<ScheduleData>)(dateParam);
      setSchedule(res);
    } catch (err) {
      console.error("Schedule fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    fetchSchedule();
  }, [fetchSchedule]);

  // Labels and colours come from the shared module. These two local copies
  // covered six statuses while the API writes ten, so `confirmed`,
  // `in_progress`, `done` and `no_show` rendered as the raw English key in a
  // neutral grey. The copies also disagreed with each other on `pending`.
  const statusLabels = STATUS_LABELS;
  const statusColors = STATUS_VARIANTS;


  return (
    <div className="space-y-4">
      {/* Date Selector */}
      <div className="rounded-2xl border border-line bg-raised p-4 shadow-soft">
        <div className="flex flex-wrap items-center gap-3">
          <CalendarDays size={18} className="text-accent" />
          <input
            type="date"
            aria-label={t("barber.schedule.dateLabel")}
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="h-11 min-w-0 flex-1 sm:flex-none rounded-xl border border-line bg-sunken px-3 text-sm font-bold"
          />
          <Button
            variant="outline"
            className="h-11 rounded-xl text-[11px] sm:text-xs"
            onClick={() => setSelectedDate(new Date().toISOString().split("T")[0])}
          >
            {t("barber.schedule.today")}
          </Button>
        </div>
      </div>

      {/* Working Hours */}
      {schedule?.working_hours && (
        <div className="rounded-xl border border-accent/20 bg-accent/5 p-3 flex items-center gap-3">
          <Clock3 size={16} className="text-accent" />
          <span className="text-xs font-bold text-content">
            {t("barber.schedule.workingHours", {
              open: schedule.working_hours.open_time || "--:--",
              close: schedule.working_hours.close_time || "--:--",
            })}
          </span>
          {schedule.working_hours.is_open === false && (
            <Badge variant="danger" className="h-6 text-[11px] font-black">
              {t("barber.schedule.holiday")}
            </Badge>
          )}
        </div>
      )}

      {/* Appointments */}
      <div className="rounded-2xl border border-line bg-raised shadow-soft overflow-hidden">
        <div className="p-4 border-b border-line">
          <h3 className="text-sm font-black text-content flex items-center gap-2">
            <Calendar size={16} className="text-accent" />{" "}
            {t("barber.schedule.appointmentsForDay", {
              date: new Date(selectedDate).toLocaleDateString(locale, {
                weekday: "long",
                day: "numeric",
                month: "long",
              }),
            })}
          </h3>
        </div>
        <div className="divide-y divide-border">
          {loading ? (
            <div className="p-8 text-center">
              <RefreshCw size={24} className="mx-auto mb-3 text-content-secondary animate-spin" />
              <p className="text-xs font-bold text-content-secondary">{t("barber.schedule.loading")}</p>
            </div>
          ) : schedule?.appointments && schedule.appointments.length > 0 ? (
            schedule.appointments.map((apt, i) => (
              <motion.div
                key={apt.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                className="p-4 hover:bg-sunken/50 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-sunken flex items-center justify-center">
                      <Clock size={16} className="text-content-secondary" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-black text-content truncate">{apt.customer_name}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5">
                        <span className="text-[11px] font-bold text-content-secondary tabular-nums">{apt.start_time}</span>
                        <Badge variant="outline" className="h-6 px-2 text-[11px] font-black">
                          {apt.service_name}
                        </Badge>
                      </div>
                    </div>
                  </div>
                  <Badge variant={statusColors[apt.status] || "secondary"} className="h-6 px-3 text-[11px] font-black">
                    {statusLabels[apt.status] || apt.status}
                  </Badge>
                </div>
                {apt.notes && <p className="mt-2 text-[11px] font-bold text-content-secondary">{apt.notes}</p>}
              </motion.div>
            ))
          ) : (
            <div className="p-8 text-center">
              <Calendar size={40} className="mx-auto mb-3 text-content-secondary" />
              <p className="text-sm font-black text-content">{t("barber.schedule.emptyTitle")}</p>
              <p className="text-xs font-bold text-content-secondary">{t("barber.schedule.emptyDesc")}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
