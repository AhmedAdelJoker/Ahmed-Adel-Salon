import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CreditCard,
  Landmark,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency } from "@/lib/core/utils";
import { translatePeriodLabel } from "@/features/cashbox/utils/cashboxHelpers";

export interface CashboxHeroSummary {
  cash_balance: number;
  cash_balance_detail: number;
  non_cash_balance: number;
  period_in: number;
  period_out: number;
  period_net: number;
  period_cash_in: number;
  period_cash_out: number;
  period_non_cash_in: number;
  period_non_cash_out: number;
  period_label: string;
}

interface CashboxHeroProps {
  summary: CashboxHeroSummary;
  drawer: { balance: number; open_shifts: number };
  loading?: boolean;
}

export function CashboxHero({ summary, drawer, loading = false }: CashboxHeroProps) {
  const { t } = useTranslation("owner");
  const periodLabel = useMemo(
    () => translatePeriodLabel(summary.period_label, t),
    [summary.period_label, t],
  );
  const netPositive = summary.period_net >= 0;

  return (
    <section
      aria-label={t("cashbox.financialCommandCenter")}
      aria-busy={loading || undefined}
      className="cb-command-hero relative overflow-hidden rounded-[1.5rem] border border-line shadow-premium"
    >
      <div className="grid lg:grid-cols-[minmax(0,1.55fr)_minmax(18rem,0.75fr)]">
        <div className="cb-balance-panel relative min-w-0 overflow-hidden p-5 sm:p-7">
          <Landmark
            aria-hidden
            className="pointer-events-none absolute end-0 top-0 size-40 text-content-accent opacity-[0.045]"
            strokeWidth={1}
          />
          <div className="relative flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-content-secondary">
              {t("cashbox.currentBalance")}
            </p>
            <Badge variant="secondary" className="rounded-full border-line/70 bg-raised/70 px-3 py-1 text-[10px] font-black">
              {periodLabel}
            </Badge>
          </div>

          {loading ? (
            <div className="relative mt-5 space-y-5" role="status" aria-label={t("inventory.loading")}>
              <div className="h-14 w-3/4 animate-pulse rounded-xl bg-raised/60" />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="h-20 animate-pulse rounded-xl bg-raised/50" />
                <div className="h-20 animate-pulse rounded-xl bg-raised/50" />
              </div>
            </div>
          ) : (
            <>
              <p className="cb-money relative mt-3 font-mono text-[clamp(2.25rem,6vw,4.75rem)] font-black leading-[1.05] text-content" dir="ltr">
                {formatCurrency(summary.cash_balance)}
              </p>
              <p className="relative mt-2 text-xs font-bold text-content-secondary">
                {t("cashbox.currentBalanceHint")}
              </p>

              <div className="relative mt-6 grid gap-3 sm:grid-cols-2">
                <BalanceSplit
                  icon={Wallet}
                  label={t("cashbox.cashBalance")}
                  value={summary.cash_balance_detail}
                />
                <BalanceSplit
                  icon={CreditCard}
                  label={t("cashbox.digitalBalance")}
                  value={summary.non_cash_balance}
                />
              </div>
            </>
          )}
        </div>

        <div className="min-w-0 border-t border-line bg-raised/80 p-5 sm:p-6 lg:border-s lg:border-t-0">
          {loading ? (
            <div className="space-y-4" role="status" aria-label={t("inventory.loading")}>
              <div className="h-4 w-28 animate-pulse rounded bg-sunken" />
              <div className="h-10 w-40 animate-pulse rounded-xl bg-sunken" />
              <div className="h-20 animate-pulse rounded-xl bg-sunken" />
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-content-tertiary">
                <TrendingUp size={14} aria-hidden className="text-content-accent" />
                {t("cashbox.periodNet")}
              </div>
              <p className={cn("cb-money mt-2 font-mono text-3xl font-black leading-tight", netPositive ? "text-success-content" : "text-danger-content")} dir="ltr">
                {netPositive ? "+" : ""}{formatCurrency(summary.period_net)}
              </p>
              <p className="mt-1 text-xs font-bold text-content-secondary">{periodLabel}</p>

              <div className="mt-5 grid grid-cols-2 gap-2">
                <FlowStat
                  icon={ArrowUpCircle}
                  label={t("cashbox.zoneIn")}
                  value={summary.period_in}
                  cashValue={summary.period_cash_in}
                  digitalValue={summary.period_non_cash_in}
                  tone="success"
                />
                <FlowStat
                  icon={ArrowDownCircle}
                  label={t("cashbox.zoneOut")}
                  value={summary.period_out}
                  cashValue={summary.period_cash_out}
                  digitalValue={summary.period_non_cash_out}
                  tone="danger"
                />
              </div>

              <div className="mt-5 border-t border-line pt-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-black text-content-secondary">{t("cashbox.operationalStatus")}</span>
                  <Badge variant={drawer.open_shifts > 0 ? "warning" : "success"} className={cn("rounded-full px-2.5 py-1 text-[10px] font-black", drawer.open_shifts > 0 ? "text-warning-content" : "text-success-content")}>
                    {drawer.open_shifts > 0 ? t("cashbox.openShiftsCount", { count: drawer.open_shifts }) : t("cashbox.noOpenShifts")}
                  </Badge>
                </div>
                <div className="mt-3 flex items-end justify-between gap-3 rounded-xl border border-line bg-sunken/50 p-3">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-content-secondary">
                    <Wallet size={13} aria-hidden />
                    {t("cashbox.drawerBalance")}
                  </span>
                  <span className="cb-money min-w-0 text-end font-mono text-sm font-black tabular-nums text-content" dir="ltr">
                    {formatCurrency(drawer.balance)}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function BalanceSplit({ icon: Icon, label, value }: { icon: typeof Wallet; label: string; value: number }) {
  return (
    <div className="min-w-0 rounded-xl border border-line/80 bg-raised/65 p-3.5">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-content-secondary">
        <Icon size={13} aria-hidden className="text-content-accent" />
        <span>{label}</span>
      </div>
      <p className="cb-money mt-2 font-mono text-lg font-black tabular-nums text-content" dir="ltr">
        {formatCurrency(value)}
      </p>
    </div>
  );
}

function FlowStat({
  icon: Icon,
  label,
  value,
  cashValue,
  digitalValue,
  tone,
}: {
  icon: typeof Wallet;
  label: string;
  value: number;
  cashValue: number;
  digitalValue: number;
  tone: "success" | "danger";
}) {
  const { t } = useTranslation("owner");
  const toneClass = tone === "success" ? "text-success-content" : "text-danger-content";

  return (
    <div className="min-w-0 rounded-xl border border-line bg-sunken/35 p-3">
      <div className={cn("flex items-center gap-1.5 text-[10px] font-black", toneClass)}>
        <Icon size={12} aria-hidden />
        <span>{label}</span>
      </div>
      <p className={cn("cb-money mt-1.5 break-words font-mono text-sm font-black tabular-nums", toneClass)} dir="ltr">
        {formatCurrency(value)}
      </p>
      <dl className="mt-2 space-y-1 border-t border-line/70 pt-2 text-[10px] font-bold text-content-secondary">
        <div className="flex items-center justify-between gap-2">
          <dt>{t("cashbox.cashTiny")}</dt>
          <dd className="cb-money min-w-0 break-words text-end font-mono tabular-nums text-content" dir="ltr">{formatCurrency(cashValue)}</dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt>{t("cashbox.nonCashTiny")}</dt>
          <dd className="cb-money min-w-0 break-words text-end font-mono tabular-nums text-content" dir="ltr">{formatCurrency(digitalValue)}</dd>
        </div>
      </dl>
    </div>
  );
}

export default CashboxHero;
