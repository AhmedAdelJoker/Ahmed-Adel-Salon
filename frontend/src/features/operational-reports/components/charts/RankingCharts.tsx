import { useTranslation } from "react-i18next";

import { CHART_COLORS } from "@/lib/core/chart";
import { formatCurrency, formatNumber } from "@/lib/core/utils";

import type { ServiceRank } from "@/features/operational-reports/types";
import { OpEmpty, OpStatBar } from "@/features/operational-reports/components/OpPrimitives";

/**
 * Service ranking.
 *
 * Revenue first, count second — the old panel sorted by execution count and
 * reported a revenue of zero for every service, because it asked the invoice
 * item for a field that does not exist.
 */
export function ServiceRanking({
  rows,
  unavailable,
  emptyTitle,
  metric = "revenue",
}: {
  rows: ServiceRank[];
  unavailable?: boolean;
  emptyTitle: string;
  /** `count` for "most executed", `revenue` for "highest earning". */
  metric?: "count" | "revenue";
}) {
  const { t } = useTranslation("owner");

  if (unavailable) return <OpEmpty title={t("opRep.panel.unavailable")} />;
  if (!rows.length) return <OpEmpty title={emptyTitle} hint={t("opRep.services.emptyHint")} />;

  const max = Math.max(...rows.map((row) => (metric === "count" ? row.count : row.revenue)), 1);

  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <OpStatBar
          key={`${row.id ?? row.name}-${index}`}
          label={row.name}
          value={metric === "count" ? row.count : row.revenue}
          max={max}
          color={CHART_COLORS[index % CHART_COLORS.length]}
          trailing={`${formatCurrency(row.revenue)} • ${formatNumber(row.count)} ${t("opRep.services.times")}`}
        />
      ))}
    </div>
  );
}

/** A compact ranked list used where a full chart would be too heavy. */
export function RankList({
  rows,
  unavailable,
  emptyTitle,
}: {
  rows: Array<{ name: string; value: number; trailing?: string }>;
  unavailable?: boolean;
  emptyTitle: string;
}) {
  const { t } = useTranslation("owner");
  if (unavailable) return <OpEmpty title={t("opRep.panel.unavailable")} />;
  if (!rows.length) return <OpEmpty title={emptyTitle} />;

  const max = rows[0]?.value || 1;

  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <OpStatBar
          key={`${row.name}-${index}`}
          label={row.name}
          value={row.value}
          max={max}
          color={CHART_COLORS[index % CHART_COLORS.length]}
          trailing={row.trailing}
        />
      ))}
    </div>
  );
}
