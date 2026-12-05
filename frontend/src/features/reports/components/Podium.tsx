import { EmptyState } from "@/components/shared/EmptyState";
import { Award, Crown, Medal, Trophy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { motion, useReducedMotion } from "framer-motion";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { moneyValue } from "@/features/reports";

interface PodiumRow {
  employee_id: number;
  employee_name: string;
  sales?: number | null;
  commission?: number | null;
  service_count?: number;
}

/** Medal treatment per rank. Winner gets the louder warm treatment — a
 *  tinted gradient card and an accent glow — while 2nd/3rd stay restrained so
 *  the top performer reads as the champion. Colors come from the status
 *  tokens so they adapt to light and dark themes. */
const MEDALS = [
  {
    Icon: Crown,
    chip: "border-warning-line bg-warning-bg text-warning-content",
    card: "border-warning-line bg-gradient-to-b from-warning-bg via-raised to-raised",
    bar: "from-transparent via-warning to-transparent",
    glow: "shadow-premium",
    labelKey: "empReports.rankFirst",
  },
  {
    Icon: Medal,
    chip: "border-neutral-line bg-neutral-bg text-neutral-content",
    card: "border-line bg-raised",
    bar: "from-transparent via-neutral to-transparent",
    glow: "",
    labelKey: "empReports.rankSecond",
  },
  {
    Icon: Award,
    chip: "border-info-line bg-info-bg text-info-content",
    card: "border-line bg-raised",
    bar: "from-transparent via-info to-transparent",
    glow: "",
    labelKey: "empReports.rankThird",
  },
] as const;

/**
 * Top-3 podium: stacked horizontal rows on mobile, center-elevated winner
 * with a height ramp on desktop. Entrance is a rise-in per column and is
 * skipped entirely under reduced motion.
 *
 * A figure the API did not send stays "no data" (a dash) — it is not the
 * same statement as a barber who earned nothing.
 */
export function Podium({ rows }: { rows: PodiumRow[] }) {
  const { t } = useTranslation("owner");
  const reducedMotion = useReducedMotion();
  const top = rows.slice(0, 3);

  if (!top.length) {
    return (
      <EmptyState
        variant="section"
        icon={Trophy}
        title={t("empReports.noDataTitle")}
        message={t("empReports.noDataSub")}
      />
    );
  }

  // Display order: mobile 1-2-3, desktop 2-1-3 with the winner elevated
  const order = ["order-1 sm:order-2", "order-2 sm:order-1", "order-3"];
  const desktopMinH = ["sm:min-h-[17rem]", "sm:min-h-[14.5rem]", "sm:min-h-[13.25rem]"];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end sm:gap-4">
      {top.map((row, i) => {
        const medal = MEDALS[i];
        const isWinner = i === 0;
        const medalLabel = t(medal.labelKey);
        const sales = moneyValue(row.sales);
        const commission = moneyValue(row.commission);
        const meta: Array<{ label: string; value: string | null }> = [];
        if (row.commission !== undefined) {
          meta.push({
            label: t("empReports.thCommission"),
            value: commission === null ? null : formatCurrency(commission),
          });
        }
        if (row.service_count !== undefined) {
          meta.push({ label: t("empReports.thServices"), value: formatNumber(row.service_count) });
        }
        return (
          <motion.article
            key={row.employee_id}
            initial={reducedMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: reducedMotion ? 0 : i * 0.08, ease: "easeOut" }}
            className={cn(
              "relative flex items-center gap-3 overflow-hidden rounded-2xl border p-3 shadow-sm transition-all duration-base ease-smooth",
              "sm:flex-col sm:items-stretch sm:gap-0 sm:p-0 sm:text-center",
              medal.card,
              medal.glow,
              desktopMinH[i],
              order[i],
              isWinner && "sm:-translate-y-3",
              isWinner ? "hover:shadow-elev4" : "hover:shadow-premium",
            )}
            aria-label={`${medalLabel}: ${row.employee_name}`}
          >
            {/* Medal disc + rank */}
            <div className="flex shrink-0 flex-col items-center sm:order-1 sm:pt-5">
              <div
                className={cn(
                  "flex h-12 w-12 items-center justify-center rounded-2xl border sm:h-14 sm:w-14",
                  medal.chip,
                  isWinner && "shadow-accent",
                )}
              >
                <medal.Icon
                  size={isWinner ? 26 : 22}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </div>
              <span className="mt-1.5 hidden text-[9px] font-black uppercase tracking-[0.22em] text-content-tertiary sm:block">
                {medalLabel}
              </span>
            </div>

            {/* Identity */}
            <div className="min-w-0 flex-1 sm:order-2 sm:flex sm:flex-col sm:items-center sm:px-4 sm:pt-2">
              <div className="flex min-w-0 items-center gap-2 sm:w-full sm:justify-center">
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-xs font-black text-content-accent sm:h-9 sm:w-9"
                >
                  {String(row.employee_name || "?").trim().charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 text-start sm:text-center">
                  <span className="block text-[9px] font-black uppercase tracking-[0.22em] text-content-tertiary sm:hidden">
                    {medalLabel}
                  </span>
                  <span
                    className="block truncate text-sm font-black tracking-tight text-content sm:text-base"
                    title={row.employee_name}
                  >
                    {row.employee_name}
                  </span>
                </span>
              </div>
              {meta.length > 0 && (
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-bold text-content-tertiary sm:mt-1.5 sm:justify-center">
                  {meta.map((m, idx) => (
                    <span key={idx} className="inline-flex items-baseline gap-1 tabular-nums">
                      {idx > 0 && <span aria-hidden="true" className="text-line-strong">·</span>}
                      <span>{m.label}</span>
                      <span dir="ltr" className="font-black text-content-secondary">
                        {m.value === null ? "—" : m.value}
                      </span>
                    </span>
                  ))}
                </p>
              )}
            </div>

            {/* Figures — footer strip on desktop, end-aligned on mobile */}
            <div className="shrink-0 text-end sm:order-3 sm:w-full sm:border-t sm:border-line sm:px-4 sm:py-3 sm:text-center">
              <p dir="ltr" className="break-words text-base font-black tabular-nums tracking-tight text-content sm:text-xl">
                {sales === null ? "—" : formatCurrency(sales)}
              </p>
              <p className="text-[9px] font-black uppercase tracking-[0.18em] text-content-tertiary">
                {t("empReports.thSales")}
              </p>
            </div>

            {/* Height-ramp pillar */}
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-x-0 bottom-0 hidden h-1.5 bg-gradient-to-r sm:block",
                medal.bar,
              )}
            />
            {/* Ghost rank numeral */}
            <span
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute bottom-2 end-3 hidden select-none font-display text-4xl font-black leading-none opacity-[0.06] sm:block",
                isWinner ? "text-content-accent" : "text-content",
              )}
            >
              {i + 1}
            </span>
          </motion.article>
        );
      })}
    </div>
  );
}

export default Podium;
