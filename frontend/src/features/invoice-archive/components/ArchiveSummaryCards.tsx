import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import {
  Archive,
  FileText,
  Landmark,
  Lock,
  Receipt,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn, formatCurrency } from "@/lib/core/utils";
import { moneyToCents } from "@/features/invoices/utils/invoice";
import type {
  ArchiveComparison,
  ArchiveMonth,
  ArchiveSummary,
} from "@/features/invoice-archive/types";
import { monthLabel } from "@/features/invoice-archive/monthLabel";

export interface ArchiveSummaryCardsProps {
  loading: boolean;
  summary: ArchiveSummary | null;
  months: ArchiveMonth[];
  comparison: ArchiveComparison | null;
}

function changeText(value: number | null) {
  if (value === null) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}

export function ArchiveSummaryCards({
  loading,
  summary,
  months,
  comparison,
}: ArchiveSummaryCardsProps) {
  const { t } = useTranslation("owner");
  const chartMonths = months.slice(0, 6).reverse();
  const maxRevenue = Math.max(
    ...chartMonths.map((month) => moneyToCents(month.total_amount) ?? 0),
    1,
  );

  if (loading) {
    return (
      <div className="h-[218px] animate-pulse rounded-[28px] bg-gradient-to-br from-accent-strong/80 via-accent/70 to-accent-strong/80 shadow-premium" />
    );
  }

  if (!summary) {
    return (
      <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-accent-strong via-accent to-accent-strong px-5 py-6 text-white shadow-premium">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10">
            <Archive size={20} />
          </div>
          <div>
            <p className="text-sm font-black">
              {t("invoiceArchive.noMonthsTitle")}
            </p>
            <p className="text-[11px] font-bold text-white/60">
              {t("invoiceArchive.noMonthsHint")}
            </p>
          </div>
        </div>
      </section>
    );
  }

  const comparisonPct = comparison ? comparison.pct : null;
  const comparisonPositive = (moneyToCents(comparison?.diff) ?? 0) >= 0;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-accent-strong via-accent to-accent-strong px-4 py-4 text-white shadow-premium sm:px-7 sm:py-5"
    >
      <div className="pointer-events-none absolute -end-20 -top-24 h-64 w-64 rounded-full border border-white/10" />
      <div className="pointer-events-none absolute -start-14 -bottom-24 h-56 w-56 rounded-full border border-white/10" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/10 to-transparent" />

      <div className="relative grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-end lg:gap-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-white/60">
            <Archive size={13} />
            <span>{t("invoiceArchive.financialArchive")}</span>
          </div>

          <p className="mt-2 text-[11px] font-bold text-white/65">
            {t("invoiceArchive.totalArchiveSales")}
          </p>
          <p className="mt-1 truncate text-3xl font-black tabular-nums tracking-tight sm:text-4xl">
            {formatCurrency(summary.totalRevenue)}
          </p>

          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-bold text-white/60">
            <span>
              {t("invoiceArchive.finalInvoicesCount", {
                count: summary.totalInvoices,
              })}
            </span>
            <span className="h-1 w-1 rounded-full bg-white/30" />
            <span>
              {t("invoiceArchive.monthsCountUnit", { count: months.length })}
            </span>
            {summary.totalDrafts > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-warning-bg px-2 py-1 text-warning-content">
                <FileText size={10} />
                {t("invoiceArchive.unarchivedDrafts", {
                  count: summary.totalDrafts,
                })}
              </span>
            )}
          </div>

          {comparison ? (
            <div
              className={cn(
                "mt-3 inline-flex max-w-full flex-wrap items-center gap-2 rounded-xl border px-2.5 py-1.5 text-[10px] font-black",
                comparisonPositive
                  ? "border-success-line bg-success-bg text-success-content"
                  : "border-red-300/20 bg-red-300/10 text-red-200",
              )}
            >
              {comparisonPositive ? (
                <TrendingUp size={12} />
              ) : (
                <TrendingDown size={12} />
              )}
              <span dir="ltr">{changeText(comparisonPct)}</span>
              <span className="font-bold text-white/60">
                {monthLabel(comparison.current)} {t("invoiceArchive.versus")}{" "}
                {monthLabel(comparison.previous)}
              </span>
            </div>
          ) : (
            <p className="mt-3 text-[10px] font-bold text-white/45">
              {t("invoiceArchive.noComparisonYet")}
            </p>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
          <HeroStat
            icon={Receipt}
            label={t("invoiceArchive.finalInvoices")}
            value={summary.totalInvoices}
          />
          <HeroStat
            icon={Lock}
            label={t("invoiceArchive.lockedMonths")}
            value={t("invoiceArchive.lockedMonthsOfTotal", {
              locked: summary.lockedMonths,
              total: months.length,
            })}
          />
          <div className="hidden sm:block">
            <HeroStat
              icon={ShieldCheck}
              label={t("invoiceArchive.voidedInvoices")}
              value={`${summary.totalVoidedInvoices} · ${summary.voidRate}%`}
            />
          </div>
          <HeroStat
            icon={Landmark}
            label={
              <>
                <span className="sm:hidden">
                  {t("invoiceArchive.averageShort")}
                </span>
                <span className="hidden sm:inline">
                  {t("invoiceArchive.monthlyAverage")}
                </span>
              </>
            }
            value={formatCurrency(summary.avg)}
          />
        </div>
      </div>

      {chartMonths.length > 0 && (
        <div className="relative mt-4 hidden border-t border-white/10 pt-3 sm:block">
          <div className="flex items-end gap-2 sm:gap-3">
            <div className="flex h-12 flex-1 items-end gap-1.5 sm:gap-2.5">
              {chartMonths.map((month) => {
                const height = Math.max(
                  8,
                  Math.round(
                    ((moneyToCents(month.total_amount) ?? 0) / maxRevenue) * 100,
                  ),
                );
                return (
                  <div
                    key={month.key}
                    className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                    title={`${monthLabel(month)}: ${formatCurrency(month.total_amount)}`}
                  >
                    <div className="flex h-8 w-full items-end justify-center">
                      <div
                        className={cn(
                          "w-full max-w-9 rounded-t-md transition-all duration-500",
                          month.status === "locked"
                            ? "bg-warning/75"
                            : month.status === "partial"
                              ? "bg-sky-300/75"
                              : "bg-success/70",
                        )}
                        style={{ height: `${height}%` }}
                      />
                    </div>
                    <span className="w-full truncate text-center text-[8px] font-bold text-white/50 group-hover:text-white/80">
                      {monthLabel(month).split(" ")[0]}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="hidden shrink-0 text-left text-[9px] font-bold text-white/40 sm:block">
              {t("invoiceArchive.lastNMonths", { count: chartMonths.length })}
              <br />
              {t("invoiceArchive.inEgyptianPounds")}
            </div>
          </div>
        </div>
      )}
    </motion.section>
  );
}

function HeroStat({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: ReactNode;
  value: string | number;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/10 px-2.5 py-2 backdrop-blur-sm sm:px-3 sm:py-2.5">
      <div className="flex items-center gap-1.5 text-[9px] font-bold text-white/60">
        <Icon size={12} />
        {label}
      </div>
      <p className="mt-1 truncate text-[11px] font-black tabular-nums text-white sm:text-base">
        {value}
      </p>
    </div>
  );
}

export interface ArchiveInsightsProps {
  summary: ArchiveSummary | null;
  comparison: ArchiveComparison | null;
}

export function ArchiveInsights({
  summary,
  comparison,
}: ArchiveInsightsProps) {
  const { t } = useTranslation("owner");
  if (!summary) return null;

  return (
    <aside className="rounded-3xl border border-line/70 bg-raised p-4 shadow-soft">
      <div className="flex items-center gap-2 border-b border-line/60 pb-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <ShieldCheck size={15} />
        </div>
        <div>
          <h2 className="text-xs font-black text-content">
            {t("invoiceArchive.quickRead")}
          </h2>
          <p className="text-[9px] font-bold text-content-secondary">
            {t("invoiceArchive.closedMonthsNumbers")}
          </p>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        <InsightRow
          label={t("invoiceArchive.bestMonth")}
          value={monthLabel(summary.best) || "—"}
          detail={
            summary.best ? formatCurrency(summary.best.total_amount) : "—"
          }
        />
        <InsightRow
          label={t("invoiceArchive.avgInvoice")}
          value={formatCurrency(summary.avgInvoice)}
          detail={t("invoiceArchive.finalInvoicesCount", {
            count: summary.totalInvoices,
          })}
        />
        <InsightRow
          label={t("invoiceArchive.lastComparison")}
          value={
            comparison
              ? `${changeText(comparison.pct)} ${monthLabel(comparison.current)}`
              : "—"
          }
          detail={
            comparison
              ? `${t("invoiceArchive.versus")} ${monthLabel(comparison.previous)}`
              : t("invoiceArchive.needsTwoMonths")
          }
          tone={
            comparison
              ? (moneyToCents(comparison.diff) ?? 0) >= 0
                ? "up"
                : "down"
              : "neutral"
          }
        />
      </div>

      <div className="mt-4 rounded-2xl border border-line/60 bg-sunken/50 p-3">
        <div className="flex items-center justify-between text-[10px] font-black">
          <span className="text-content">
            {t("invoiceArchive.voidedInvoicesLabel")}
          </span>
          <span dir="ltr" className="tabular-nums text-accent">
            {summary.voidRate}%
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border/60">
          <div
            className="h-full rounded-full bg-gradient-to-l from-accent to-accent/60"
            style={{ width: `${summary.voidRate}%` }}
          />
        </div>
        <p className="mt-1.5 text-[9px] font-bold text-content-secondary">
          {t("invoiceArchive.voidedOfTotal", {
            voided: summary.totalVoidedInvoices,
            total: summary.totalInvoices,
          })}
        </p>
      </div>

      <p className="mt-3 flex items-start gap-1.5 text-[9px] font-bold leading-relaxed text-content-secondary">
        <FileText size={11} className="mt-0.5 shrink-0" />
        {t("invoiceArchive.insightsFootnote")}
      </p>
    </aside>
  );
}

function InsightRow({
  label,
  value,
  detail,
  tone = "neutral",
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "up" | "down" | "neutral";
}) {
  return (
    <div className="rounded-xl border border-line/50 bg-sunken/30 px-3 py-2.5">
      <p className="text-[9px] font-bold text-content-secondary">{label}</p>
      <p
        className={cn(
          "mt-0.5 truncate text-xs font-black",
          tone === "up"
            ? "text-success"
            : tone === "down"
              ? "text-red-500"
              : "text-content",
        )}
      >
        {value}
      </p>
      <p className="mt-0.5 truncate text-[9px] font-bold text-content-secondary">
        {detail}
      </p>
    </div>
  );
}
