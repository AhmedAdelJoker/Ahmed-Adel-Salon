import React from "react";
import { AlertTriangle, BadgePercent, Banknote, BellRing, CheckCircle2, CreditCard, FileCheck2, FileLock2, Lock, Percent, ShieldAlert, ShieldCheck, TrendingUp, XCircle, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { MetricCard } from "@/components/shared/MetricCard";
import { cn } from "@/lib/core/utils";
import { SummaryLine } from "./primitives";
import { formatCurrency } from "@/features/financial-rules/utils/format";
import type {
  FinancialRules,
  TranslateFn,
} from "@/features/financial-rules/types";

export function OverviewPanel({
  rules,
  savedRules,
  metrics,
  isDirty,
  t,
  onJump,
}: {
  rules: FinancialRules;
  savedRules: FinancialRules;
  metrics: { revenue: number | null; expenseTotal: number | null; net: number | null; discounts: number | null; openShifts: number | null };
  isDirty: boolean;
  t: TranslateFn;
  onJump: (tab: string, controlId?: string) => void;
}) {
  // Protection status describes what is APPLIED in the system, so it
  // reads the saved rules — never the draft. Where the draft would flip
  // a check, a "changes after save" chip says so instead of silently
  // repainting green/red before anything was committed.
  const checkDefs = [
    { title: t("finRules.check.vat"), icon: Percent, tab: "rules", controlId: "fr-num-taxRate", test: (r: FinancialRules) => r.taxRate > 0 },
    { title: t("finRules.check.suspicious"), icon: BellRing, tab: "rules", controlId: "fr-switch-enableSuspiciousDiscountAlerts", test: (r: FinancialRules) => r.enableSuspiciousDiscountAlerts },
    { title: t("finRules.check.reason"), icon: BadgePercent, tab: "rules", controlId: "fr-switch-requireDiscountReason", test: (r: FinancialRules) => r.requireDiscountReason },
    { title: t("finRules.check.managerApproval"), icon: ShieldAlert, tab: "rules", controlId: "fr-switch-requireManagerApprovalAboveLimit", test: (r: FinancialRules) => r.requireManagerApprovalAboveLimit },
    { title: t("finRules.check.shiftBinding"), icon: Lock, tab: "payments", controlId: "fr-switch-requireOpenShiftForInvoices", test: (r: FinancialRules) => r.requireOpenShiftForInvoices },
    { title: t("finRules.check.lockClosed"), icon: FileLock2, tab: "payments", controlId: "fr-switch-lockInvoicesAfterShiftClose", test: (r: FinancialRules) => r.lockInvoicesAfterShiftClose },
    { title: t("finRules.check.expenseApproval"), icon: FileCheck2, tab: "rules", controlId: "fr-switch-enableExpenseApproval", test: (r: FinancialRules) => r.enableExpenseApproval },
    { title: t("finRules.check.noNegative"), icon: AlertTriangle, tab: "rules", controlId: "fr-switch-allowNegativeInventory", test: (r: FinancialRules) => !r.allowNegativeInventory },
  ];
  const checks = checkDefs.map((def) => ({
    title: def.title,
    icon: def.icon,
    tab: def.tab,
    controlId: def.controlId,
    value: Boolean(def.test(savedRules)),
    draftDiffers: Boolean(def.test(rules)) !== Boolean(def.test(savedRules)),
  }));

  return (
    <div className="space-y-6">
      <div data-stats-grid="true">
        <MetricCard label={t("finRules.stats.revenueToday")} value={metrics.revenue === null ? null : formatCurrency(metrics.revenue)} icon={Banknote} tone="success" hint={t("finRules.stats.revenueHint")} />
        <MetricCard label={t("finRules.stats.expenseToday")} value={metrics.expenseTotal === null ? null : formatCurrency(metrics.expenseTotal)} icon={CreditCard} tone="danger" hint={t("finRules.stats.expenseHint")} />
        <MetricCard label={t("finRules.stats.netToday")} value={metrics.net === null ? null : formatCurrency(metrics.net)} icon={TrendingUp} tone={metrics.net === null ? "neutral" : metrics.net >= 0 ? "accent" : "danger"} hint={t("finRules.stats.netHint")} />
        <MetricCard label={t("finRules.stats.discounts")} value={metrics.discounts === null ? null : formatCurrency(metrics.discounts)} icon={BadgePercent} tone="neutral" hint={t("finRules.stats.discountsHint")} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <ContentPanel
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-accent" aria-hidden="true" />
              {t("finRules.protection.title")}
            </span>
          }
          subtitle={t("finRules.protection.subtitle")}
          className="lg:col-span-2"
          actions={
            isDirty ? (
              <Badge variant="outline" className="rounded-lg border-warning-line bg-warning-bg px-2.5 py-1 text-[11px] font-black text-warning">
                {t("finRules.protection.draftBadge")}
              </Badge>
            ) : (
              <Badge variant="outline" className="rounded-lg border-success-line bg-success-bg px-2.5 py-1 text-[11px] font-black text-success-content">
                {t("finRules.protection.savedBadge")}
              </Badge>
            )
          }
        >
          <ul className="divide-y divide-border/50">
            {checks.map((check) => (
              <li key={check.title} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => onJump(check.tab, check.controlId)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-start transition-colors hover:text-content-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                      check.value ? "bg-success-bg text-success" : "bg-danger-bg text-danger",
                    )}
                    aria-hidden="true"
                  >
                    <check.icon size={16} />
                  </span>
                  <span className="truncate text-sm font-semibold text-content">{check.title}</span>
                  {check.draftDiffers && (
                    <Badge variant="outline" className="shrink-0 rounded-lg border-warning-line bg-warning-bg px-2 py-0.5 text-[10px] font-black text-warning">
                      {t("finRules.protection.draftChange")}
                    </Badge>
                  )}
                </button>
                {check.value ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-success">
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <span className="sr-only">{t("finRules.protection.on")}</span>
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1.5 text-danger">
                    <XCircle size={18} aria-hidden="true" />
                    <span className="sr-only">{t("finRules.protection.off")}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </ContentPanel>

        <ContentPanel
          title={
            <span className="flex items-center gap-2">
              <Zap size={16} className="text-accent" aria-hidden="true" />
              {t("finRules.live.title")}
            </span>
          }
        >
          <div className="space-y-1">
            <SummaryLine label={t("finRules.live.revenue")} value={metrics.revenue === null ? "—" : formatCurrency(metrics.revenue)} />
            <SummaryLine label={t("finRules.live.spent")} value={metrics.expenseTotal === null ? "—" : formatCurrency(metrics.expenseTotal)} />
            <div className="my-3 border-t border-dashed border-line/60" />
            <SummaryLine label={t("finRules.live.net")} value={metrics.net === null ? "—" : formatCurrency(metrics.net)} highlight={metrics.net === null ? undefined : metrics.net >= 0 ? "success" : "danger"} large />
            <div className="mt-5 flex items-center justify-between rounded-xl border border-accent/20 bg-accent/5 p-4">
              <span className="text-xs font-bold text-content-secondary">{t("finRules.live.openShifts")}</span>
              <span className="text-lg font-black tabular-nums text-accent" dir="ltr">
                {metrics.openShifts === null ? "—" : metrics.openShifts}
              </span>
            </div>
          </div>
        </ContentPanel>
      </div>
    </div>
  );
}
