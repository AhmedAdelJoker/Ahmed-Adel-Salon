import { useState } from "react";
import { PieChart, TrendingUp, TrendingDown, AlertTriangle, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency, formatDate } from "@/lib/core/utils";
import type { CashboxInsights as CashboxInsightsPayload } from "@/types/cashbox";

type InsightTab = "top" | "largest" | "avg";

const TYPE_LABEL_KEYS: Record<string, string> = {
  invoice_payment: "typeInvoice",
  expense_payment: "typeExpense",
  manual_deposit: "typeDeposit",
  manual_withdraw: "typeWithdraw",
  opening_balance: "typeOpening",
  closing_balance: "typeClosing",
  refund: "typeRefund",
  payroll_payment: "typePayroll",
  salary_advance: "typeAdvance",
};

/**
 * Ledger pulse panel. The bell curve is a promise the page already makes —
 * the real question the owner asks is "where did the money go this month?",
 * so this shows the three answers the aggregate hides: which categories eat
 * the till, which single movement mattered most, and how a normal day looks.
 */
export function CashboxInsights({
  insights,
  loading,
}: {
  insights: CashboxInsightsPayload | null;
  loading: boolean;
}) {
  const { t } = useTranslation("owner");
  const [tab, setTab] = useState<InsightTab>("top");

  const typeLabel = (type?: string | null): string => {
    if (!type) return t("cashbox.unspecified");
    return TYPE_LABEL_KEYS[type] ? t(`cashbox.${TYPE_LABEL_KEYS[type]}`) : type;
  };

  const tabs: Array<{ key: InsightTab; icon: typeof PieChart; labelKey: string }> = [
    { key: "top", icon: PieChart, labelKey: "insightsTopExpenses" },
    { key: "largest", icon: AlertTriangle, labelKey: "insightsLargestOutflow" },
    { key: "avg", icon: TrendingUp, labelKey: "insightsAvg" },
  ];

  return (
    <section
      aria-label={t("cashbox.insightsTitle")}
      className="flex h-full flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-soft"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <PieChart size={16} strokeWidth={2.2} />
          </span>
          <h2 className="text-sm font-black text-main">{t("cashbox.insightsTitle")}</h2>
        </div>
        {insights?.days ? (
          <span className="rounded-full border border-border bg-soft px-2 py-1 text-[9px] font-black uppercase tracking-wide text-muted">
            {t("cashbox.lastDays", { defaultValue: "آخر {{days}} يوم", days: insights.days })}
          </span>
        ) : null}
      </div>

      <div role="tablist" aria-label={t("cashbox.insightsTitle")} className="mx-3 mt-3 flex rounded-xl bg-soft p-1">
        {tabs.map(({ key, icon: Icon, labelKey }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              title={t(`cashbox.${labelKey}`)}
              className={cn(
                "flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide transition-all",
                active ? "bg-card text-primary shadow-sm" : "text-muted hover:text-main",
              )}
            >
              <Icon size={12} strokeWidth={2.4} />
              <span className="hidden min-[460px]:inline">{t(`cashbox.${labelKey}`)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {loading ? (
          <div className="flex h-full min-h-[9rem] items-center justify-center gap-2 text-xs font-bold text-muted">
            <Loader2 size={15} className="animate-spin" />
            {t("inventory.loading")}
          </div>
        ) : !insights ? (
          <div className="flex h-full min-h-[9rem] items-center justify-center text-xs font-bold text-muted">
            {t("cashbox.loadError")}
          </div>
        ) : tab === "top" ? (
          <TopExpenses rows={insights.top_expense_types} labelType={typeLabel} />
        ) : tab === "largest" ? (
          <LargestOutflow outflow={insights.largest_outflow} labelType={typeLabel} />
        ) : (
          <AvgNet insights={insights} />
        )}
      </div>
    </section>
  );
}

function TopExpenses({
  rows,
  labelType,
}: {
  rows: CashboxInsightsPayload["top_expense_types"];
  labelType: (t?: string | null) => string;
}) {
  const { t } = useTranslation("owner");
  if (rows.length === 0) {
    return (
      <div className="flex h-full min-h-[9rem] items-center justify-center text-xs font-bold text-muted">
        {t("inventoryArchive.noResults")}
      </div>
    );
  }
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <ol className="flex h-full flex-col justify-between divide-y divide-border/50">
      {rows.map((row, index) => {
        const share = total > 0 ? (row.value / total) * 100 : 0;
        return (
          <li key={row.type} className="flex items-center gap-2.5 py-2.5 first:pt-1 last:pb-1">
            <span
              aria-hidden
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-soft text-[10px] font-black tabular-nums text-muted"
            >
              {index + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-bold text-main" title={labelType(row.type)}>
                {labelType(row.type)}
              </span>
              <span aria-hidden className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-soft">
                <span className="block h-full rounded-full bg-primary/70" style={{ width: `${share}%` }} />
              </span>
            </span>
            <span className="shrink-0 text-xs font-black tabular-nums text-danger">
              {formatCurrency(row.value)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function LargestOutflow({
  outflow,
  labelType,
}: {
  outflow: CashboxInsightsPayload["largest_outflow"];
  labelType: (t?: string | null) => string;
}) {
  const { t } = useTranslation("owner");
  if (!outflow) {
    return (
      <div className="flex h-full min-h-[9rem] items-center justify-center text-xs font-bold text-muted">
        {t("inventoryArchive.noResults")}
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col justify-center gap-3">
      <div className="rounded-2xl border border-danger/20 bg-danger/5 p-3 text-center">
        <p className="text-[9px] font-black uppercase tracking-[0.18em] text-muted">
          {t("cashbox.insightsLargestOutflow")}
        </p>
        <p className="mt-1 text-2xl font-black tabular-nums text-danger">
          {formatCurrency(outflow.amount)}
        </p>
        <div className="mt-1.5 inline-flex items-center gap-2 rounded-full border border-danger/20 bg-card px-2.5 py-1 text-[9px] font-black uppercase tracking-wide text-muted">
          {labelType(outflow.type)}
          {outflow.created_at ? (
            <>
              <span aria-hidden className="h-1 w-1 rounded-full bg-border" />
              {formatDate(outflow.created_at)}
            </>
          ) : null}
        </div>
      </div>
      {outflow.notes ? (
        <p className="line-clamp-2 text-[10px] font-bold leading-relaxed text-muted" title={outflow.notes}>
          “{outflow.notes}”
        </p>
      ) : null}
    </div>
  );
}

function AvgNet({ insights }: { insights: CashboxInsightsPayload }) {
  const { t } = useTranslation("owner");
  const positive = insights.net >= 0;
  const avgPositive = insights.avg_daily_net >= 0;
  const bestLabel = insights.best_day
    ? `${formatDate(insights.best_day.day)}`
    : t("inventoryArchive.noResults");
  const worstLabel = insights.worst_day
    ? `${formatDate(insights.worst_day.day)}`
    : t("inventoryArchive.noResults");

  return (
    <div className="flex h-full flex-col justify-between gap-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-border bg-soft p-3">
          <p className="text-[8px] font-black uppercase tracking-[0.16em] text-muted">{t("cashbox.insightsAvg")}</p>
          <p
            dir="ltr"
            className={cn(
              "mt-0.5 text-base font-black tabular-nums",
              avgPositive ? "text-success" : "text-danger",
            )}
          >
            {avgPositive ? "+" : ""}
            {formatCurrency(insights.avg_daily_net)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-soft p-3">
          <p className="text-[8px] font-black uppercase tracking-[0.16em] text-muted">{t("cashbox.netAll")}</p>
          <p
            dir="ltr"
            className={cn(
              "mt-0.5 text-base font-black tabular-nums",
              positive ? "text-success" : "text-danger",
            )}
          >
            {positive ? "+" : ""}
            {formatCurrency(insights.net)}
          </p>
        </div>
      </div>
      <div className="flex flex-col divide-y divide-border/50 rounded-2xl border border-border">
        <div className="flex items-center justify-between gap-2 p-3">
          <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide text-success">
            <TrendingUp size={12} strokeWidth={2.4} /> {t("cashbox.insightsBestDay")}
          </span>
          <span className="text-[11px] font-black tabular-nums text-main">{bestLabel}</span>
        </div>
        <div className="flex items-center justify-between gap-2 p-3">
          <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide text-danger">
            <TrendingDown size={12} strokeWidth={2.4} /> {t("cashbox.insightsWorstDay")}
          </span>
          <span className="text-[11px] font-black tabular-nums text-main">{worstLabel}</span>
        </div>
      </div>
      <p className="text-center text-[9px] font-bold uppercase tracking-[0.16em] text-muted">
        {t("cashbox.insightsMovesIn")}: {insights.moves_in} · {t("cashbox.insightsMovesOut")}: {insights.moves_out}
      </p>
    </div>
  );
}

export default CashboxInsights;
