import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgePercent,
  Banknote,
  Calculator,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FileCheck2,
  FileLock2,
  Lock,
  Percent,
  Plus,
  Receipt,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Undo2,
  Wallet,
  XCircle,
  Zap,
  BellRing,
  Settings2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { TableCard } from "@/components/shared/TableCard";
import {
  ContentPanel,
  SkeletonCard,
} from "@/components/shared/PremiumUI";
import { MetricCard } from "@/components/shared/MetricCard";
import { ReportShell } from "@/components/shared/ReportShell";
import InlineNotice from "@/components/shared/InlineNotice";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/core/utils";
import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useNavigate } from "react-router-dom";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";

import {
  useFinancialRules,
  paymentLabels,
  formatCurrency,
  formatDate,
} from "@/features/financial-rules";
import { useTranslation } from "react-i18next";
import { getIntlLocale } from "@/lib/format/locale";

/**
 * Unsaved-changes navigation guard that works under plain BrowserRouter.
 *
 * `useBlocker` requires a data router and throws otherwise (this app still
 * mounts BrowserRouter), so the guard is manual: internal link clicks are
 * intercepted in capture phase, and browser back/forward is trapped with
 * history.go(1) while the confirm dialog is up. Programmatic navigate()
 * from the command palette bypasses this — the beforeunload guard in the
 * component still covers tab close/refresh.
 */
function useUnsavedNavigationGuard(enabled: boolean) {
  const navigate = useNavigate();
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const bypassRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = (event.target as HTMLElement).closest("a");
      if (!anchor || (anchor.target && anchor.target !== "_self")) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/")) return;
      const url = new URL(href, window.location.origin);
      if (url.origin !== window.location.origin) return;
      const targetPath = url.pathname + url.search + url.hash;
      if (targetPath === window.location.pathname + window.location.search + window.location.hash) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setPendingPath(targetPath);
    };
    const onPopState = () => {
      if (bypassRef.current) {
        bypassRef.current = false;
        return;
      }
      const attempted = window.location.pathname + window.location.search;
      bypassRef.current = true;
      window.history.go(1);
      setPendingPath(attempted);
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, [enabled]);

  const proceed = useCallback(() => {
    const target = pendingPath;
    setPendingPath(null);
    if (target) {
      bypassRef.current = true;
      navigate(target);
    }
  }, [navigate, pendingPath]);

  const reset = useCallback(() => setPendingPath(null), []);

  return { pendingPath, proceed, reset };
}

const TABS = [
  { id: "overview", label: "finRules.tabs.overview", icon: TrendingUp },
  { id: "rules", label: "finRules.tabs.rules", icon: Receipt },
  { id: "payments", label: "finRules.tabs.payments", icon: Wallet },
  { id: "audit", label: "finRules.tabs.audit", icon: FileLock2 },
] as const;

