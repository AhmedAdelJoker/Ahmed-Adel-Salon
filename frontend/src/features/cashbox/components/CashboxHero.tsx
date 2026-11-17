import { useMemo } from "react";
import type { ReactNode } from "react";
import { Wallet, Banknote, CreditCard, Lock, TrendingUp, TrendingDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency } from "@/lib/core/utils";
import { translatePeriodLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxTrendPoint } from "@/types/cashbox";

export interface CashboxHeroSummary {
  total_in: number;
  total_out: number;
  cash_balance: number;
  non_cash_balance: number;
  period_net: number;
  period_label: string;
}

interface CashboxHeroProps {
  summary: CashboxHeroSummary;
  drawer: { balance: number; open_shifts: number };
  trend: CashboxTrendPoint[];
  loading?: boolean;
}

const MAX_BAR = 100;

/**
 * Vault panorama for /owner/cashbox.
 *
 * The old page showed three flat cards side by side; this band answers the
 * two questions an owner opens the vault for: "what is in it" (the total,
 * split cash/digital) and "how did the week run" (the diverging 7-day
 * in/out strip). Everything else filters the ledger below.
 */
export function CashboxHero({ summary, drawer, trend, loading = false }: CashboxHeroProps) {
  const { t } = useTranslation("owner");
  const periodLabel = useMemo(
    () => translatePeriodLabel(summary.period_label, t),
    [summary.period_label, t],
  );
  const bars = trend.slice(-7);
  const peak = Math.max(1, ...bars.map((b) => Math.max(Number(b.in) || 0, Number(b.out) || 0)));
  const inflows = bars.reduce((sum, b) => sum + (Number(b.in) || 0), 0);
  const outflows = bars.reduce((sum, b) => sum + (Number(b.out) || 0), 0);
  const netPositive = Number(summary.total_in) - Number(summary.total_out) >= 0;

  return (
    <section
      aria-label={t("cashbox.heroKicker")}
      className="relative overflow-hidden rounded-3xl border border-primary/25 bg-gradient-to-l from-primary-strong via-primary to-primary-strong text-white shadow-premium"
    >
      {/* Ambient decoration */}
      <div
        aria-hidden
        className="pointer-events-none absolute -end-24 -top-24 h-72 w-72 rounded-full bg-white/10 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -start-20 bottom-[-4rem] h-56 w-56 rounded-full bg-black/20 blur-3xl"
      />
      <Wallet
        aria-hidden
        size={200}
        strokeWidth={1}
        className="pointer-events-none absolute -bottom-8 -end-8 rotate-12 text-white/10"
      />

      <div className="relative grid gap-6 p-5 sm:p-6 lg:grid-cols-12 lg:gap-8 lg:p-7">
        {/* Left: the balance */}
        <div className="flex flex-col justify-between gap-6 lg:col-span-6">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-white/70">
              <Wallet size={13} strokeWidth={2.5} />
              {t("cashbox.heroKicker")}
            </div>
            {loading ? (
              <>
                <div aria-hidden className="mt-3 h-14 w-56 animate-pulse rounded-2xl bg-white/15" />
                <div aria-hidden className="mt-3 h-4 w-48 animate-pulse rounded-lg bg-white/10" />
              </>
            ) : (
              <>
                <p className="mt-3 text-4xl font-black leading-none tracking-tight tabular-nums sm:text-5xl">
                  {formatCurrency(netPositive ? summary.cash_balance : -summary.cash_balance)}
                </p>
                <p className="mt-2 text-xs font-bold text-white/75 sm:text-sm">
                  {t("cashbox.inShort")} {formatCurrency(summary.total_in)} · {t("cashbox.outShort")}{" "}
                  {formatCurrency(summary.total_out)} · {periodLabel}
                </p>
              </>
            )}
          </div>

          <div className="inline-flex items-center gap-3 rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 backdrop-blur-sm w-fit">
            {netPositive ? (
              <TrendingUp size={16} strokeWidth={2.2} aria-hidden />
            ) : (
              <TrendingDown size={16} strokeWidth={2.2} aria-hidden />
            )}
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.16em] text-white/60">
                {t("cashbox.netAll")}
              </p>
              <p dir="ltr" className="text-lg font-black tabular-nums leading-tight">
                {netPositive ? "+" : ""}
                {formatCurrency(summary.total_in - summary.total_out)}
              </p>
            </div>
          </div>
        </div>

        {/* Right: the 7-day pulse */}
        <div className="flex flex-col justify-between gap-4 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/70">
              {t("cashbox.flow7d")}
            </p>
            <div className="flex items-center gap-3 text-[9px] font-black uppercase tracking-wide text-white/70">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="h-2 w-2 rounded-sm bg-emerald-300" /> {t("cashbox.tabIn")}
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="h-2 w-2 rounded-sm bg-rose-300" /> {t("cashbox.tabOut")}
              </span>
            </div>
          </div>

          <div className="flex h-28 items-end gap-1.5" aria-hidden>
            {bars.map((bar) => {
              const inH = (Math.max(0, Number(bar.in) || 0) / peak) * MAX_BAR;
              const outH = (Math.max(0, Number(bar.out) || 0) / peak) * MAX_BAR;
              return (
                <div key={bar.date} className="flex flex-1 flex-col items-center justify-end gap-1">
                  <div
                    className="w-full max-w-[22px] rounded-t-[4px] bg-emerald-300/90"
                    style={{ height: `${Math.max(inH, 5)}%` }}
                    title={`${bar.label} — ${t("cashbox.tabIn")}: ${formatCurrency(bar.in)}`}
                  />
                  <div
                    className="w-full max-w-[22px] rounded-b-[4px] bg-rose-300/90"
                    style={{ height: `${Math.max(outH, 5)}%` }}
                    title={`${bar.label} — ${t("cashbox.tabOut")}: ${formatCurrency(bar.out)}`}
                  />
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 backdrop-blur-sm">
              <p className="text-[8px] font-black uppercase tracking-[0.16em] text-white/60">{t("cashbox.inflows7d")}</p>
              <p className="text-sm font-black tabular-nums">{formatCurrency(inflows)}</p>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 backdrop-blur-sm">
              <p className="text-[8px] font-black uppercase tracking-[0.16em] text-white/60">{t("cashbox.outflows7d")}</p>
              <p className="text-sm font-black tabular-nums">{formatCurrency(outflows)}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom strip: the ledger at a glance */}
      <div className="relative grid grid-cols-2 gap-2 border-t border-white/10 p-3 sm:grid-cols-4 sm:gap-3 sm:p-4">
        <HeroCell icon={<Banknote size={15} />} label={t("cashbox.methodCash")} value={formatCurrency(summary.cash_balance)} tone="success" />
        <HeroCell icon={<CreditCard size={15} />} label={t("cashbox.methodNonCash")} value={formatCurrency(summary.non_cash_balance)} tone="info" />
        <HeroCell icon={<Lock size={15} />} label={t("cashbox.drawerOpen")} value={String(drawer.open_shifts)} tone="primary" />
        <HeroCell icon={<Wallet size={15} />} label={t("cashbox.drawerBalance")} value={formatCurrency(drawer.balance)} tone="warning" />
      </div>
    </section>
  );
}

function HeroCell({
  icon,
  label,
  value,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  tone: "success" | "info" | "primary" | "warning";
}) {
  const tones = {
    success: "text-emerald-300",
    info: "text-sky-300",
    primary: "text-white",
    warning: "text-amber-300",
  } as const;
  return (
    <div className="flex flex-1 items-center gap-3 rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15", tones[tone])}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-black leading-tight tabular-nums">{value}</span>
        <span className="block text-[8px] font-black uppercase tracking-[0.16em] text-white/60">
          {label}
        </span>
      </span>
    </div>
  );
}

export default CashboxHero;
