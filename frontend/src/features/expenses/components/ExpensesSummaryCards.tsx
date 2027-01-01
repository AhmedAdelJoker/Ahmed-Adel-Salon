import { ArrowUpRight, BadgeCheck, CalendarDays, Hourglass, Tag, XCircle, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { categoryLabel } from "@/features/expenses";
import type { ExpenseSummary } from "@/types/expenses";

const KPI_TONES = {
  accent: { card: "border-accent/25 bg-gradient-to-br from-accent/5 to-raised", chip: "border-accent/25 bg-accent/10 text-content-accent" },
  warning: { card: "border-warning-line bg-raised", chip: "border-warning-line bg-warning-soft text-warning-content" },
  danger: { card: "border-danger-line bg-raised", chip: "border-danger-line bg-danger-soft text-danger-content" },
  info: { card: "border-info-line bg-raised", chip: "border-info-line bg-info-soft text-info-content" },
} as const;

type KpiTone = keyof typeof KPI_TONES;

function ExpenseKpiCard({
  icon: Icon,
  label,
  value,
  sub,
  tone,
  onClick,
  ariaLabel,
  numeric = false,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: React.ReactNode;
  tone: KpiTone;
  onClick?: () => void;
  ariaLabel?: string;
  numeric?: boolean;
}) {
  const Comp: React.ElementType = onClick ? "button" : "article";
  return (
    <Comp
      {...(onClick ? { type: "button" as const, onClick, "aria-label": ariaLabel } : {})}
      className={cn(
        "group flex min-h-[8.5rem] min-w-0 flex-col justify-between gap-3 rounded-2xl border p-4 text-start shadow-soft transition-all duration-200",
        KPI_TONES[tone].card,
        onClick && "hover:-translate-y-0.5 hover:shadow-elev2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border", KPI_TONES[tone].chip)}>
          <Icon size={17} aria-hidden="true" />
        </span>
        {onClick && <ArrowUpRight size={15} aria-hidden="true" className="shrink-0 text-content-tertiary" />}
      </div>
      <div className="min-w-0">
        <p className="truncate text-label-sm font-bold text-content-secondary">{label}</p>
        <p
          className={cn("mt-1 truncate font-display text-lg font-bold tabular-nums tracking-tight text-content sm:text-xl", tone === "accent" && "sm:text-2xl")}
          title={value}
        >
          {numeric ? <span dir="ltr">{value}</span> : value}
        </p>
        {sub ? <div className="mt-1.5 min-w-0 truncate text-label-sm font-bold text-content-secondary">{sub}</div> : null}
      </div>
    </Comp>
  );
}

export interface ExpensesSummaryCardsProps {
  summary: ExpenseSummary | null;
  summaryAvailable: boolean;
  loading: boolean;
  statusFilter: string;
  hasActiveFilters: boolean;
  onReviewPending: () => void;
}

export function ExpensesSummaryCards({
  summary,
  summaryAvailable,
  loading,
  statusFilter,
  hasActiveFilters,
  onReviewPending,
}: ExpensesSummaryCardsProps) {
  const { t } = useTranslation("owner");
  const status = summaryAvailable ? summary?.status_breakdown || {} : {};
  const pendingCount = summaryAvailable ? Number(summary?.pending_count ?? 0) : 0;
  const pendingTotal = summaryAvailable ? Number(summary?.pending_total ?? 0) : 0;
  const money = (value: unknown) => summaryAvailable ? formatCurrency(Number(value ?? 0)) : loading ? "…" : "—";
  const rejectedTotal = Number(status.rejected?.amount ?? 0) + Number(status.cancelled?.amount ?? 0);
  const rejectedCount = Number(status.rejected?.count ?? 0) + Number(status.cancelled?.count ?? 0);
  const scopedStatus = statusFilter !== "all" ? statusFilter : "approved";
  const scopedLabel = scopedStatus === "approved"
    ? t("expenses.approvedTotalLabel")
    : scopedStatus === "pending_audit"
      ? t("expenses.statusPending")
      : scopedStatus === "rejected"
        ? t("expenses.statusRejected")
        : t("expenses.cancelled");
  const scopedCount = summaryAvailable
    ? scopedStatus === "approved"
      ? Number(status.approved?.count ?? summary?.count ?? 0)
      : Number(summary?.count ?? 0)
    : 0;
  const unavailableLabel = loading ? "…" : t("expenses.summaryUnavailable");

  return (
    <section aria-label={t("expenses.totalCountLabel")} aria-busy={loading} className="space-y-3">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <ExpenseKpiCard
          icon={BadgeCheck}
          label={scopedLabel}
          value={money(summary?.total_amount)}
          tone="accent"
          numeric={summaryAvailable}
          sub={summaryAvailable ? <>{formatNumber(scopedCount)} {t("expenses.recordsSuffix")}</> : unavailableLabel}
        />
        <ExpenseKpiCard
          icon={Hourglass}
          label={t("expenses.pendingCountLabel")}
          value={money(pendingTotal)}
          tone="warning"
          numeric={summaryAvailable}
          onClick={summaryAvailable && pendingCount > 0 ? onReviewPending : undefined}
          ariaLabel={summaryAvailable ? t("expenses.pendingRibbon", { count: pendingCount, amount: formatCurrency(pendingTotal) }) : `${t("expenses.pendingCountLabel")}: ${unavailableLabel}`}
          sub={summaryAvailable ? <>{formatNumber(pendingCount)} {t("expenses.recordsSuffix")}</> : unavailableLabel}
        />
        <ExpenseKpiCard
          icon={XCircle}
          label={`${t("expenses.statusRejected")} / ${t("expenses.cancelled")}`}
          value={money(rejectedTotal)}
          tone="danger"
          numeric={summaryAvailable}
          sub={summaryAvailable ? <>{formatNumber(rejectedCount)} {t("expenses.recordsSuffix")}</> : unavailableLabel}
        />
        <ExpenseKpiCard
          icon={Tag}
          label={t("expenses.topCategoryKpi")}
          value={summaryAvailable && summary?.top_category ? categoryLabel(t, summary.top_category, summary.top_category_ar) : "—"}
          tone="info"
          sub={summaryAvailable ? <span dir="ltr">{formatCurrency(Number(summary?.top_amount ?? 0))}</span> : unavailableLabel}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line bg-raised px-4 py-3 text-label-sm font-bold text-content-secondary">
        <span className="inline-flex items-center gap-2">
          <CalendarDays size={14} className="text-content-tertiary" aria-hidden="true" />
          {t("expenses.monthKpi")}
          <span dir={summaryAvailable ? "ltr" : undefined} className="font-black tabular-nums text-content">{money(summary?.month_total)}</span>
        </span>
        <span className="inline-flex items-center gap-2">
          {t("expenses.todayKpi")}
          <span dir={summaryAvailable ? "ltr" : undefined} className="font-black tabular-nums text-content">{money(summary?.today_total)}</span>
        </span>
        {hasActiveFilters && (
          <Badge variant="outline" className="ms-auto rounded-full border-warning-line bg-warning-soft text-warning-content">
            {t("expenses.filteredBadge")}
          </Badge>
        )}
      </div>
    </section>
  );
}

export default ExpensesSummaryCards;
