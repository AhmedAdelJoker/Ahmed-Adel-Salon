import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Banknote,
  CalendarClock,
  CreditCard,
  Landmark,
  PieChart,
  Trophy,
  Wallet,
} from "lucide-react";

import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { EmptyState } from "@/components/shared/EmptyState";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { cn, formatCurrency } from "@/lib/core/utils";
import { toNumber, pctLabel } from "@/features/payroll/hooks/usePayroll";
import { PayrollStatusBadge } from "@/features/payroll/components/PayrollStatusBadge";
import { statusDot, statusLabelKey } from "@/features/payroll/payrollStatus";
import { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";
import type { PayrollInsights as PayrollInsightsPayload, PayrollSummary } from "@/types/payroll";

type InsightsTab = "earners" | "advances" | "methods";

const METHOD_ICONS: Record<string, typeof Wallet> = {
  cash: Wallet,
  card: CreditCard,
  bank_transfer: Landmark,
  wallet: Banknote,
  instapay: Banknote,
  mada: CreditCard,
};

/**
 * The payroll page already shows one number — the block total. This panel
 * answers the questions that number hides: what the block is made of, who takes
 * the largest share, which advances are ageing, and how the paid part actually
 * left the business. Everything comes from `/payroll/insights`, so the five
 * cards cannot disagree with each other.
 */
export function PayrollInsights({
  insights,
  summary,
  loading,
  onShowAdvances,
  advancesTotal,
  advancesCount,
}: {
  insights: PayrollInsightsPayload | null;
  summary: PayrollSummary | null;
  loading: boolean;
  onShowAdvances: () => void;
  /**
   * The pending advances total and count.
   *
   * The panel used to read the server's own figure while the advances header
   * summed the same rows; one number, two derivations. The screen's one
   * derivation is passed in, so the two places cannot disagree.
   */
  advancesTotal: number;
  advancesCount: number;
}) {
  const { t } = useTranslation("owner");
  const [tab, setTab] = useState<InsightsTab>("earners");

  const composition = insights?.composition;
  const base = toNumber(composition?.base ?? summary?.total_base_salary);
  const commissions = toNumber(composition?.commissions ?? summary?.total_commissions);
  const bonuses = toNumber(composition?.bonuses ?? summary?.total_bonuses);
  const deductions = toNumber(composition?.deductions ?? summary?.total_deductions);
  const advances = toNumber(composition?.advances ?? summary?.total_advances);
  const gross = toNumber(composition?.gross) || base + commissions + bonuses;
  const net = toNumber(composition?.net ?? summary?.total_net_salary);

  const segments = [
    { key: "base", value: base, className: "bg-accent-500" },
    { key: "commissions", value: commissions, className: "bg-info" },
    { key: "bonuses", value: bonuses, className: "bg-success" },
  ].filter((segment) => segment.value > 0);

  const tabs: Array<{ key: InsightsTab; icon: typeof Trophy; labelKey: string }> = [
    { key: "earners", icon: Trophy, labelKey: "tabTopEarners" },
    { key: "advances", icon: CalendarClock, labelKey: "tabAdvanceAging" },
    { key: "methods", icon: CreditCard, labelKey: "tabPaymentMethods" },
  ];

  return (
    <section aria-label={t("payroll.insightsTitle")} className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-12">
      <PremiumCard className={`${PAYROLL_CARD_SURFACE} min-w-0 p-5 xl:col-span-7`} animate={false}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-inset text-content-accent">
              <PieChart size={17} strokeWidth={2.2} aria-hidden />
            </span>
            <div>
              <h2 className="text-sm font-black text-content">{t("payroll.compositionTitle")}</h2>
              <p className="text-[11px] font-bold text-content-tertiary">{t("payroll.compositionHint")}</p>
            </div>
          </div>
          <span className="rounded-full border border-line bg-sunken px-2.5 py-1 text-[9px] font-black text-content-secondary tabular-nums">
            {t("payroll.compositionGross")} <span dir="ltr">{formatCurrency(gross)}</span>
          </span>
        </div>

        {loading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="h-4 motion-safe:animate-pulse rounded-full bg-sunken" />
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="h-8 motion-safe:animate-pulse rounded-xl bg-sunken" />
            ))}
          </div>
        ) : gross <= 0 && net <= 0 ? (
          <EmptyState
            variant="inline"
            icon={PieChart}
            className="px-0 py-6"
            title={t("payroll.noInsights")}
            message={t("payroll.recalculate")}
          />
        ) : (
          <>
            <div
              className="flex h-3.5 w-full overflow-hidden rounded-full bg-sunken"
              role="img"
              aria-label={t("payroll.compositionTitle")}
            >
              {segments.map((segment) => (
                <span
                  key={segment.key}
                  className={cn("h-full transition-[width] duration-500 motion-reduce:transition-none", segment.className)}
                  style={{ width: `${Math.max(1, (segment.value / Math.max(gross, 1)) * 100)}%` }}
                  title={`${t(`payroll.pie${segment.key[0].toUpperCase()}${segment.key.slice(1)}`)}: ${formatCurrency(segment.value)}`}
                />
              ))}
            </div>

            <div className="mt-4 space-y-1">
              <CompositionRow
                label={t("payroll.pieBase")}
                value={base}
                gross={gross}
                dot="bg-accent-500"
              />
              <CompositionRow
                label={t("payroll.pieCommissions")}
                value={commissions}
                gross={gross}
                dot="bg-info"
              />
              <CompositionRow
                label={t("payroll.pieBonuses")}
                value={bonuses}
                gross={gross}
                dot="bg-success"
              />
              <CompositionRow
                label={t("payroll.totalDeductionsLabel")}
                value={deductions}
                gross={gross}
                dot="bg-danger"
                negative
              />
              <CompositionRow
                label={t("payroll.advanceDeductionsLabel")}
                value={advances}
                gross={gross}
                dot="bg-warning"
                negative
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line-accent bg-accent-soft/40 px-4 py-3">
              <div>
                <div className="text-[9px] font-black uppercase tracking-[0.16em] text-content-accent">
                  {t("payroll.compositionNet")}
                </div>
                <div className="text-lg font-black tabular-nums text-content" dir="ltr">
                  {formatCurrency(net)}
                </div>
              </div>
              <div className="flex items-center gap-3 text-end">
                <div>
                  <div className="text-[9px] font-black text-content-tertiary">
                    {t("payroll.avgNetLabel")}
                  </div>
                  <div className="text-xs font-black tabular-nums text-content" dir="ltr">
                    {formatCurrency(insights?.average_net ?? 0)}
                  </div>
                </div>
                <span aria-hidden className="h-8 w-px bg-line" />
                <div>
                  <div className="text-[9px] font-black text-content-tertiary">
                    {t("payroll.medianNetLabel")}
                  </div>
                  <div className="text-xs font-black tabular-nums text-content" dir="ltr">
                    {formatCurrency(insights?.median_net ?? 0)}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 border-t border-line pt-3">
              <div className="mb-2 text-[9px] font-black uppercase tracking-[0.16em] text-content-tertiary">
                {t("payroll.statusMixTitle")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(insights?.status_mix ?? []).filter((slice) => slice.count > 0).map((slice) => (
                  <span
                    key={slice.status}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 text-[10px] font-black text-content"
                    title={formatCurrency(slice.amount)}
                  >
                    <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", statusDot(slice.status))} />
                    {t(`payroll.${statusLabelKey(slice.status)}`)}
                    <span className="tabular-nums text-content-tertiary">{slice.count}</span>
                  </span>
                ))}
              </div>
            </div>
          </>
        )}
      </PremiumCard>

      <PremiumCard noPadding className={`${PAYROLL_CARD_SURFACE} min-w-0 overflow-hidden xl:col-span-5`} animate={false}>
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-inset text-content-accent">
              <Trophy size={15} strokeWidth={2.2} aria-hidden />
            </span>
            <h2 className="text-sm font-black text-content">{t("payroll.insightsTitle")}</h2>
          </div>
          {insights?.headcount ? (
            <span className="rounded-full border border-line bg-sunken px-2 py-1 text-[9px] font-black uppercase tracking-wide text-content-secondary tabular-nums">
              {t("payroll.insightsHeadcount", { count: insights.headcount })}
            </span>
          ) : null}
        </div>

        <div role="tablist" aria-label={t("payroll.insightsTitle")} className="mx-3 mt-3 flex rounded-2xl bg-sunken p-1">
          {tabs.map(({ key, icon: Icon, labelKey }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                id={`payroll-insights-tab-${key}`}
                aria-selected={active}
                aria-controls={`payroll-insights-panel-${key}`}
                onClick={() => setTab(key)}
                title={t(`payroll.${labelKey}`)}
                className={cn(
                  "flex h-8 flex-1 items-center justify-center gap-1.5 rounded-xl text-[10px] font-black uppercase tracking-wide transition-all duration-200 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                  active ? "bg-raised text-content-accent shadow-soft" : "text-content-tertiary hover:text-content",
                )}
              >
                <Icon size={12} strokeWidth={2.4} aria-hidden />
                <span className="hidden min-[420px]:inline">{t(`payroll.${labelKey}`)}</span>
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`payroll-insights-panel-${tab}`}
          aria-labelledby={`payroll-insights-tab-${tab}`}
          className="min-h-[17rem] p-3"
        >
          {loading ? (
            <div className="space-y-2 p-1" aria-busy="true">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="h-11 motion-safe:animate-pulse rounded-xl bg-sunken" />
              ))}
            </div>
          ) : !insights ? (
            <EmptyState variant="inline" icon={Trophy} title={t("payroll.noInsights")} className="px-0 py-6" />
          ) : tab === "earners" ? (
            <TopEarners insights={insights} />
          ) : tab === "advances" ? (
            <AdvancesAging
              insights={insights}
              onShowAdvances={onShowAdvances}
              total={advancesTotal}
              count={advancesCount}
            />
          ) : (
            <PaymentMethods insights={insights} />
          )}
        </div>
      </PremiumCard>
    </section>
  );
}

