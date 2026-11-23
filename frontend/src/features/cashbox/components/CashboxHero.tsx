import { useMemo } from "react";
import type { ReactNode } from "react";
import { Banknote, Clock, CreditCard, Lock, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatCurrency } from "@/lib/core/utils";
import { currencyLabel } from "@/lib/core/currency";
import { translatePeriodLabel, weekdayLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxTrendPoint } from "@/types/cashbox";

export interface CashboxHeroSummary {
  /** Vault balance across every payment method (all in - all out). */
  cash_balance: number;
  /** The cash till only. */
  cash_balance_detail: number;
  non_cash_balance: number;
  period_in: number;
  period_out: number;
  period_label: string;
}

interface CashboxHeroProps {
  summary: CashboxHeroSummary;
  drawer: { balance: number; open_shifts: number };
  trend: CashboxTrendPoint[];
  loading?: boolean;
  /** Latest movement timestamp ("DD/MM/YYYY HH:MM"), when the vault is non-empty. */
  lastUpdate?: string | null;
}

/**
 * The vault console — mockup version.
 *
 * Balance, inflow and outflow read as one ledger line on the left; the
 * seven-day diverging strip sits on the right; a four-cell meta rail closes the
 * card. The accent halo, gradient hairline and glass-tinted chart column are
 * the mockup's signature, all resolved through project tokens.
 */
