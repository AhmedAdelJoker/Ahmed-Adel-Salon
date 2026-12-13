import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDownCircle, ArrowUpCircle, TrendingUp, Wallet } from "lucide-react";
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
  drawer: { balance: number; open_shifts: number; expected_cash?: number | null; opening_cash?: number | null };
  loading?: boolean;
  /** Frontend scope label (preset/month/range). Wins over the backend's
   * period label, which now only ever says "custom" for explicit bounds. */
  periodLabel?: string;
}

/**
 * Phase 2 (Shade Card, DESIGN.md §15): the vault header is a quiet
 * zone ramp — opening / in / out / closing on hairline rules with
 * tabular mono figures. It replaces the giant hero metric on a
 * radial gradient with premium shadow: same numbers, no theatre.
 * The period filter above scopes in/out/net; opening is derived
 * (closing − net) so the ramp always reconciles.
 */
export function CashboxHero({ summary, drawer, loading = false, periodLabel: periodLabelProp }: CashboxHeroProps) {
  const { t } = useTranslation("owner");
  const periodLabel = useMemo(
    () => periodLabelProp ?? translatePeriodLabel(summary.period_label, t),
    [periodLabelProp, summary.period_label, t],
  );
  const netPositive = summary.period_net >= 0;
  const openingBalance = summary.cash_balance - summary.period_net;

  return (
    <section
      aria-label={t("cashbox.financialCommandCenter")}
      aria-busy={loading || undefined}
      className="overflow-hidden rounded-2xl border border-line bg-raised"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 sm:px-5">
        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-content-secondary">
          {t("cashbox.currentBalance")}
          <span className="ms-2 font-bold normal-case tracking-normal text-content-tertiary">
            {t("cashbox.currentBalanceHint")}
          </span>
        </p>
        <Badge variant="secondary" className="rounded-full border-line/70 bg-sunken px-3 py-1 text-[10px] font-black">
          {periodLabel}
        </Badge>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4" role="status" aria-label={t("inventory.loading")}>
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-24 animate-pulse bg-raised" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
          <ZoneCell
            label={t("cashbox.openingBalance")}
            value={openingBalance}
            sub={periodLabel}
          />
          <ZoneCell
            icon={ArrowUpCircle}
            label={t("cashbox.zoneIn")}
            value={summary.period_in}
            tone="success"
            sub={`${t("cashbox.cashTiny")} ${formatCurrency(summary.period_cash_in)} · ${t("cashbox.nonCashTiny")} ${formatCurrency(summary.period_non_cash_in)}`}
          />
          <ZoneCell
            icon={ArrowDownCircle}
            label={t("cashbox.zoneOut")}
            value={summary.period_out}
            tone="danger"
            sub={`${t("cashbox.cashTiny")} ${formatCurrency(summary.period_cash_out)} · ${t("cashbox.nonCashTiny")} ${formatCurrency(summary.period_non_cash_out)}`}
          />
          <ZoneCell
            label={t("cashbox.closingBalance")}
            value={summary.cash_balance}
            emphasis
            sub={`${t("cashbox.cashBalance")} ${formatCurrency(summary.cash_balance_detail)} · ${t("cashbox.digitalBalance")} ${formatCurrency(summary.non_cash_balance)}`}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line bg-sunken/30 px-4 py-2.5 text-[11px] font-bold text-content-secondary sm:px-5">
        <span className="inline-flex items-center gap-1.5">
          <TrendingUp size={13} aria-hidden className="text-content-accent" />
          {t("cashbox.periodNet")}:
          <span
            className={cn("font-mono font-black tabular-nums", netPositive ? "text-success-content" : "text-danger-content")}
            dir="ltr"
          >
            {netPositive ? "+" : ""}
            {formatCurrency(summary.period_net)}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Wallet size={13} aria-hidden />
          {t("cashbox.cashBalance")}:
          <span className="font-mono font-black tabular-nums text-content" dir="ltr">
            {formatCurrency(summary.cash_balance_detail)}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          {t("cashbox.digitalBalance")}:
          <span className="font-mono font-black tabular-nums text-content" dir="ltr">
            {formatCurrency(summary.non_cash_balance)}
          </span>
        </span>
        <span className="ms-auto inline-flex items-center gap-2">
          {t("cashbox.operationalStatus")}:
          <Badge
            variant={drawer.open_shifts > 0 ? "warning" : "success"}
            className={cn(
              "rounded-full px-2.5 py-1 text-[10px] font-black",
              drawer.open_shifts > 0 ? "text-warning-content" : "text-success-content",
            )}
          >
            {drawer.open_shifts > 0
              ? t("cashbox.openShiftsCount", { count: drawer.open_shifts })
              : t("cashbox.noOpenShifts")}
          </Badge>
          <span className="inline-flex items-center gap-1.5">
            {drawer.expected_cash != null ? t("cashbox.drawerExpected") : t("cashbox.drawerBalance")}:
            <span className="font-mono font-black tabular-nums text-content" dir="ltr">
              {formatCurrency(drawer.balance)}
            </span>
            {drawer.opening_cash != null ? (
              <span className="text-content-tertiary">
                ({t("cashbox.drawerOpening")}: <span className="font-mono tabular-nums" dir="ltr">{formatCurrency(drawer.opening_cash)}</span>)
              </span>
            ) : null}
          </span>
        </span>
      </div>
    </section>
  );
}

function ZoneCell({
  icon: Icon,
  label,
  value,
  sub,
  tone,
  emphasis = false,
}: {
  icon?: typeof ArrowUpCircle;
  label: string;
  value: number;
  sub?: string;
  tone?: "success" | "danger";
  emphasis?: boolean;
}) {
  const toneClass = tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : "text-content";
  return (
    <div className="min-w-0 bg-raised px-4 py-4 sm:px-5">
      <p className={cn("flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.14em]", tone ? toneClass : "text-content-tertiary")}>
        {Icon ? <Icon size={12} aria-hidden /> : null}
        {label}
      </p>
      <p
        className={cn(
          "cb-money mt-1.5 truncate font-mono font-black tabular-nums",
          emphasis ? "text-2xl text-content" : "text-xl",
          !emphasis && toneClass,
          !emphasis && !tone && "text-content",
        )}
        dir="ltr"
        title={formatCurrency(value)}
      >
        {formatCurrency(value)}
      </p>
      {sub ? (
        <p className="mt-1 truncate text-[10px] font-bold text-content-tertiary" title={sub}>
          {sub}
        </p>
      ) : null}
    </div>
  );
}

export default CashboxHero;
