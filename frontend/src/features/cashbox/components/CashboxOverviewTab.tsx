import { AlertTriangle, ChevronLeft, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CashboxCharts } from "@/features/cashbox/components/CashboxCharts";
import { CashboxHero, type CashboxHeroSummary } from "@/features/cashbox/components/CashboxHero";
import { CashboxInsights } from "@/features/cashbox/components/CashboxInsights";
import { CashboxJournal } from "@/features/cashbox/components/CashboxJournal";
import { NeedsAttention } from "@/features/cashbox/components/NeedsAttention";
import { LedgerLoading, TransactionError } from "@/features/cashbox/components/JournalStates";
import type { CashboxAnomaly, CashboxInsights as CashboxInsightsPayload, CashboxTrendPoint, Transaction } from "@/types/cashbox";

/**
 * The Overview tab: hero KPIs, trend charts, anomaly insights and the five
 * most recent movements. Presentational - every value and callback is passed
 * in by the page, which owns the data hooks, the view/void dialog state and
 * the cross-tab navigation.
 */
export function CashboxOverviewTab({
  error,
  refresh,
  summary,
  drawer,
  loading,
  scopeLabel,
  trend,
  insights,
  insightsLoading,
  onInspect,
  transactions,
  transactionsError,
  transactionsLoading,
  onView,
  onPrint,
  onVoid,
  canViewSettlement,
  onPrintSelected,
  onViewAll,
  isRtl,
}: {
  error: string | null;
  refresh: () => Promise<void>;
  summary: CashboxHeroSummary;
  drawer: { balance: number; open_shifts: number; expected_cash?: number | null; opening_cash?: number | null };
  loading: boolean;
  scopeLabel: string;
  trend: CashboxTrendPoint[];
  insights: CashboxInsightsPayload | null;
  insightsLoading: boolean;
  onInspect: (anomaly: CashboxAnomaly) => void;
  transactions: Transaction[];
  transactionsError: string | null;
  transactionsLoading: boolean;
  onView: (row: Transaction) => void;
  onPrint: (id: number) => void;
  onVoid: (row: Transaction) => void;
  canViewSettlement: boolean;
  onPrintSelected: (ids: number[]) => void;
  onViewAll: () => void;
  isRtl: boolean;
}) {
  const { t } = useTranslation("owner");
  return (
    <>
      {error ? (
        <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-danger-line bg-danger-bg px-6 py-8 text-center sm:flex-row sm:justify-between">
          <div className="flex min-w-0 items-center gap-3 text-start">
            <div aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-danger-line bg-raised text-danger-content">
              <AlertTriangle size={22} strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <p className="text-base font-black text-danger-content">{t("cashbox.loadError")}</p>
              <p className="mt-1 max-w-md text-xs font-bold text-danger-content/90">{error}</p>
            </div>
          </div>
          <Button variant="danger" size="sm" onClick={() => void refresh()} className="gap-2 rounded-xl px-4">
            <RefreshCw size={14} aria-hidden /> {t("cashbox.retry")}
          </Button>
        </div>
      ) : (
        <>
          <NeedsAttention />
          <CashboxHero summary={summary} drawer={drawer} loading={loading} periodLabel={scopeLabel} />
        </>
      )}

      {!error && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
          <div className="min-w-0 xl:col-span-3">
            <CashboxCharts trend={trend} />
          </div>
          <div className="min-w-0 xl:col-span-2">
            <CashboxInsights insights={insights} loading={insightsLoading} onInspect={onInspect} />
          </div>
        </div>
      )}

      <section aria-label={t("cashbox.recentMovements")} className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-black text-content">{t("cashbox.recentMovements")}</h2>
            <p className="mt-0.5 text-xs font-bold text-content-secondary">{t("cashbox.recentMovementsHint")}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onViewAll} className="h-10 shrink-0 gap-1 rounded-xl px-3 text-xs font-bold text-content-accent">
            {t("cashbox.viewAll")} <ChevronLeft size={14} aria-hidden className={isRtl ? "rotate-180" : ""} />
          </Button>
        </div>
        {transactionsError ? (
          <TransactionError message={transactionsError} onRetry={() => void refresh()} />
        ) : transactionsLoading && transactions.length === 0 ? (
          <LedgerLoading label={t("inventory.loading")} />
        ) : (
          <div aria-busy={transactionsLoading || undefined}>
            <CashboxJournal
              rows={transactions.slice(0, 5)}
              onView={onView}
              onPrint={onPrint}
              onVoid={onVoid}
              showSettlementLink={canViewSettlement}
              onPrintSelected={onPrintSelected}
            />
          </div>
        )}
      </section>
    </>
  );
}

export default CashboxOverviewTab;