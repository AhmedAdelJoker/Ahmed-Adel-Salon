import { CalendarDays, Clock3, Play, Scissors, User, Users, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { NavigateFunction } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAppLocale } from "@/hooks/useAppLocale";
import {
  cn,
  formatCurrency,
} from "@/lib/core/utils";
import {
  elapsedSecondsFrom,
  formatTime,
  type TimerSnapshot,
} from "@/features/barber-workstation";

/**
 * Design B — "Modern Premium 2026" (AUDIT_V3.1_BARBER mockup, frame 2).
 *
 * Deliberately a separate surface: the enterprise home (stats strip + current
 * job hero + tabs) stays the default, and this variant is only mounted when
 * the local `barberHomeStyle` preference is `premium`. Every value here comes
 * from the same `useBarberDashboard` hook as Design A — this component makes
 * no requests of its own.
 */

interface PremiumStats {
  todayCommission: number;
  weeklyTotal: number;
  pendingCommission: number;
  [key: string]: unknown;
}

interface PremiumQueueRow {
  id: string | number;
  status: string;
  customer_name?: string | null;
  service_name?: string | null;
  start_time?: string | null;
  isWaiting?: boolean;
  [key: string]: unknown;
}

interface PremiumPerformanceDatum {
  date: string;
  revenue: number;
  services: number;
  [key: string]: unknown;
}

export interface PremiumHomeProps {
  stats: PremiumStats;
  queueRows: PremiumQueueRow[];
  /** Waiting rows only, as reported by the dashboard hook. */
  waitingCount: number;
  performanceData: PremiumPerformanceDatum[];
  /** Server timer fields for the in-service row (fetched by the page). */
  timerSnapshot: TimerSnapshot | null;
  /** Ticking clock owned by the page, so the timer actually moves. */
  nowTick: number;
  navigate: NavigateFunction;
}

/** The mockup's progress bar is against the expected 45-minute service. */
const EXPECTED_SERVICE_SECONDS = 45 * 60;

