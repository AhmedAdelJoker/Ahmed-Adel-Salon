import { memo, useMemo } from "react";
import type { BookingRecord } from "@/features/bookings/types";
import { useTranslation } from "react-i18next";
import { Clock3 } from "lucide-react";
import { cn, formatTime12h } from "@/lib/core/utils";
import { getStatusConfig, getStatusLabel, getAppointmentDuration } from "@/pages/cashier/schedule/scheduleUtils";
import { Badge } from "@/components/ui/badge";
import { CalendarDays, Phone, Scissors } from "lucide-react";

interface ListViewProps {
  appointments: BookingRecord[];
  selectedDate: string;
  onOpenDetails: (appointment: BookingRecord) => void;
}

const ListView = memo(function ListView({
  appointments,
  selectedDate,
  onOpenDetails,
}: ListViewProps) {
  const { t } = useTranslation("schedule");
  const sorted = useMemo(
    () =>
      [...appointments]
        .filter(
          (a) => (a.appointment_date || a.appointmentDate) === selectedDate,
        )
        .sort((a, b) =>
          (a.appointment_time || a.appointmentTime || "").localeCompare(
            b.appointment_time || b.appointmentTime || "",
          ),
        ),
    [appointments, selectedDate],
  );

  const summary = useMemo(() => {
    const counts = {
      WAITING: 0,
      CONFIRMED: 0,
      IN_PROGRESS: 0,
      DONE: 0,
      CANCELLED: 0,
    };
    for (const a of sorted) {
      const k = getStatusConfig(a.status).key;
      if (k in counts) counts[k] += 1;
    }
    return counts;
  }, [sorted]);

  if (sorted.length === 0) {
    return (
      <div className="py-24 flex flex-col items-center gap-6">
        <div className="bg-sunken p-10 rounded-[3rem] border border-line shadow-inner">
          <CalendarDays size={56} className="text-content-secondary/30" />
        </div>
        <p className="text-xl font-black text-content">
          {t("empty.title")}
        </p>
        <p className="text-content-secondary font-bold text-sm">
          {t("empty.message")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {Object.entries(summary)
          .filter(([, n]) => n > 0)
          .map(([key, n]) => {
            const cfg = getStatusConfig(key);
            return (
              <Badge
                key={key}
                className={cn(
                  "text-label-sm px-3 py-1 font-black rounded-xl border-none gap-1.5",
                  cfg.color,
                  cfg.bg,
                )}
              >
                <span className={cn("w-1.5 h-1.5 rounded-full", cfg.dot)} />
                {t(cfg.label)}: {n}
              </Badge>
            );
          })}
      </div>

      <div className="bg-raised rounded-3xl border border-line shadow-sm overflow-hidden">
        <div className="grid grid-cols-12 gap-3 px-5 py-3.5 bg-sunken/70 border-b border-line/60 text-label-sm font-black text-content-secondary">
          <div className="col-span-3">{t("listView.time")}</div>
          <div className="col-span-3">{t("listView.customer")}</div>
          <div className="col-span-2 hidden md:block">{t("listView.barber")}</div>
          <div className="col-span-2 hidden lg:block">{t("listView.service")}</div>
          <div className="col-span-2 hidden sm:block">{t("listView.phone")}</div>
          <div className="col-span-2">{t("listView.status")}</div>
        </div>
        <div className="divide-y divide-border/40">
          {sorted.map((appt, i) => {
            const status = getStatusConfig(appt.status);
            const dur = getAppointmentDuration(appt);
            const service =
              Array.isArray(appt.services) && appt.services.length > 0
                ? appt.services
                    .map((s) => s.service_name || s.name)
                    .filter(Boolean)
                    .slice(0, 2)
                    .join("، ")
                : appt.service_name || "—";
            return (
              <button
                key={appt.id}
                onClick={() => onOpenDetails?.(appt)}
                className={cn(
                  "w-full text-right grid grid-cols-12 gap-3 px-5 py-4 items-center hover:bg-sunken/60 transition-colors group cursor-pointer",
                  i % 2 === 1 && "bg-sunken/30",
                )}
              >
                <div className="col-span-3 flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0">
                    <Clock3 size={15} />
                  </div>
                  <div>
                    <p className="text-xs font-black text-content tabular-nums">
                      {formatTime12h(
                        String(
                          appt.appointment_time || appt.appointmentTime,
                        ).slice(0, 5),
                      )}
                    </p>
                    {dur != null && (
                      <p className="text-label-sm font-bold text-content-secondary">
                        {dur} {t("listView.minuteShort")}
                      </p>
                    )}
                  </div>
                </div>
                <div className="col-span-3 min-w-0">
                  <p className="text-xs font-black text-content truncate group-hover:text-accent transition-colors">
                    {appt.customer_name || t("appointmentCard.unknownCustomer")}
                  </p>
                  {appt.booking_source === "online" && (
                    <p className="text-label-sm font-bold text-info-content">
                      {t("scheduleModal.bookingSourceOnline")}
                    </p>
                  )}
                </div>
                <div className="col-span-2 hidden md:block">
                  <p className="text-label-sm font-bold text-content-secondary truncate">
                    {appt.barber_name || appt.employee_name || "—"}
                  </p>
                </div>
                <div className="col-span-2 hidden lg:flex items-center gap-1.5 min-w-0">
                  <Scissors size={11} className="text-accent shrink-0" />
                  <p className="text-label-sm font-bold text-content-secondary truncate">
                    {service}
                  </p>
                </div>
                <div className="col-span-2 hidden sm:flex items-center gap-1.5 min-w-0">
                  <Phone size={11} className="text-content-secondary shrink-0" />
                  <p
                    className="text-label-sm font-bold text-content-secondary truncate"
                    dir="ltr"
                  >
                    {appt.customer_phone || "—"}
                  </p>
                </div>
                <div className="col-span-2 flex justify-end">
                  <Badge
                    className={cn(
                      "text-label-sm px-2.5 py-1 font-black rounded-lg border-none",
                      status.color,
                      status.bg,
                    )}
                  >
                    {getStatusLabel(appt.status)}
                  </Badge>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});

export default ListView;
