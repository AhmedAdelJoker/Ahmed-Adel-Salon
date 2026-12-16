import React from "react";
import { AlertTriangle, Banknote, BellRing, CheckCircle2, Clock, CreditCard, FileLock2, Lock, Settings2, Wallet, Zap } from "lucide-react";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/core/utils";
import { paymentLabels } from "@/features/financial-rules/constants";
import { NumberField, ToggleRule } from "./primitives";
import type {
  FinancialRuleUpdater,
  FinancialRules,
  TranslateFn,
} from "@/features/financial-rules/types";

export function PaymentsPanel({
  rules,
  updateRule,
  updatePaymentMethod,
  t,
}: {
  rules: FinancialRules;
  updateRule: FinancialRuleUpdater;
  updatePaymentMethod: (key: string, value: boolean) => void;
  t: TranslateFn;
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
          <h3 className="mb-1 text-[11px] font-black text-content-secondary">{t("finRules.cash.channelsTitle")}</h3>
          <ul className="divide-y divide-border/50">
            {methods.map((method) => (
              <li key={method} className="flex items-center justify-between gap-3 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line/50 bg-raised text-content shadow-sm" aria-hidden="true">
                    {method === "cash" ? <Banknote size={18} /> : method === "card" || method === "mada" ? <CreditCard size={18} /> : <Wallet size={18} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-content">{t(paymentLabels[method])}</span>
                    {!rules.enabledPaymentMethods?.[method] && (
                      <span className="block text-[10px] font-bold text-danger">{t("finRules.previewChannelOff")}</span>
                    )}
                  </span>
                </div>
                <Switch
                  id={`fr-channel-${method}`}
                  checked={Boolean(rules.enabledPaymentMethods?.[method])}
                  onCheckedChange={(checked) => updatePaymentMethod(method, checked)}
                  aria-label={t("finRules.cash.enableVia", { label: t(paymentLabels[method]) })}
                />
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-line/50 px-6 pb-6 pt-5">
          <h3 className="mb-2 text-[11px] font-black text-content-secondary">{t("finRules.pref.title")}</h3>
          <div id="fr-default-payment" role="group" aria-label={t("finRules.pref.title")} tabIndex={-1} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {methods.map((method) => {
              const selected = rules.defaultPaymentMethod === method;
              const channelEnabled = Boolean(rules.enabledPaymentMethods?.[method]);
              return (
                <button
                  key={method}
                  type="button"
                  disabled={!channelEnabled}
                  onClick={() => updateRule("defaultPaymentMethod", method)}
                  aria-pressed={selected}
                  className={cn(
                    "flex min-h-11 w-full items-center justify-between rounded-xl border px-4 py-3 text-start text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                    selected ? "border-accent bg-accent/5 text-accent shadow-sm" : "border-line/50 bg-sunken/30 text-content-secondary hover:bg-sunken hover:text-content",
                    !channelEnabled && "cursor-not-allowed opacity-50 hover:bg-sunken/30 hover:text-content-secondary",
                  )}
                >
                  <span>{t(paymentLabels[method])}</span>
                  {selected && <CheckCircle2 size={18} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      </ContentPanel>

      <div className="space-y-6">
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
              rule={{ key: "enableAutoShiftClose", title: t("finRules.autoClose.toggleTitle"), description: t("finRules.autoClose.ruleDesc"), icon: Zap }}
              rules={rules}
              updateRule={updateRule}
            />
            <NumberField id="fr-num-shiftAutoCloseGracePeriod" label={t("finRules.field.grace")} value={rules.shiftAutoCloseGracePeriod} onChange={(v) => updateRule("shiftAutoCloseGracePeriod", v)} icon={Clock} min={0} max={120} hint={t("finRules.field.graceHint")} />
            <NumberField id="fr-num-autoLockShiftHours" label={t("finRules.field.autoLock")} value={rules.autoLockShiftHours} onChange={(v) => updateRule("autoLockShiftHours", v)} icon={Clock} min={0} max={168} hint={t("finRules.field.autoLockHint")} />
            <NumberField id="fr-num-shiftCloseWarningMinutes" label={t("finRules.field.closeWarning")} value={rules.shiftCloseWarningMinutes} onChange={(v) => updateRule("shiftCloseWarningMinutes", v)} icon={BellRing} min={0} max={60} hint={t("finRules.field.closeWarningHint")} />
            <div className="border-t border-line/50 pt-5">
              <NumberField id="fr-num-maxCashDiscrepancyWithoutNote" label={t("finRules.field.discrepancy")} value={rules.maxCashDiscrepancyWithoutNote} onChange={(v) => updateRule("maxCashDiscrepancyWithoutNote", v)} icon={AlertTriangle} hint={t("finRules.field.discrepancyHint")} />
            </div>
          </div>
        </ContentPanel>
      </div>
    </div>
  );
}