export default function FinancialRules({ hideChrome = false }: { hideChrome?: boolean }) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const {
    loading,
    saving,
    refreshing,
    activeTab,
    setActiveTab,
    rules,
    isDirty,
    searchTerm,
    setSearchTerm,
    changeReason,
    setChangeReason,
    approverUsername,
    setApproverUsername,
    approverPassword,
    setApproverPassword,
    syncStatus,
    metrics,
    filteredAuditRows,
    updateRule,
    updatePaymentMethod,
    discardChanges,
    saveRules,
    exportRules,
    loadData,
  } = useFinancialRules();

  // Unsaved-changes guard: in-app navigation asks first (ConfirmDialog
  // below), closing/refreshing the tab warns via beforeunload. The badge
  // alone used to be the only signal — a misclick lost the whole edit.
  const unsavedGuard = useUnsavedNavigationGuard(isDirty);
  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  if (loading) {
    return (
      <div className={cn(!hideChrome && "erp-page-container space-y-6 pb-16", hideChrome && "space-y-6")}>
        <div data-stats-grid="true">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <SkeletonCard variant="content" />
        <SkeletonCard variant="content" />
      </div>
    );
  }

  const headerActions = (
    <>
      {isDirty && (
        <Badge
          variant="outline"
          className="gap-1.5 rounded-lg border-warning-line bg-warning-bg px-2.5 py-1 text-[10px] font-black text-warning"
        >
          <span className="inline-flex h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
          {t("finRules.unsaved")}
        </Badge>
      )}
      <Button
        onClick={() => loadData({ background: true })}
        loading={refreshing}
        disabled={refreshing}
        variant="outline"
        size="sm"
        className="h-10 gap-2 font-bold"
      >
        <RefreshCw size={15} className={cn(refreshing && "animate-spin")} aria-hidden="true" />
        {t("finRules.sync")}
      </Button>
      <Button onClick={exportRules} variant="outline" size="sm" className="h-10 gap-2 font-bold">
        <Download size={15} aria-hidden="true" />
        {t("finRules.exportLog")}
      </Button>
      {isDirty && (
        <>
          <Input
            value={changeReason}
            onChange={(event) => setChangeReason(event.target.value)}
            placeholder={t("finRules.changeReasonPlaceholder")}
            aria-label={t("finRules.changeReasonLabel")}
            maxLength={500}
            className="h-10 w-full rounded-xl sm:w-56"
          />
          {Boolean(rules.requireSecondApproverForSensitiveRules) && (
            <>
              <Input
                value={approverUsername}
                onChange={(event) => setApproverUsername(event.target.value)}
                placeholder={t("finRules.approverUsernamePlaceholder")}
                aria-label={t("finRules.approverUsernameLabel")}
                autoComplete="off"
                maxLength={100}
                className="h-10 w-full rounded-xl sm:w-44"
              />
              <Input
                type="password"
                value={approverPassword}
                onChange={(event) => setApproverPassword(event.target.value)}
                placeholder={t("finRules.approverPasswordPlaceholder")}
                aria-label={t("finRules.approverPasswordLabel")}
                autoComplete="current-password"
                className="h-10 w-full rounded-xl sm:w-44"
              />
            </>
          )}
          <Button onClick={discardChanges} disabled={saving} variant="ghost" size="sm" className="h-10 gap-2 font-bold text-content-secondary">
            <Undo2 size={15} aria-hidden="true" />
            {t("finRules.undo")}
          </Button>
        </>
      )}
      <Button
        onClick={saveRules}
        loading={saving}
        disabled={saving || !isDirty}
        title={isDirty ? t("finRules.saveTitleOn") : t("finRules.saveTitleOff")}
        size="sm"
        className="h-10 gap-2 px-5 font-black"
      >
        <Save size={15} aria-hidden="true" />
        {t("finRules.save")}
      </Button>
    </>
  );

  const belowHeader = (
    <>

      {syncStatus.lastMessage ? (
        <InlineNotice
          tone={syncStatus.rulesSource === "local" ? "warning" : "info"}
          className="rounded-2xl border-line/50 shadow-sm"
        >
          {syncStatus.lastMessage}
        </InlineNotice>
      ) : null}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 overflow-x-auto rounded-xl bg-sunken/60 p-1 print:hidden">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id} className="gap-1.5 rounded-lg px-3 py-2 text-xs font-bold">
              <tab.icon size={14} aria-hidden="true" />
              {t(tab.label)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="mt-5">
          <OverviewPanel rules={rules} metrics={metrics} isDirty={isDirty} t={t} />
        </TabsContent>
        <TabsContent value="rules" className="mt-5">
          <RulesPanel rules={rules} updateRule={updateRule} t={t} />
        </TabsContent>
        <TabsContent value="payments" className="mt-5">
          <PaymentsPanel rules={rules} updateRule={updateRule} updatePaymentMethod={updatePaymentMethod} t={t} />
        </TabsContent>
        <TabsContent value="audit" className="mt-5">
          <AuditPanel rows={filteredAuditRows} searchTerm={searchTerm} setSearchTerm={setSearchTerm} t={t} locale={locale} />
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={unsavedGuard.pendingPath !== null}
        onOpenChange={(open) => {
          if (!open) unsavedGuard.reset();
        }}
        title={t("finRules.unsavedLeaveTitle")}
        description={t("finRules.unsavedLeaveDesc")}
        onConfirm={async () => {
          unsavedGuard.proceed();
        }}
      />
    </>
  );

  if (hideChrome) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line/60 bg-raised p-3 shadow-sm print:hidden">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-black text-content">{t("finRules.title")}</p>
            <p className="truncate text-[11px] font-bold text-content-secondary">{t("finRules.compactSubtitle")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">{headerActions}</div>
        </div>
        {belowHeader}
      </div>
    );
  }

  return (
    <ReportShell
      title={t("finRules.title")}
      subtitle={t("finRules.subtitle")}
      icon={ShieldCheck}
      actions={headerActions}
      className="pb-16"
    >
      {belowHeader}
    </ReportShell>
  );
}

