import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Clock, CheckCircle, Zap, Scissors, Activity, UserCheck, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { KpiStrip } from "@/components/shared/DashboardKit";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";
import { useAppLocale } from "@/hooks/useAppLocale";
import { AppointmentStatusActions } from "@/components/shared/AppointmentStatusActions";

interface QueueRow {
  id: string | number;
  status: string;
  customer_name?: string | null;
  service_name?: string | null;
  start_time?: string | null;
  isWaiting?: boolean;
  [key: string]: unknown;
}

interface QueueTabProps {
  queueRows: QueueRow[];
  waitingCount: number;
  completedCount: number;
  fetchDashboardData: () => void | Promise<void>;
  handleStatusChange: (id: string | number, status: string) => void | Promise<void>;
}

export const QueueTab = ({
  queueRows,
  waitingCount,
  completedCount,
  fetchDashboardData,
  handleStatusChange,
}: QueueTabProps) => {
  const { t } = useTranslation("dashboards");
  const { locale } = useAppLocale();
  const navigate = useNavigate();

  // BRD-05: one navigation path shared by the "ابدأ الخدمة" button and the
  // row's keyboard activation, so the two can never drift apart.
  const startService = (id: string | number) => {
    navigate(`/barber/workstation?appointmentId=${id}`);
  };

  // A focused queue row behaves like the start button inside it. Never act
  // when the key was pressed on a nested control (a status button, an input…):
  // that control owns its own Enter/Space behaviour and the event bubbles up.
  const handleRowKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
    id: string | number,
  ) => {
    if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.closest("button") ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    event.preventDefault();
    startService(id);
  };

  return (
    <div className="space-y-4">
      {/* Quick Stats */}
      <KpiStrip
        gridClassName="grid-cols-3"
        items={[
          {
            key: "waiting",
            label: t("barber.queue.waiting"),
            value: waitingCount,
            icon: Clock,
            tone: "warning",
          },
          {
            key: "completed",
            label: t("barber.queue.completed"),
            value: completedCount,
            icon: CheckCircle,
            tone: "success",
          },
          {
            key: "total",
            label: t("barber.queue.total"),
            value: queueRows.length,
            icon: UserCheck,
            tone: "accent",
          },
        ]}
      />

      {/* Queue Table */}
      <div className="rounded-2xl border border-line bg-raised shadow-soft overflow-hidden">
        <div className="p-4 border-b border-line flex items-center justify-between">
          <h3 className="text-sm font-black text-content flex items-center gap-2">
            <Zap size={16} className="text-accent animate-pulse" /> {t("barber.queue.liveTitle")}
          </h3>
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            onClick={fetchDashboardData}
            aria-label={t("barber.queue.refresh")}
            title={t("barber.queue.refresh")}
          >
            <RefreshCw size={14} />
          </Button>
        </div>
        <div className="divide-y divide-border">
          {queueRows.length > 0 ? (
            <AnimatePresence>
              {queueRows.map((item, i) => (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  /* Capped: a 200-row queue at 0.05s/row would take 10s to fully appear.
                      The stagger is decoration, and decoration stops after
                      the first screenful. */
                  transition={{ delay: Math.min(i, 10) * 0.05 }}
                  tabIndex={0}
                  onKeyDown={(event) => handleRowKeyDown(event, item.id)}
                  className="p-4 hover:bg-sunken/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={cn(
                          "h-10 w-10 rounded-xl flex items-center justify-center",
                          item.status === "waiting"
                            ? "bg-warning/10 text-warning"
                            : item.status === "in-service"
                              ? "bg-info/10 text-info"
                              : "bg-success/10 text-success",
                        )}
                      >
                        {item.status === "waiting" ? (
                          <Clock size={18} />
                        ) : item.status === "in-service" ? (
                          <Scissors size={18} />
                        ) : (
                          <CheckCircle size={18} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-black text-content truncate">
                          {item.customer_name || t("barber.queue.walkInCustomer")}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <Badge variant="outline" className="h-6 px-2 text-[11px] font-black">
                            {item.service_name || t("barber.queue.salonService")}
                          </Badge>
                          <span className="text-[11px] font-bold text-content-secondary tabular-nums">
                            {/*
                              The API already sends `"HH:MM"` — a pre-formatted
                              wall-clock string, not a timestamp. Running it
                              through `new Date()` and back out is a round trip
                              that can only lose information (an invalid input
                              becomes `Invalid Date`, and the browser's timezone
                              is applied to a time that has none). Formatted
                              straight through `Intl` instead.
                            */}
                            {item.start_time
                              ? new Intl.DateTimeFormat(locale, {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  hour12: true,
                                }).format(new Date(`2000-01-01T${item.start_time}`))
                              : "--:--"}
                          </span>
                        </div>
                      </div>
                    </div>
<div className="flex items-center gap-2">
                    <AppointmentStatusActions
                      status={item.status}
                      onChange={(next) =>
                        handleStatusChange(item.id, next)
                      }
                    />
                    {/* BRD-01: one tap from the queue into the workstation
                        (timer, notes, completion). Without it the barber
                        changed pages and then re-picked the customer from a
                        picker that reads the same queue. Waiting rows only —
                        a completed appointment has nothing left to start. */}
                    {item.isWaiting && (
                      <Button
                        className="h-9 shrink-0 rounded-xl px-3 text-xs font-black"
                        onClick={() => startService(item.id)}
                      >
                        <Scissors size={13} className="ms-1.5" />
                        <span className="hidden sm:inline">
                          {t("barber.queue.startService")}
                        </span>
                      </Button>
                    )}
                  </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          ) : (
            <div className="p-8 text-center">
              <Activity size={40} className="mx-auto mb-3 text-content-secondary" />
              <p className="text-sm font-black text-content">{t("barber.queue.emptyTitle")}</p>
              <p className="text-xs font-bold text-content-secondary">{t("barber.queue.emptyDesc")}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