export function PremiumHome({
  stats,
  queueRows,
  waitingCount,
  performanceData,
  timerSnapshot,
  nowTick,
  navigate,
}: PremiumHomeProps) {
  const { t } = useTranslation("dashboards");
  const { locale } = useAppLocale();

  const inServiceRow = queueRows.find(
    (row) => row.status === "in-service" || row.status === "in_progress",
  );
  const waitingRows = queueRows.filter((row) => row.isWaiting).slice(0, 4);

  const elapsedSeconds = timerSnapshot
    ? elapsedSecondsFrom(timerSnapshot, nowTick)
    : 0;
  const progress = Math.min(
    100,
    Math.round((elapsedSeconds / EXPECTED_SERVICE_SECONDS) * 100),
  );

  /** Same pre-formatted "HH:MM" handling as the enterprise queue row. */
  const displayTime = (value?: string | null) => {
    if (!value) return "--:--";
    try {
      return new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(new Date(`2000-01-01T${value}`));
    } catch {
      return value;
    }
  };

  const tiles = [
    {
      key: "today",
      label: t("barber.premium.stats.today"),
      value: formatCurrency(stats.todayCommission),
      hint: t("barber.premium.stats.todayHint"),
      icon: Wallet,
      tone: "text-success bg-success-soft",
    },
    {
      key: "week",
      label: t("barber.premium.stats.week"),
      value: formatCurrency(stats.weeklyTotal),
      hint: t("barber.premium.stats.weekHint"),
      icon: CalendarDays,
      tone: "text-accent bg-accent-soft",
    },
    {
      key: "pending",
      label: t("barber.premium.stats.pending"),
      value: formatCurrency(stats.pendingCommission),
      hint: t("barber.premium.stats.pendingHint"),
      icon: Clock3,
      tone: "text-warning bg-warning-soft",
    },
    {
      key: "queue",
      label: t("barber.premium.stats.queue"),
      value: `${waitingCount} ${t("barber.premium.stats.queueUnit")}`,
      hint: waitingRows.length
        ? t("barber.premium.stats.nearest", {
            time: displayTime(waitingRows[0]?.start_time),
          })
        : t("barber.premium.stats.queueEmpty"),
      icon: Users,
      tone: "text-info bg-info-soft",
    },
  ] as const;

  const openWorkstation = (id?: string | number) =>
    navigate(
      id == null
        ? "/barber/workstation"
        : `/barber/workstation?appointmentId=${id}`,
    );

  return (
    <div className="space-y-4">
      {/* Hero: radial-gradient card, live timer, progress and one action. */}
      <section className="relative overflow-hidden rounded-[1.25rem] border border-line shadow-soft">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(1200px 300px at 85% -10%, color-mix(in srgb, var(--accent) 22%, transparent), transparent 60%), linear-gradient(180deg, var(--surface-raised), var(--surface-sunken))",
          }}
        />
        <div className="relative flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="min-w-0">
            <Badge className="h-6 border-none bg-accent-soft px-3 text-[10px] font-black text-accent">
              {inServiceRow
                ? t("barber.premium.currentService")
                : t("barber.premium.noActiveService")}
            </Badge>
            <p className="mt-2.5 truncate text-lg font-black text-content">
              {inServiceRow?.customer_name || t("barber.queue.walkInCustomer")}
            </p>
            <p className="mt-1 truncate text-xs font-bold text-content-secondary">
              {inServiceRow?.service_name || t("barber.queue.salonService")}
              {inServiceRow?.start_time
                ? ` · ${t("barber.premium.since", { time: inServiceRow.start_time })}`
                : ""}
            </p>
            <div
              className="mt-3 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-sunken"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              aria-label={t("barber.premium.progress", { percent: progress })}
            >
              <div
                className="h-full rounded-full bg-accent transition-all duration-base"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] font-bold text-content-secondary">
              {t("barber.premium.progress", { percent: progress })}
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 sm:items-center">
            <div className="text-start sm:text-center">
              <div
                className="font-mono text-4xl font-black tabular-nums text-content sm:text-5xl"
                aria-live="off"
              >
                {formatTime(elapsedSeconds)}
              </div>
              <div className="mt-1 text-[11px] font-bold text-content-secondary">
                {t("barber.premium.elapsed")}
              </div>
            </div>
            <Button
              className="h-11 shrink-0 rounded-xl px-5 text-xs font-black"
              onClick={() => openWorkstation(inServiceRow?.id)}
            >
              <Play size={14} className="ms-1.5" />
              {t("barber.currentJob.openWorkstation")}
            </Button>
          </div>
        </div>
      </section>

      {/* Four stat tiles — the same hook values as the enterprise KPI strip. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => {
          const Icon = tile.icon;
          return (
            <div
              key={tile.key}
              className="rounded-2xl border border-line bg-gradient-to-b from-raised to-sunken p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-black text-content-secondary">
                  {tile.label}
                </span>
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
                    tile.tone,
                  )}
                >
                  <Icon size={16} aria-hidden="true" />
                </span>
              </div>
              <div className="mt-3 text-xl font-black tabular-nums text-content">
                {tile.value}
              </div>
              <div className="mt-1 truncate text-[11px] font-bold text-content-tertiary">
                {tile.hint}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Next in queue — the existing queue rows and workstation action. */}
        <section className="rounded-2xl border border-line bg-raised p-4">
          <h3 className="flex items-center gap-2 text-sm font-black text-content">
            <Users size={16} className="text-accent" aria-hidden="true" />
            {t("barber.premium.nextInQueue")}
          </h3>
          <div className="mt-3 space-y-2.5">
            {waitingRows.length ? (
              waitingRows.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center gap-3 rounded-xl border border-line bg-raised p-3"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sunken text-content-secondary">
                    <User size={17} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-black text-content">
                      {row.customer_name || t("barber.queue.walkInCustomer")}
                    </p>
                    <p className="truncate text-[11px] font-bold text-content-secondary">
                      {row.service_name || t("barber.queue.salonService")}
                      {" · "}
                      <span className="tabular-nums">
                        {displayTime(row.start_time)}
                      </span>
                    </p>
                  </div>
                  <Button
                    className="h-9 shrink-0 rounded-lg px-3 text-[11px] font-black"
                    onClick={() => openWorkstation(row.id)}
                  >
                    <Scissors size={13} className="ms-1.5" />
                    {t("barber.premium.start")}
                  </Button>
                </div>
              ))
            ) : (
              <p className="py-6 text-center text-xs font-bold text-content-secondary">
                {t("barber.premium.queueEmpty")}
              </p>
            )}
          </div>
        </section>

        {/* Month overview — the same performanceData as the Performance tab. */}
        <section className="rounded-2xl border border-line bg-raised p-4">
          <h3 className="flex items-center gap-2 text-sm font-black text-content">
            <CalendarDays size={16} className="text-accent" aria-hidden="true" />
            {t("barber.premium.monthOverview")}
          </h3>
          <div className="mt-3 h-32">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={performanceData}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  className="opacity-10"
                />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 10 }}
                  tickFormatter={(value: string) =>
                    new Date(value).toLocaleDateString(locale, {
                      weekday: "short",
                    })
                  }
                />
                <YAxis
                  tick={{ fontSize: 10 }}
                  tickFormatter={(value: number) =>
                    String(Math.round(Number(value) || 0))
                  }
                />
                <Tooltip
                  formatter={(value: number | string) => [
                    formatCurrency(value),
                    t("barber.premium.monthlyRevenue"),
                  ]}
                  labelFormatter={(value: string) =>
                    new Date(value).toLocaleDateString(locale)
                  }
                />
                <Bar
                  dataKey="revenue"
                  fill="var(--accent)"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-content-secondary">
            <span
              className="inline-block h-2 w-2 rounded-full bg-accent"
              aria-hidden="true"
            />
            {t("barber.premium.monthlyRevenue")}
          </p>
        </section>
      </div>
    </div>
  );
}

export default PremiumHome;
