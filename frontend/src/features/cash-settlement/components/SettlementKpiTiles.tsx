import { ArrowRightLeft, Banknote, WalletCards } from "lucide-react";
import { KpiTile } from "@/features/daily-summary/KpiTile";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import {
  formatSettlementVariance,
  settlementProgress,
  settlementStatusLabel,
  type SettlementStatus,
} from "@/features/daily-summary/settlement";
import type { CashSettlementRead } from "@/features/daily-summary/types";
import { formatMoneyExact } from "@/lib/core/utils";

export interface SettlementKpiTilesProps {
  summary: CashSettlementRead["summary"] | undefined;
  progress: ReturnType<typeof settlementProgress>;
  aggregateStatus: SettlementStatus;
  shiftCount: number;
  labels: ReturnType<typeof getDailySummaryLabels>;
}

/**
 * The four day-view KPI tiles (expected / actual / variance / net flow).
 * Presentational - the page owns the report summary, the memoized progress
 * and the aggregate status, and passes them in (CBS-001 split; labels-only,
 * no literal t() calls).
 */
export function SettlementKpiTiles({ summary, progress, aggregateStatus, shiftCount, labels }: SettlementKpiTilesProps) {
  return (
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile
        label={labels.settlementExpected}
        value={formatMoneyExact(summary?.total_expected)}
        icon={Banknote}
        tint="info"
        context={labels.settlementArchiveShifts(shiftCount)}
      />
      <KpiTile
        label={labels.settlementActual}
        value={formatMoneyExact(summary?.total_actual)}
        icon={WalletCards}
        tint="neutral"
        context={labels.settlementProgress(progress.counted, progress.total)}
      />
      <KpiTile
        label={labels.settlementVariance}
        value={progress.counted === 0 ? "—" : formatSettlementVariance(summary?.total_variance)}
        icon={ArrowRightLeft}
        tint={progress.counted === 0 ? "neutral" : aggregateStatus === "shortage" ? "danger" : aggregateStatus === "overage" ? "warning" : "success"}
        context={settlementStatusLabel(aggregateStatus, labels)}
      />
      <KpiTile
        label={labels.settlementNetFlow}
        value={formatMoneyExact(summary?.net_flow)}
        icon={ArrowRightLeft}
        tint="neutral"
        context={`${labels.settlementCashIn} ${formatMoneyExact(summary?.total_in)} − ${labels.settlementCashOut} ${formatMoneyExact(summary?.total_out)}`}
      />
    </section>
  );
}

export default SettlementKpiTiles;