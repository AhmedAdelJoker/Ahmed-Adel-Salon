import { TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";
import { useBookings } from "@/features/bookings/state/BookingsContext";
import AppointmentsAnalyticsDialog from "@/features/bookings/components/AppointmentsAnalyticsDialog";

export default function SalonCapacityBanner() {
  const { salonCapacity } = useBookings();
  // Clamping keeps the bar and ARIA values sane even if the backend sends a
  // percentage that temporarily exceeds 100.
  const percentage = Math.min(
    100,
    Math.max(0, Math.round(salonCapacity.percentage || 0)),
  );
  const count = salonCapacity.activeCount || 0;
  const { t } = useTranslation("bookings");
  // Correct Arabic pluralization instead of the fixed "مواعيد".
  const countLabel =
    count === 0
      ? t("capacity.zeroCount")
      : count === 1
        ? t("capacity.oneCount")
        : count === 2
          ? t("capacity.twoCount")
          : count <= 10
            ? t("capacity.manyCount", { count })
            : t("capacity.manyAboveTen", { count });

  return (
    <div className="p-4 rounded-2xl border border-line bg-raised shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
      <div className="flex items-center gap-3.5">
        <div className="h-11 w-11 rounded-xl bg-accent/10 flex items-center justify-center text-accent shrink-0">
          <TrendingUp size={20} />
        </div>
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h3 className="text-sm sm:text-base font-bold text-content">
              {t("capacity.title")}
            </h3>
            <Badge
              className={cn(
                "text-label-sm font-bold px-2 h-5",
                salonCapacity.isBusy
                  ? "bg-danger-bg text-danger border border-danger-line motion-safe:animate-pulse"
                  : "bg-success-bg text-success border border-success-line",
              )}
            >
              {salonCapacity.isBusy
                ? t("capacity.busy")
                : t("capacity.normal")}
            </Badge>
          </div>
          <p className="text-xs text-content-secondary font-medium">
            {count === 0
              ? t("capacity.zeroCount")
              : t("capacity.bookedToday", { label: countLabel })}
            {" | "}
            {t("capacity.pressure", { percent: percentage })}
          </p>
        </div>
      </div>

      <div className="w-full md:w-72 space-y-2">
        <div className="flex justify-between items-center text-xs font-bold text-content-secondary">
          <span>{t("capacity.capacityLabel")}</span>
          <div className="flex items-center gap-2">
            <span className="text-accent tabular-nums"><span dir="ltr">{percentage}%</span></span>
            <AppointmentsAnalyticsDialog />
          </div>
        </div>
        <div
          role="progressbar"
          aria-label={t("capacity.capacityAria")}
          aria-valuenow={percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2.5 w-full rounded-full bg-sunken border border-line/60 overflow-hidden p-0.5"
        >
          <div
            className={cn(
              "h-full rounded-full transition-all duration-1000",
              percentage > 80
                ? "bg-danger"
                : percentage > 50
                  ? "bg-warning"
                  : "bg-accent",
            )}
            style={{ width: `${percentage}%` }}
          />
        </div>
      </div>
    </div>
  );
}