function CompositionRow({
  label,
  value,
  gross,
  dot,
  negative = false,
}: {
  label: string;
  value: number;
  gross: number;
  dot: string;
  negative?: boolean;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg px-1 py-1.5 transition-colors hover:bg-sunken/50">
      <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", dot)} />
      <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-content-secondary">{label}</span>
      <span className="text-[9px] font-black tabular-nums text-content-tertiary">{pctLabel(value, gross)}</span>
      <span
        className={cn(
          "w-24 text-end text-xs font-black tabular-nums",
          negative ? "text-danger-content" : "text-content",
        )}
        dir="ltr"
      >
        {negative ? "-" : ""}
        {formatCurrency(value)}
      </span>
    </div>
  );
}

function TopEarners({ insights }: { insights: PayrollInsightsPayload }) {
  const { t } = useTranslation("owner");
  if (insights.top_earners.length === 0) {
    return <EmptyState variant="inline" icon={Trophy} title={t("payroll.noInsights")} className="px-0 py-6" />;
  }

  const podium = [
    "bg-warning-bg text-warning-content",
    "bg-neutral-bg text-neutral-content",
    "bg-warning-bg/60 text-warning-content",
  ];

  return (
    <ol className="space-y-1">
      {insights.top_earners.map((earner, index) => (
        <li
          key={`${earner.employee_id}-${index}`}
          className="flex items-center gap-2.5 rounded-2xl border border-transparent px-2 py-2 transition-colors hover:border-line hover:bg-sunken/40"
        >
          <span
            className={cn(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10px] font-black tabular-nums",
              podium[index] || "bg-sunken text-content-tertiary",
            )}
          >
            {index + 1}
          </span>
          <EmployeeAvatar name={earner.name} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-black text-content">{earner.name}</div>
            <div className="truncate text-[9px] font-bold uppercase tracking-wide text-content-tertiary">
              {earner.role || t("payroll.employeeShort")}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="text-xs font-black tabular-nums text-content" dir="ltr">
              {formatCurrency(earner.net_salary)}
            </span>
            <PayrollStatusBadge status={earner.status} className="h-4 px-1.5 text-[8px]" />
          </div>
        </li>
      ))}
    </ol>
  );
}