export function CashboxHero({ summary, drawer, trend, loading = false, lastUpdate }: CashboxHeroProps) {
  const { t, i18n } = useTranslation("owner");
  const periodLabel = useMemo(
    () => translatePeriodLabel(summary.period_label, t),
    [summary.period_label, t],
  );
  const bars = trend.slice(-7);
  const peak = Math.max(1, ...bars.map((b) => Math.max(Number(b.in) || 0, Number(b.out) || 0)));
  const money = splitMoney(summary.cash_balance);

  return (
    <section
      aria-label={t("cashbox.mockControl")}
      className="cb-anim cb-delay-2 cb-glow cb-card relative overflow-hidden rounded-3xl"
      style={{
        background: "linear-gradient(135deg, var(--surface-raised) 0%, color-mix(in srgb, var(--accent-500) 4%, transparent) 100%)",
      }}
    >
      <span aria-hidden className="cb-top-accent absolute inset-x-0 top-0 h-px" />

      <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Left: vault balance */}
        <div className="p-6 lg:p-8">
          <p className="flex items-center gap-2 text-sm font-bold text-[var(--content-secondary)]">
            <Wallet size={16} strokeWidth={2.2} aria-hidden className="text-[var(--accent-500)]" />
            {t("cashbox.mockControl")}
          </p>

          {loading ? (
            <div className="mt-6 space-y-3" role="status" aria-busy="true">
              <div aria-hidden className="h-12 w-64 animate-pulse rounded-xl bg-[var(--surface-sunken)]" />
              <div aria-hidden className="h-4 w-80 max-w-full animate-pulse rounded-lg bg-[var(--surface-sunken)]" />
            </div>
          ) : (
            <>
              <div className="mt-5 flex flex-wrap items-end gap-6">
                <div>
                  <p className="mb-1 text-[12px] font-bold uppercase tracking-widest text-[var(--content-tertiary)]">
                    {t("cashbox.mockTotalBalance")}
                  </p>
                  <p className="cb-number text-5xl font-bold tracking-tight text-[var(--content-primary)]" dir="ltr">
                    {money.sign}{money.major}<span className="text-3xl text-[var(--content-secondary)]">.{money.minor}</span>{" "}
                    <span className="text-lg text-[var(--content-tertiary)]">{currencyLabel()}</span>
                  </p>
                </div>
                <div className="flex gap-5 pb-2">
                  <span className="flex items-center gap-2 text-sm font-bold text-[var(--emerald-400)]">
                    <span aria-hidden className="cb-live-dot h-2 w-2 rounded-full bg-[var(--emerald-500)]" />
                    {t("cashbox.inShort")} <span dir="ltr" className="cb-number">+{formatCurrency(summary.period_in)}</span>
                  </span>
                  <span className="flex items-center gap-2 text-sm font-bold text-[var(--rose-400)]">
                    <span aria-hidden className="h-2 w-2 rounded-full bg-[var(--rose-500)]" />
                    {t("cashbox.outShort")} <span dir="ltr" className="cb-number">−{formatCurrency(summary.period_out)}</span>
                  </span>
                </div>
              </div>
              <p className="mt-3 text-sm font-semibold text-[var(--content-secondary)]">
                {t("cashbox.mockCurrentPeriod", { period: periodLabel })}
              </p>
            </>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-5 border-t border-[var(--line-subtle)] pt-4 text-[12px] font-semibold text-[var(--content-tertiary)]">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-2 rounded-full bg-[var(--accent-500)]" />
              {periodLabel}
            </span>
            {lastUpdate ? (
              <span className="flex items-center gap-1.5">
                <Clock size={12} aria-hidden className="text-[var(--accent-500)]" />
                {t("cashbox.lastMovement")}: <span dir="ltr" className="font-mono text-[var(--content-secondary)]">{lastUpdate}</span>
              </span>
            ) : null}
          </div>
        </div>

        {/* Right: 7-day diverging flow */}
        <div
          className="border-t border-[var(--line-subtle)] p-5 lg:border-r lg:border-t-0 lg:p-6"
          style={{ background: "color-mix(in srgb, var(--surface-canvas) 55%, transparent)" }}
        >
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-[var(--content-secondary)]">{t("cashbox.mockFlow7d")}</p>
            <div className="flex items-center gap-3 text-[12px] font-semibold text-[var(--content-tertiary)]">
              <span className="flex items-center gap-1"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[var(--emerald-500)]" />{t("cashbox.tabIn")}</span>
              <span className="flex items-center gap-1"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[var(--rose-500)]" />{t("cashbox.tabOut")}</span>
            </div>
          </div>

          <div className="mt-4" aria-hidden>
            <div className="flex h-16 items-end gap-2">
              {bars.map((bar) => (
                <div key={`in-${bar.date}`} className="flex h-full flex-1 justify-center">
                  <div
                    className="cb-bar-animate w-3 rounded-t-md bg-[var(--emerald-500)]/80"
                    style={{ height: `${Math.max(2, ((Number(bar.in) || 0) / peak) * 100)}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="my-1 h-px bg-[var(--line-subtle)]" />
            <div className="flex h-16 items-start gap-2">
              {bars.map((bar) => (
                <div key={`out-${bar.date}`} className="flex h-full flex-1 justify-center">
                  <div
                    className="cb-bar-animate w-3 rounded-b-md bg-[var(--rose-500)]/70"
                    style={{ height: `${Math.max(2, ((Number(bar.out) || 0) / peak) * 100)}%` }}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between border-t border-[var(--line-subtle)] pt-2 text-[12px] font-semibold text-[var(--content-tertiary)]">
            <span>{bars.length ? weekdayLabel(bars[0].date, i18n.language) : ""}</span>
            <span>{bars.length ? weekdayLabel(bars[bars.length - 1].date, i18n.language) : ""}</span>
          </div>
        </div>
      </div>

      {/* Quick stats rail */}
      <div className="relative grid grid-cols-2 border-t border-[var(--line-subtle)] sm:grid-cols-4">
        <HeroCell icon={<Banknote size={15} />} label={t("cashbox.methodCash")} value={formatCurrency(summary.cash_balance_detail)} tone="var(--emerald-500)" />
        <HeroCell icon={<CreditCard size={15} />} label={t("cashbox.methodNonCash")} value={formatCurrency(summary.non_cash_balance)} tone="var(--sky-500)" />
        <HeroCell icon={<Lock size={15} />} label={t("cashbox.drawerOpen")} value={String(drawer.open_shifts)} tone="var(--accent-500)" />
        <HeroCell icon={<Wallet size={15} />} label={t("cashbox.drawerBalance")} value={formatCurrency(drawer.balance)} tone="var(--amber-500)" />
      </div>
    </section>
  );
}

/** Split a money value into a large integer part and a small decimal part. */
function splitMoney(value: number): { sign: string; major: string; minor: string } {
  const fixed = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const [major = "0", minor = "00"] = fixed.split(".");
  return { sign: value < 0 ? "−" : "", major, minor };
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
  tone: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 border-e border-[var(--line-subtle)] px-5 py-3.5 last:border-e-0">
      <span aria-hidden className="shrink-0" style={{ color: tone }}>{icon}</span>
      <span className="min-w-0">
        <span className="block truncate text-[12px] font-semibold text-[var(--content-tertiary)]">{label}</span>
        <span className="cb-number block truncate text-sm font-bold text-[var(--content-primary)]" dir="ltr">{value}</span>
      </span>
    </div>
  );
}

export default CashboxHero;
