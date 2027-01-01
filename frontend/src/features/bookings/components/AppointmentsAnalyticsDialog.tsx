import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BarChart3,
  CheckCircle2,
  TrendingUp,
  UserX,
  Wallet,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAppointmentAnalytics } from "@/hooks/useAppointments";
import { useBookings } from "@/features/bookings/state/BookingsContext";
import { cn, formatCurrency } from "@/lib/core/utils";

function Metric({
  icon: Icon,
  label,
  value,
  tone = "text-content",
}: {
  icon: any;
  label: string;
  value: string | number;
  tone?: string;
}) {
  return (
    <div className="rounded-xl border border-line/60 bg-sunken/40 p-3">
      <p className="mb-1 flex items-center gap-1 text-label-sm font-bold text-content-secondary">
        <Icon size={12} /> {label}
      </p>
      <p className={cn("text-lg font-bold tabular-nums", tone)}>{value}</p>
    </div>
  );
}

function NameList({
  title,
  rows,
}: {
  title: string;
  rows: { name: string; count: number }[];
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-label-sm font-bold uppercase text-content-secondary">
        {title}
      </h3>
      <ul className="space-y-1">
        {rows.length === 0 ? (
          <li className="text-xs font-bold text-content-secondary">—</li>
        ) : (
          rows.map((row) => (
            <li
              key={row.name}
              className="flex items-center justify-between gap-2 rounded-lg border border-line/50 bg-sunken/40 px-2.5 py-1.5"
            >
              <span className="truncate text-xs font-bold text-content">
                {row.name}
              </span>
              <span className="shrink-0 text-xs font-bold tabular-nums text-accent">
                {row.count}
              </span>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}

/**
 * Range-scoped analytics panel for the appointments board.
 *
 * Reads the same filter state as the list (so the numbers always describe the
 * window on screen) from the server aggregate, and keeps the presentation to
 * plain tokenised bars rather than pulling a chart library into the shell.
 */
export default function AppointmentsAnalyticsDialog() {
  const { t } = useTranslation("bookings");
  const { dateFilter, startDate, endDate } = useBookings();
  const [open, setOpen] = useState(false);
  const { data, isLoading, isError } = useAppointmentAnalytics({
    dateFilter,
    startDate,
    endDate,
  });

  const maxHour = Math.max(1, ...(data?.peak_hours || []).map((b) => b.count));

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("analytics.openAria")}
        title={t("analytics.openAria")}
        className="flex h-7 w-7 items-center justify-center rounded-lg border border-line/50 bg-sunken text-content-secondary transition-colors hover:border-accent/40 hover:text-accent"
      >
        <BarChart3 size={13} />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <BarChart3 size={18} className="text-accent" />
              {t("analytics.title")}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold text-content-secondary">
              {t("analytics.description")} · {t(`dateFilters.${dateFilter}`)}
            </DialogDescription>
          </DialogHeader>

          {isLoading ? (
            <p className="p-4 text-xs font-bold text-content-secondary">
              {t("analytics.loading")}
            </p>
          ) : isError || !data ? (
            <p className="p-4 text-xs font-bold text-danger">
              {t("analytics.error")}
            </p>
          ) : data.total === 0 ? (
            <p className="p-4 text-xs font-bold text-content-secondary">
              {t("analytics.empty")}
            </p>
          ) : (
            <div className="max-h-[65vh] space-y-5 overflow-y-auto p-1 custom-scrollbar">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Metric
                  icon={TrendingUp}
                  label={t("analytics.total")}
                  value={data.total}
                />
                <Metric
                  icon={CheckCircle2}
                  label={t("analytics.completed")}
                  value={data.completed}
                  tone="text-success"
                />
                <Metric
                  icon={UserX}
                  label={t("analytics.noShowRate")}
                  value={`${data.no_show_rate}%`}
                  tone="text-warning"
                />
                <Metric
                  icon={Wallet}
                  label={t("analytics.revenue")}
                  value={formatCurrency(Number(data.estimated_revenue))}
                  tone="text-accent"
                />
              </div>

              <section className="space-y-2">
                <h3 className="text-label-sm font-bold uppercase text-content-secondary">
                  {t("analytics.peakHours")}
                </h3>
                <div className="space-y-1.5">
                  {data.peak_hours.map((bucket) => (
                    <div key={bucket.hour} className="flex items-center gap-2">
                      <span className="w-12 shrink-0 text-xs font-bold tabular-nums text-content-secondary">
                        {String(bucket.hour).padStart(2, "0")}:00
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-sunken">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{
                            width: `${Math.max(6, (bucket.count / maxHour) * 100)}%`,
                          }}
                        />
                      </div>
                      <span className="w-6 text-end text-xs font-bold tabular-nums text-content">
                        {bucket.count}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <NameList
                  title={t("analytics.topServices")}
                  rows={data.top_services}
                />
                <NameList
                  title={t("analytics.barberLoad")}
                  rows={data.barber_load}
                />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