function AdvancesAging({
  insights,
  onShowAdvances,
  total,
  count,
}: {
  insights: PayrollInsightsPayload;
  onShowAdvances: () => void;
  /** The pending advances total — the screen's one derivation. */
  total: number;
  /** How many pending advances there are. */
  count: number;
}) {
  const { t } = useTranslation("owner");
  const buckets = insights.advance_aging;
  const max = Math.max(...buckets.map((bucket) => toNumber(bucket.amount)), 1);
  const labels: Record<string, string> = {
    "0-30": t("payroll.bucket0_30"),
    "31-60": t("payroll.bucket31_60"),
    "61-90": t("payroll.bucket61_90"),
    "90+": t("payroll.bucket90Plus"),
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-warning-line bg-warning-bg px-3 py-2.5">
        <div>
          <div className="text-[9px] font-black text-warning-content">
            {t("payroll.pendingAdvancesTotal")}
          </div>
          <div className="text-lg font-black tabular-nums text-warning-content" dir="ltr">
            {formatCurrency(total)}
          </div>
        </div>
        <span className="rounded-full border border-warning-line bg-warning-bg px-2 py-0.5 text-[10px] font-black tabular-nums text-warning-content">
          {t("payroll.advanceCountShort", { count })}
        </span>
      </div>

      {count === 0 ? (
        <EmptyState variant="inline" icon={CalendarClock} title={t("payroll.agingEmpty")} className="px-0 py-6" />
      ) : (
        <div className="space-y-2.5">
          {buckets.map((bucket) => (
            <div key={bucket.bucket}>
              <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-black">
                <span className="text-content-secondary">{labels[bucket.bucket] || bucket.bucket}</span>
                <span className="tabular-nums text-content" dir="ltr">
                  {formatCurrency(bucket.amount)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken">
                  <div
                    className="h-full rounded-full bg-warning transition-[width] duration-500 motion-reduce:transition-none"
                    style={{ width: `${Math.max(bucket.count ? 4 : 0, (toNumber(bucket.amount) / max) * 100)}%` }}
                  />
                </div>
                <span className="w-6 text-end text-[9px] font-black tabular-nums text-content-tertiary">{bucket.count}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={onShowAdvances}
        className="w-full rounded-xl border border-line bg-raised py-2 text-[10px] font-black text-content-accent transition-colors hover:border-line-accent hover:bg-accent-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
      >
        {t("payroll.manageAdvances")}
      </button>
    </div>
  );
}

function PaymentMethods({ insights }: { insights: PayrollInsightsPayload }) {
  const { t } = useTranslation("owner");
  if (insights.payment_methods.length === 0) {
    return <EmptyState variant="inline" icon={CreditCard} title={t("payroll.methodsEmpty")} className="px-0 py-6" />;
  }

  const total = insights.payment_methods.reduce((sum, method) => sum + toNumber(method.amount), 0);

  return (
    <div className="space-y-1">
      {insights.payment_methods.map((method) => {
        const Icon = METHOD_ICONS[method.method] || Wallet;
        return (
          <div
            key={method.method}
            className="flex items-center gap-2.5 rounded-2xl border border-transparent px-2 py-2.5 transition-colors hover:border-line hover:bg-sunken/40"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sunken text-content-secondary">
              <Icon size={14} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-black text-content">{t(`payroll.method_${method.method}`, method.method)}</div>
              <div className="text-[9px] font-bold text-content-tertiary tabular-nums">
                {t("payroll.paidRecordsShort", { count: method.count })}
              </div>
            </div>
            <div className="text-end">
              <div className="text-xs font-black tabular-nums text-content" dir="ltr">
                {formatCurrency(method.amount)}
              </div>
              <div className="text-[9px] font-black tabular-nums text-content-tertiary">{pctLabel(method.amount, total)}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default PayrollInsights;
