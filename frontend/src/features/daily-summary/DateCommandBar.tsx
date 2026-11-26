import { useId } from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/core/utils";
import { shiftDayKey } from "@/lib/format/salonTime";
import type { DailySummaryLabels } from "./labels";

export interface DateCommandBarProps {
  /** YYYY-MM-DD */
  date: string;
  onDateChange: (next: string) => void;
  labels: DailySummaryLabels;
  /** Intl locale (e.g. ar-EG-u-nu-latn / en-US). */
  locale: string;
  /** True in Arabic — flips the stepper chevrons for RTL reading order. */
  isAr: boolean;
  /** Highlights the Today jump button as pressed when already on today. */
  isToday: boolean;
  /** YYYY-MM-DD of today, to grey the Today button. */
  todayKeyValue: string;
}

/**
 * Date readout + prev/today/next stepper as one consistent control group.
 * The selected date must be instantly scannable — hence the calendar tile.
 *
 * The stepper moves in whole calendar days (`shiftDayKey`): a UTC/host-time
 * addition landed on the previous day in the early hours, because the
 * salon's day and the browser's day are not the same day.
 */
export function DateCommandBar({
  date,
  onDateChange,
  labels,
  locale,
  isAr,
  isToday,
  todayKeyValue,
}: DateCommandBarProps) {
  const inputId = useId();
  const parsed = new Date(`${date}T00:00:00`);
  const valid = !Number.isNaN(parsed.getTime());

  const readout = valid
    ? new Intl.DateTimeFormat(locale, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(parsed)
    : date;
  const monthShort = valid
    ? new Intl.DateTimeFormat(locale, { month: "short" }).format(parsed)
    : "—";
  const dayNumber = valid
    ? new Intl.DateTimeFormat(locale, { day: "numeric" }).format(parsed)
    : "—";

  const PrevIcon = isAr ? ChevronRight : ChevronLeft;
  const NextIcon = isAr ? ChevronLeft : ChevronRight;

  const stepperButton =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-content-secondary transition-colors duration-fast hover:bg-raised hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-40";

  return (
    <section
      aria-label={labels.closeReport}
      className="rounded-3xl border border-line bg-raised shadow-soft print:break-inside-avoid"
    >
      <div className="flex flex-col gap-4 sm:p-1 lg:flex-row lg:items-center lg:justify-between">
        {/* ——— Readout ——— */}
        <div className="flex min-w-0 items-center gap-4">
          <div
            aria-hidden="true"
            className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border border-accent/15 bg-accent/10 text-content-accent shadow-inner-top sm:h-20 sm:w-20"
          >
            <span className="text-[10px] font-black uppercase leading-none tracking-widest opacity-90">
              {monthShort}
            </span>
            <span className="mt-1 font-display text-3xl font-bold leading-none tabular-nums sm:text-4xl">
              {dayNumber}
            </span>
          </div>
          <div className="min-w-0">
            <p className="flex items-center gap-2">
              {isToday ? (
                <span className="rounded-pill border border-accent/20 bg-accent/10 px-2 py-0.5 text-label-sm font-bold text-content-accent">
                  {labels.today}
                </span>
              ) : null}
            </p>
            <h2 className="truncate font-display text-lg font-bold leading-tight tracking-tight text-content sm:text-xl">
              {readout}
            </h2>
            <p className="mt-0.5 text-[10px] font-bold tabular-nums text-content-tertiary">
              {date}
            </p>
          </div>
        </div>

        {/* ——— Stepper control group ——— */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={labels.pickDate}
            className="flex items-stretch gap-1 rounded-2xl border border-line bg-sunken p-1.5"
          >
            <button
              type="button"
              onClick={() => onDateChange(shiftDayKey(date, -1))}
              className={cn(stepperButton, "h-11")}
              aria-label={labels.prevDay}
              title={labels.prevDay}
            >
              <PrevIcon size={19} strokeWidth={2.25} />
            </button>
            <label htmlFor={inputId} className="sr-only">
              {labels.pickDate}
            </label>
            <div className="relative flex items-center">
              <Calendar
                size={15}
                aria-hidden="true"
                className="pointer-events-none absolute start-2.75 top-1/2 -translate-y-1/2 text-content-tertiary"
              />
              <input
                id={inputId}
                type="date"
                value={date}
                onChange={(e) => onDateChange(e.target.value)}
                className="h-11 w-[9.5rem] rounded-xl bg-raised pe-2 ps-8 text-start text-xs font-bold tabular-nums text-content outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>
            <button
              type="button"
              onClick={() => onDateChange(shiftDayKey(date, 1))}
              className={cn(stepperButton, "h-11")}
              aria-label={labels.nextDay}
              title={labels.nextDay}
            >
              <NextIcon size={19} strokeWidth={2.25} />
            </button>
          </div>
          <button
            type="button"
            onClick={() => onDateChange(todayKeyValue)}
            aria-pressed={isToday}
            className={cn(
              "h-12 rounded-2xl border px-4 text-xs font-black transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              isToday
                ? "border-accent/25 bg-accent/10 text-content-accent"
                : "border-line bg-raised text-content-secondary hover:border-line-strong hover:text-content",
            )}
          >
            {labels.today}
          </button>
        </div>
      </div>
    </section>
  );
}

export default DateCommandBar;