/* ---------------------------------- Overview --------------------------------- */

function OverviewPanel({
  rules,
  metrics,
  isDirty,
  t,
}: {
  rules: Record<string, any>;
  metrics: { revenue: number; expenseTotal: number; net: number; discounts: number; openShifts: number };
  isDirty: boolean;
  t: any;
}) {
  const checks = [
    { title: t("finRules.check.vat"), value: rules.taxRate > 0, icon: Percent },
    { title: t("finRules.check.suspicious"), value: rules.enableSuspiciousDiscountAlerts, icon: BellRing },
    { title: t("finRules.check.reason"), value: rules.requireDiscountReason, icon: BadgePercent },
    { title: t("finRules.check.managerApproval"), value: rules.requireManagerApprovalAboveLimit, icon: ShieldAlert },
    { title: t("finRules.check.shiftBinding"), value: rules.requireOpenShiftForInvoices, icon: Lock },
    { title: t("finRules.check.lockClosed"), value: rules.lockInvoicesAfterShiftClose, icon: FileLock2 },
    { title: t("finRules.check.expenseApproval"), value: rules.enableExpenseApproval, icon: FileCheck2 },
    { title: t("finRules.check.noNegative"), value: !rules.allowNegativeInventory, icon: AlertTriangle },
  ];

  return (
    <div className="space-y-6">
      <div data-stats-grid="true">
        <MetricCard label={t("finRules.stats.revenueToday")} value={formatCurrency(metrics.revenue)} icon={Banknote} tone="success" hint={t("finRules.stats.revenueHint")} />
        <MetricCard label={t("finRules.stats.expenseToday")} value={formatCurrency(metrics.expenseTotal)} icon={CreditCard} tone="danger" hint={t("finRules.stats.expenseHint")} />
        <MetricCard label={t("finRules.stats.netToday")} value={formatCurrency(metrics.net)} icon={TrendingUp} tone={metrics.net >= 0 ? "accent" : "danger"} hint={t("finRules.stats.netHint")} />
        <MetricCard label={t("finRules.stats.discounts")} value={formatCurrency(metrics.discounts)} icon={BadgePercent} tone="neutral" hint={t("finRules.stats.discountsHint")} />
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
              <Badge variant="outline" className="rounded-lg border-warning-line bg-warning-bg px-2.5 py-1 text-[10px] font-black text-warning">
                {t("finRules.protection.draftBadge")}
              </Badge>
            ) : (
              <Badge variant="outline" className="rounded-lg border-success-line bg-success-bg px-2.5 py-1 text-[10px] font-black text-success">
                {t("finRules.protection.savedBadge")}
              </Badge>
            )
          }
        >
          <ul className="divide-y divide-border/50">
            {checks.map((check) => (
              <li key={check.title} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-center gap-3">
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
                </div>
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
            <SummaryLine label={t("finRules.live.revenue")} value={formatCurrency(metrics.revenue)} />
            <SummaryLine label={t("finRules.live.spent")} value={formatCurrency(metrics.expenseTotal)} />
            <div className="my-3 border-t border-dashed border-line/60" />
            <SummaryLine label={t("finRules.live.net")} value={formatCurrency(metrics.net)} highlight={metrics.net >= 0 ? "success" : "danger"} large />
            <div className="mt-5 flex items-center justify-between rounded-xl border border-accent/20 bg-accent/5 p-4">
              <span className="text-xs font-bold text-content-secondary">{t("finRules.live.openShifts")}</span>
              <span className="text-lg font-black tabular-nums text-accent" dir="ltr">
                {metrics.openShifts}
              </span>
            </div>
          </div>
        </ContentPanel>
      </div>
    </div>
  );
}

/* ------------------------------------ Rules ----------------------------------- */

function RulesPanel({
  rules,
  updateRule,
  t,
}: {
  rules: Record<string, any>;
  updateRule: (key: string, value: any) => void;
  t: any;
}) {
  const booleanRules = [
    { key: "enableSuspiciousDiscountAlerts", title: t("finRules.check.suspicious"), description: t("finRules.rulesPanel.suspiciousDesc"), icon: BellRing },
    { key: "requireDiscountReason", title: t("finRules.check.reason"), description: t("finRules.rulesPanel.reasonDesc"), icon: BadgePercent },
    { key: "requireManagerApprovalAboveLimit", title: t("finRules.check.managerApproval"), description: t("finRules.rulesPanel.approvalDesc"), icon: ShieldAlert },
    { key: "enableExpenseApproval", title: t("finRules.check.expenseApproval"), description: t("finRules.rulesPanel.expenseDesc"), icon: FileCheck2 },
    { key: "enableProductCostTracking", title: t("finRules.rulesPanel.costTitle"), description: t("finRules.rulesPanel.costDesc"), icon: Calculator },
    { key: "allowNegativeInventory", title: t("finRules.rulesPanel.negativeTitle"), description: t("finRules.rulesPanel.negativeDesc"), icon: AlertTriangle },
    { key: "payrollTaxEnabled", title: t("finRules.rulesPanel.payrollTaxTitle"), description: t("finRules.rulesPanel.payrollTaxDesc"), icon: Calculator },
    { key: "requireSecondApproverForSensitiveRules", title: t("finRules.rulesPanel.secondApproverTitle"), description: t("finRules.rulesPanel.secondApproverDesc"), icon: ShieldAlert },
    { key: "serviceChargeTaxable", title: t("finRules.rulesPanel.serviceChargeTaxableTitle"), description: t("finRules.rulesPanel.serviceChargeTaxableDesc"), icon: Percent },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <ContentPanel
        title={
          <span className="flex items-center gap-2">
            <Receipt size={16} className="text-accent" aria-hidden="true" />
            {t("finRules.rulesPanel.title")}
          </span>
        }
        className="lg:col-span-2"
        noPadding
      >
        <div className="divide-y divide-border/50 px-6">
          {booleanRules.map((rule) => (
            <ToggleRule key={rule.key} rule={rule} rules={rules} updateRule={updateRule} />
          ))}
        </div>
      </ContentPanel>

      <ContentPanel
        title={
          <span className="flex items-center gap-2">
            <Calculator size={16} className="text-accent" aria-hidden="true" />
            {t("finRules.rulesPanel.limitsTitle")}
          </span>
        }
      >
        <div className="space-y-5">
          <NumberField label={t("finRules.field.taxRate")} value={rules.taxRate} onChange={(v) => updateRule("taxRate", v)} icon={Percent} max={100} hint={t("finRules.field.taxRateHint")} />
          <NumberField label={t("finRules.field.cashierLimit")} value={rules.cashierDiscountLimit} onChange={(v) => updateRule("cashierDiscountLimit", v)} icon={BadgePercent} max={100} hint={t("finRules.field.cashierLimitHint")} />
          <NumberField label={t("finRules.field.maxInvoice")} value={rules.maxInvoiceWithoutApproval} onChange={(v) => updateRule("maxInvoiceWithoutApproval", v)} icon={Banknote} hint={t("finRules.field.maxInvoiceHint")} />
          <NumberField label={t("finRules.field.socialRate")} value={rules.socialInsuranceEmployeeRate} onChange={(v) => updateRule("socialInsuranceEmployeeRate", v)} icon={Percent} max={100} hint={t("finRules.field.socialRateHint")} />
          <NumberField label={t("finRules.field.socialCap")} value={rules.socialInsuranceMonthlyCap} onChange={(v) => updateRule("socialInsuranceMonthlyCap", v)} icon={Banknote} hint={t("finRules.field.socialCapHint")} />
          <NumberField label={t("finRules.field.socialMin")} value={rules.socialInsuranceMonthlyMin} onChange={(v) => updateRule("socialInsuranceMonthlyMin", v)} icon={Banknote} hint={t("finRules.field.socialMinHint")} />
          <NumberField label={t("finRules.field.taxExemption")} value={rules.incomeTaxAnnualExemption} onChange={(v) => updateRule("incomeTaxAnnualExemption", v)} icon={Percent} hint={t("finRules.field.taxExemptionHint")} />
          <NumberField label={t("finRules.field.serviceChargeRate")} value={rules.serviceChargeRate} onChange={(v) => updateRule("serviceChargeRate", v)} icon={Percent} max={100} hint={t("finRules.field.serviceChargeRateHint")} />
        </div>
      </ContentPanel>

      <ContentPanel
        title={
          <span className="flex items-center gap-2">
            <Calculator size={16} className="text-accent" aria-hidden="true" />
            {t("finRules.brackets.title")}
          </span>
        }
        subtitle={t("finRules.brackets.hint")}
        className="lg:col-span-3"
      >
        <div className="space-y-3">
          {(Array.isArray(rules.incomeTaxBrackets) ? rules.incomeTaxBrackets : []).map(
            (bracket: { upTo: number | null; rate: number }, index: number) => (
              <div key={index} className="flex flex-wrap items-end gap-3">
                <label className="min-w-44 flex-1">
                  <span className="mb-1 block text-[11px] font-bold text-content-secondary">
                    {t("finRules.brackets.upTo")}
                  </span>
                  <Input
                    type="number"
                    min={1}
                    dir="ltr"
                    value={bracket.upTo ?? ""}
                    placeholder={t("finRules.brackets.openEnded")}
                    onChange={(event) => {
                      const raw = event.target.value;
                      const next = [...rules.incomeTaxBrackets];
                      next[index] = {
                        ...bracket,
                        upTo: raw === "" ? null : Number(raw) || null,
                      };
                      updateRule("incomeTaxBrackets", next);
                    }}
                    className="h-10 rounded-xl tabular-nums"
                  />
                </label>
                <label className="min-w-28 flex-1">
                  <span className="mb-1 block text-[11px] font-bold text-content-secondary">
                    {t("finRules.brackets.rate")}
                  </span>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    dir="ltr"
                    value={bracket.rate}
                    onChange={(event) => {
                      const next = [...rules.incomeTaxBrackets];
                      next[index] = { ...bracket, rate: Number(event.target.value) || 0 };
                      updateRule("incomeTaxBrackets", next);
                    }}
                    className="h-10 rounded-xl tabular-nums"
                  />
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("finRules.brackets.remove")}
                  onClick={() =>
                    updateRule(
                      "incomeTaxBrackets",
                      rules.incomeTaxBrackets.filter((_: unknown, i: number) => i !== index),
                    )
                  }
                  className="h-10 w-10 rounded-xl text-content-tertiary hover:bg-danger-bg hover:text-danger-content"
                >
                  <XCircle size={16} aria-hidden="true" />
                </Button>
              </div>
            ),
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              updateRule("incomeTaxBrackets", [
                ...(Array.isArray(rules.incomeTaxBrackets) ? rules.incomeTaxBrackets : []),
                { upTo: null, rate: 0 },
              ])
            }
            className="h-10 gap-2 rounded-xl font-bold"
          >
            <Plus size={15} aria-hidden="true" />
            {t("finRules.brackets.add")}
          </Button>
        </div>
      </ContentPanel>
    </div>
  );
}

/* ---------------------------------- Payments --------------------------------- */

function PaymentsPanel({
  rules,
  updateRule,
  updatePaymentMethod,
  t,
}: {
  rules: Record<string, any>;
  updateRule: (key: string, value: any) => void;
  updatePaymentMethod: (key: string, value: boolean) => void;
  t: any;
}) {
  const methods = ["cash", "card", "wallet", "instapay", "mada"] as const;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <ContentPanel
        title={
          <span className="flex items-center gap-2">
            <Lock size={16} className="text-accent" aria-hidden="true" />
            {t("finRules.cash.title")}
          </span>
        }
        className="lg:col-span-2"
        noPadding
      >
        <div className="divide-y divide-border/50 px-6">
          <ToggleRule
            rule={{ key: "requireOpenShiftForInvoices", title: t("finRules.cash.openShiftTitle"), description: t("finRules.cash.openShiftDesc"), icon: Lock }}
            rules={rules}
            updateRule={updateRule}
          />
          <ToggleRule
            rule={{ key: "lockInvoicesAfterShiftClose", title: t("finRules.cash.lockTitle"), description: t("finRules.cash.lockDesc"), icon: FileLock2 }}
            rules={rules}
            updateRule={updateRule}
          />
        </div>

        <div className="px-6 pb-6 pt-2">
          <h3 className="mb-1 text-[11px] font-black uppercase tracking-wide text-content-secondary">{t("finRules.cash.channelsTitle")}</h3>
          <ul className="divide-y divide-border/50">
            {methods.map((method) => (
              <li key={method} className="flex items-center justify-between gap-3 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line/50 bg-raised text-content shadow-sm" aria-hidden="true">
                    {method === "cash" ? <Banknote size={18} /> : method === "card" || method === "mada" ? <CreditCard size={18} /> : <Wallet size={18} />}
                  </span>
                  <span className="truncate text-sm font-semibold text-content">{t(paymentLabels[method])}</span>
                </div>
                <Switch
                  checked={Boolean(rules.enabledPaymentMethods?.[method])}
                  onCheckedChange={(checked) => updatePaymentMethod(method, checked)}
                  aria-label={t("finRules.cash.enableVia", { label: t(paymentLabels[method]) })}
                />
              </li>
            ))}
          </ul>
        </div>
      </ContentPanel>

      <div className="space-y-6">
        <ContentPanel
          title={
            <span className="flex items-center gap-2">
              <CheckCircle2 size={16} className="text-accent" aria-hidden="true" />
              {t("finRules.pref.title")}
            </span>
          }
        >
          <div className="space-y-2">
            {methods.map((method) => {
              const selected = rules.defaultPaymentMethod === method;
              return (
                <button
                  key={method}
                  type="button"
                  onClick={() => updateRule("defaultPaymentMethod", method)}
                  aria-pressed={selected}
                  className={cn(
                    "flex w-full items-center justify-between rounded-xl border px-4 py-3 text-start text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                    selected ? "border-accent bg-accent/5 text-accent shadow-sm" : "border-line/50 bg-sunken/30 text-content-secondary hover:bg-sunken hover:text-content",
                  )}
                >
                  <span>{t(paymentLabels[method])}</span>
                  {selected && <CheckCircle2 size={18} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </ContentPanel>

        <ContentPanel
          title={
            <span className="flex items-center gap-2">
              <Settings2 size={16} className="text-accent" aria-hidden="true" />
              {t("finRules.autoClose.title")}
            </span>
          }
          noPadding
        >
          <div className="space-y-5 p-6">
            <ToggleRule
              rule={{ key: "enableAutoShiftClose", title: t("finRules.autoClose.title"), description: t("finRules.autoClose.ruleDesc"), icon: Zap }}
              rules={rules}
              updateRule={updateRule}
            />
            <NumberField label={t("finRules.field.grace")} value={rules.shiftAutoCloseGracePeriod} onChange={(v) => updateRule("shiftAutoCloseGracePeriod", v)} icon={Clock} min={0} max={120} hint={t("finRules.field.graceHint")} />
            <NumberField label={t("finRules.field.autoLock")} value={rules.autoLockShiftHours} onChange={(v) => updateRule("autoLockShiftHours", v)} icon={Clock} min={0} max={168} hint={t("finRules.field.autoLockHint")} />
            <NumberField label={t("finRules.field.closeWarning")} value={rules.shiftCloseWarningMinutes} onChange={(v) => updateRule("shiftCloseWarningMinutes", v)} icon={BellRing} min={0} max={60} hint={t("finRules.field.closeWarningHint")} />
            <div className="border-t border-line/50 pt-5">
              <NumberField label={t("finRules.field.discrepancy")} value={rules.maxCashDiscrepancyWithoutNote} onChange={(v) => updateRule("maxCashDiscrepancyWithoutNote", v)} icon={AlertTriangle} hint={t("finRules.field.discrepancyHint")} />
            </div>
          </div>
        </ContentPanel>
      </div>
    </div>
  );
}

/* ------------------------------------ Audit ----------------------------------- */

function AuditPanel({
  rows,
  searchTerm,
  setSearchTerm,
  t,
  locale,
}: {
  rows: Record<string, any>[];
  searchTerm: string;
  setSearchTerm: (v: string) => void;
  t: any;
  locale: string;
}) {
  return (
    <TableCard
      title={
        <span className="flex items-center gap-2">
          <Search size={16} className="text-accent" aria-hidden="true" />
          {t("finRules.audit.title")}
        </span>
      }
      description={t("finRules.audit.subtitle")}
      count={rows.length}
      tools={
        <div className="relative w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-content-secondary" aria-hidden="true" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t("finRules.audit.searchPlaceholder")}
            aria-label={t("finRules.audit.searchAria")}
            className="h-10 rounded-xl border-line/60 bg-raised pe-10 ps-4 text-xs font-semibold shadow-sm focus-visible:ring-accent/30"
          />
        </div>
      }
    >
      <div className="overflow-x-auto p-2">
        <Table>
          <TableHeader>
            <TableRow className="border-line/50 bg-sunken/30 hover:bg-sunken/30">
              <TableHead className="py-3.5 text-start text-xs font-black text-content-secondary">{t("finRules.audit.thAction")}</TableHead>
              <TableHead className="py-3.5 text-start text-xs font-black text-content-secondary">{t("finRules.audit.thDetails")}</TableHead>
              <TableHead className="py-3.5 text-start text-xs font-black text-content-secondary">{t("finRules.audit.thEntity")}</TableHead>
              <TableHead className="py-3.5 text-start text-xs font-black text-content-secondary">{t("finRules.audit.thTime")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-border/50">
            {rows.map((row) => (
              <TableRow key={row.id || `${row.action}-${row.created_at}`} className="transition-colors hover:bg-sunken/20">
                <TableCell className="py-4">
                  <Badge variant="outline" className="rounded-lg bg-raised px-2.5 py-1 text-[10px] font-bold">
                    {row.action || t("finRules.audit.fallbackAction")}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-sm truncate py-4 text-sm font-medium text-content">{row.description || t("finRules.audit.noDesc")}</TableCell>
                <TableCell className="py-4 text-xs font-bold text-content-secondary">{row.entity_type || t("finRules.audit.genericEntity")}</TableCell>
                <TableCell className="py-4 text-xs font-bold tabular-nums text-content-secondary" dir="ltr">
                  {formatDate(row.created_at || row.createdAt, locale)}
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="h-64">
                  <EmptyState variant="table" icon={FileLock2} title={t("finRules.audit.emptyTitle")} message={t("finRules.audit.emptyMessage")} />
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </TableCard>
  );
}

/* ---------------------------------- Primitives -------------------------------- */

function ToggleRule({
  rule,
  rules,
  updateRule,
}: {
  rule: { key: string; title: string; description: string; icon: any };
  rules: Record<string, any>;
  updateRule: (key: string, value: any) => void;
}) {
  const Icon = rule.icon;
  const isChecked = Boolean(rules[rule.key]);
  return (
    <div className="flex items-center justify-between gap-4 py-4">
      <div className="flex min-w-0 items-start gap-3.5">
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors",
            isChecked ? "bg-accent/10 text-accent" : "border border-line/50 bg-raised text-content-secondary",
          )}
          aria-hidden="true"
        >
          <Icon size={19} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-bold text-content">{rule.title}</p>
          <p className="mt-1 text-xs leading-relaxed text-content-secondary">{rule.description}</p>
        </div>
      </div>
      <Switch checked={isChecked} onCheckedChange={(c) => updateRule(rule.key, c)} aria-label={rule.title} className="shrink-0" />
    </div>
  );
}

function SummaryLine({
  label,
  value,
  highlight,
  large,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  highlight?: "success" | "danger" | string;
  large?: boolean;
}) {
  const color =
    highlight === "success" ? "text-success" : highlight === "danger" ? "text-danger" : "text-content";
  return (
    <div className="flex items-center justify-between px-1 py-1.5">
      <span className={cn("font-semibold text-content-secondary", large ? "text-sm" : "text-xs")}>{label}</span>
      <span className={cn("font-black tabular-nums tracking-tight", color, large ? "text-2xl" : "text-base")} dir="ltr">
        {value}
      </span>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min = 0,
  max,
  hint,
  icon: Icon,
}: {
  label: React.ReactNode;
  value: number | string | null | undefined;
  onChange: (_value: number) => void;
  min?: number;
  max?: number | string;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ size?: number | string; className?: string }>;
}) {
  return (
    <label className="block space-y-2">
      <div className="flex items-center gap-2">
        {Icon && <Icon size={15} className="shrink-0 text-content-secondary" aria-hidden="true" />}
        <span className="text-xs font-bold text-content-secondary">{label}</span>
      </div>
      <Input
        type="number"
        min={min}
        max={max}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : 0)}
        className="h-12 rounded-xl border-line/60 bg-sunken/40 px-4 text-base font-bold tabular-nums shadow-sm focus-visible:ring-accent/30"
        dir="ltr"
      />
      {hint && <p className="text-[11px] leading-relaxed text-content-secondary">{hint}</p>}
    </label>
  );
}

