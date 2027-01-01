import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { useTranslation } from "react-i18next";

import api from "@/services/api";
import { chartColorAlpha } from "@/lib/core/chart";
import { cn, formatNumber } from "@/lib/core/utils";

import type { CustomerCohortsPayload } from "@/features/operational-reports/apiTypes";
import { OpEmpty, OpPanel } from "@/features/operational-reports/components/OpPrimitives";
import { salonDayKey } from "@/features/operational-reports/utils";

const MONTHS = 12;

/** "2026-09" -> an absolute month counter for offset arithmetic. */
function monthIndex(cohort: string): number | null {
  const [year, month] = cohort.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return null;
  return year * 12 + (month - 1);
}

/**
 * Customer retention by monthly cohort (GET /reports/customer-cohorts).
 *
 * Rows are the salon month of each customer's first real invoice; column n
 * is the share of that cohort that bought again n months later. Cells past
 * the current salon month are months that have not happened yet — they
 * render as a muted dash instead of a misleading 0%.
 */
export function CohortRetentionPanel({ locale }: { locale: string }) {
  const { t } = useTranslation("owner");
  const { data, isLoading, isError } = useQuery({
    queryKey: ["reports-customer-cohorts"],
    queryFn: async () =>
      (await api.get("/reports/customer-cohorts")).data as CustomerCohortsPayload,
    staleTime: 60_000,
    retry: false,
  });

  const monthFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale.startsWith("en") ? "en-GB" : "ar-EG", {
        month: "short",
        year: "numeric",
      }),
    [locale],
  );

  const rows = useMemo(() => {
    const cohorts = data?.cohorts ?? [];
    // The API returns oldest first; the newest cohort reads first here.
    const ordered = [...cohorts].reverse();
    // "Future" anchors to the current salon month, not to the newest cohort:
    // a quiet month with no first-time buyers must not hide real past months.
    const todayKey = salonDayKey(new Date());
    const currentIdx = todayKey ? monthIndex(todayKey.slice(0, 7)) : null;
    return ordered.map((cohort) => {
      const [year, month] = cohort.cohort.split("-").map(Number);
      const idx = monthIndex(cohort.cohort);
      return {
        ...cohort,
        label: monthFormatter.format(new Date(year, (month || 1) - 1, 1)),
        elapsed:
          idx !== null && currentIdx !== null
            ? Math.min(MONTHS - 1, Math.max(0, currentIdx - idx))
            : MONTHS - 1,
      };
    });
  }, [data, monthFormatter]);

  const title = t("opRep.cohorts.title");
  const subtitle = t("opRep.cohorts.subtitle");

  if (isLoading) {
    return (
      <OpPanel title={title} subtitle={subtitle} icon={Repeat}>
        <div className="h-64 animate-pulse rounded-xl bg-sunken/60" aria-hidden="true" />
      </OpPanel>
    );
  }

  // A failed fetch is not an empty retention table - say which it is
  // (a failed background refetch keeps the cached rows).
  if (isError && !rows.length) {
    return (
      <OpPanel title={title} subtitle={subtitle} icon={Repeat}>
        <OpEmpty title={t("opRep.cohorts.unavailableTitle")} hint={t("opRep.cohorts.unavailableHint")} />
      </OpPanel>
    );
  }

  if (!rows.length) {
    return (
      <OpPanel title={title} subtitle={subtitle} icon={Repeat}>
        <OpEmpty title={t("opRep.cohorts.emptyTitle")} hint={t("opRep.cohorts.emptyHint")} />
      </OpPanel>
    );
  }

  return (
    <OpPanel title={title} subtitle={subtitle} icon={Repeat}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-[11px]">
          <thead>
            <tr className="text-content-tertiary">
              <th scope="col" className="px-2 py-1.5 text-start font-black">
                {t("opRep.cohorts.colCohort")}
              </th>
              <th scope="col" className="px-2 py-1.5 text-center font-black">
                {t("opRep.cohorts.colSize")}
              </th>
              {Array.from({ length: MONTHS }, (_, i) => (
                <th key={i} scope="col" dir="ltr" className="px-1 py-1.5 text-center font-black tabular-nums">
                  +{i}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.cohort} className="border-t border-line/60">
                <th scope="row" className="whitespace-nowrap px-2 py-1 text-start font-black text-content">
                  {row.label}
                </th>
                <td className="px-2 py-1 text-center font-bold tabular-nums text-content-secondary">
                  {formatNumber(row.size)}
                </td>
                {Array.from({ length: MONTHS }, (_, i) => {
                  if (i > row.elapsed) {
                    return (
                      <td key={i} className="p-0.5">
                        <span className="block rounded-md bg-sunken/50 px-1 py-1 text-center font-black text-content-tertiary">
                          —
                        </span>
                      </td>
                    );
                  }
                  const pct = Math.min(100, Math.max(0, row.retention[i] ?? 0));
                  return (
                    <td key={i} className="p-0.5">
                      <span
                        className={cn(
                          "block rounded-md px-1 py-1 text-center font-black tabular-nums",
                          pct >= 55 ? "text-white" : "text-content",
                        )}
                        style={{ backgroundColor: chartColorAlpha("var(--accent)", Math.max(6, pct)) }}
                        title={`${row.label} · +${i} = ${Math.round(pct)}%`}
                      >
                        {Math.round(pct)}%
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] font-bold text-content-tertiary">{t("opRep.cohorts.footNote")}</p>
      {/* The panel is all-time by contract: the page's date range above does
          not scope it, and saying so beats a header that implies it does. */}
      <p className="text-[11px] font-bold text-content-tertiary">{t("opRep.cohorts.allTimeNote")}</p>
    </OpPanel>
  );
}
