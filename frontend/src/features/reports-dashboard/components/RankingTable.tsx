import { ArrowDown, Trophy } from "lucide-react";

import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { cn, formatCurrency } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";

export interface RankRow {
  name: string;
  revenue: number;
  /** The second measure: invoices for staff, units sold for services. */
  count: number;
  countLabel: string;
  /** Staff id for drill-downs (owner cockpit scopes the dashboard to them). */
  id?: number;
}

export interface RankingTableProps {
  title: string;
  rows: RankRow[] | null;
  unavailable?: boolean;
  emptyMessage?: string;
  className?: string;
  /** Row drill-down; the name cell becomes a button when provided. */
  onRowClick?: (row: RankRow) => void;
}

const money = (value: number) => formatCurrency(value);

/**
 * Ranked revenue table for the cockpit.
 *
 * Replaces the pie chart as the primary "who is doing what" view, because a pie
 * answers "what share" and the question an owner actually asks is "who, and how
 * much". The percentages are still there as bar widths, so the share reading is
 * not lost -- it just stops being the only way to read the chart.
 *
 * Densely set on purpose: rows are 28px rather than the 56px cards used
 * elsewhere on the dashboard. At executive density the eye scans a column, and
 * vertical padding fights that.
 *
 * Rows are scaled against the top row rather than against the total, so the
 * leader always fills the bar. A ranking where every bar is short because it is a
 * share of a large total is harder to compare than one normalised to the top.
 */
export function RankingTable({
  title,
  rows,
  unavailable = false,
  emptyMessage,
  className,
  onRowClick,
}: RankingTableProps) {
  const { t } = useTranslation("owner");
  const leader = rows?.[0]?.revenue ?? 0;
  const resolvedEmpty = emptyMessage ?? t("rankingTable.noData");

  return (
    <div
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-xl border border-line bg-raised",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h4 className="text-[11px] font-black text-content-secondary">
          {title}
        </h4>
        {rows && rows.length > 0 && (
          <span className="text-xs font-black text-content-secondary">{rows.length}</span>
        )}
      </div>

      {unavailable ? (
        <p className="px-4 py-6 text-center text-xs font-bold text-content-secondary">
          {t("rankingTable.loadFailed")}
        </p>
      ) : !rows || rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs font-bold text-content-secondary">
          {resolvedEmpty}
        </p>
      ) : (
        <table className="w-full border-collapse text-start">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="border-b border-line bg-sunken/60">
              <th
                scope="col"
                className="px-4 py-2 text-xs font-black text-content-secondary"
              >
                #
              </th>
              <th
                scope="col"
                className="px-2 py-2 text-xs font-black text-content-secondary"
              >
                {t("rankingTable.name")}
              </th>
              <th
                scope="col"
                className="px-4 py-2 text-xs font-black text-content-secondary"
              >
                {t("rankingTable.revenue")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const share = leader > 0 ? (row.revenue / leader) * 100 : 0;
              const isLeader = index === 0 && row.revenue > 0;

              return (
                <tr
                  key={row.id ?? row.name}
                  className="group border-b border-line/50 transition-colors last:border-0 hover:bg-sunken"
                >
                  <td className="w-8 py-1.5 pe-1 ps-4 align-middle">
                    <span className="flex items-center justify-center">
                      {isLeader ? (
                        <Trophy size={12} className="text-accent" aria-label={t("rankingTable.top")} />
                      ) : (
                        <span className="text-xs font-black tabular-nums text-content-secondary">
                          {index + 1}
                        </span>
                      )}
                    </span>
                  </td>

                  <td className="py-1.5 pe-4 ps-2 align-middle">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="flex items-baseline gap-2">
                        {onRowClick ? (
                          <button
                            type="button"
                            onClick={() => onRowClick(row)}
                            className="truncate text-xs font-black text-content text-start underline-offset-2 transition-colors hover:text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-sm"
                          >
                            {row.name}
                          </button>
                        ) : (
                          <span className="truncate text-xs font-black text-content">
                            {row.name}
                          </span>
                        )}
                        <span className="shrink-0 text-xs font-bold text-content-secondary">
                          {row.count.toLocaleString(getIntlLocale(i18n.language))} {row.countLabel}
                        </span>
                      </span>
                      <span className="h-1 w-full overflow-hidden rounded-full bg-sunken">
                        <span
                          className="block h-full rounded-full bg-accent transition-all"
                          style={{ width: `${Math.max(share, row.revenue > 0 ? 3 : 0)}%` }}
                        />
                      </span>
                    </div>
                  </td>

                  <td className="py-1.5 pe-4 ps-2 text-end align-middle">
                    <span className="text-xs font-black tabular-nums text-content">
                      {money(row.revenue)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Small inline delta used in the day-status strip. */
export function Delta({
  value,
  suffix = "%",
  className,
}: {
  value: number | null;
  suffix?: string;
  className?: string;
}) {
  const { t } = useTranslation("owner");
  // No baseline means no comparison. Showing "+100%" against a baseline that was
  // never measured is the single most misleading thing a delta can do.
  if (value === null) {
    return (
      <span className={cn("text-xs font-black text-content-secondary", className)}>
        {t("rankingTable.noComparison")}
      </span>
    );
  }

  const flat = Math.round(value) === 0;
  const up = value > 0;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-[11px] font-black tabular-nums",
        flat ? "text-content-secondary" : up ? "text-success" : "text-danger",
        className,
      )}
    >
      {!flat && <ArrowDown size={13} className={up ? "rotate-180" : ""} />}
      {flat ? t("rankingTable.flat") : `${up ? "+" : ""}${Math.round(value)}${suffix}`}
    </span>
  );
}