import React from "react";
import { AlertTriangle, BadgePercent, Banknote, BellRing, Calculator, FileCheck2, Percent, Receipt, Save, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContentPanel } from "@/components/shared/PremiumUI";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import InlineNotice from "@/components/shared/InlineNotice";
import { cn } from "@/lib/core/utils";
import { NumberField, ToggleRule } from "./primitives";
import { BracketsEditor } from "./BracketsEditor";
import { PreviewPanel } from "./PreviewPanel";
import {
  bracketsAreInvalid,
  PAYROLL_TAX_PLUGINS,
  validateRulesForSave,
} from "@/features/financial-rules/schema";
import { FINANCIAL_RULE_SECTIONS, type FinancialRuleSectionId } from "@/features/financial-rules/constants";
import type {
  AnyRecord,
  FinancialRuleUpdater,
  FinancialRules,
  TranslateFn,
} from "@/features/financial-rules/types";

export function RulesPanel({
  rules,
  savedRules,
  updateRule,
  onSaveSection,
  saving = false,
  savingSection = null,
  t,
}: {
  rules: FinancialRules;
  savedRules: FinancialRules;
  updateRule: FinancialRuleUpdater;
  onSaveSection: (sectionId: FinancialRuleSectionId) => void;
  saving?: boolean;
  savingSection?: FinancialRuleSectionId | null;
  t: TranslateFn;
}) {
  const sectionDirty = (sectionId: FinancialRuleSectionId) =>
    FINANCIAL_RULE_SECTIONS[sectionId].keys.some(
      (key) =>
        JSON.stringify((rules as AnyRecord)[key]) !==
        JSON.stringify((savedRules as AnyRecord)[key]),
    );
  const sectionInvalid = (sectionId: FinancialRuleSectionId) =>
    validateRulesForSave(rules, FINANCIAL_RULE_SECTIONS[sectionId].keys)
      .length > 0;
  // Named groups instead of one flat wall: the owner scans by domain
  // (discounts, inventory, approvals, payroll) instead of hunting a
  // switch. serviceChargeTaxable lives with its rate in the limits panel.
  const toggleGroups = [
    {
      titleKey: "finRules.rulesPanel.groupDiscounts",
      sectionId: "discounts" as FinancialRuleSectionId,
      rules: [
        { key: "enableSuspiciousDiscountAlerts", title: t("finRules.check.suspicious"), description: t("finRules.rulesPanel.suspiciousDesc"), icon: BellRing },
        { key: "requireDiscountReason", title: t("finRules.check.reason"), description: t("finRules.rulesPanel.reasonDesc"), icon: BadgePercent },
        { key: "requireManagerApprovalAboveLimit", title: t("finRules.check.managerApproval"), description: t("finRules.rulesPanel.approvalDesc"), icon: ShieldAlert },
      ],
    },
    {
      titleKey: "finRules.rulesPanel.groupInventory",
      sectionId: "inventory" as FinancialRuleSectionId,
      rules: [
        { key: "enableProductCostTracking", title: t("finRules.rulesPanel.costTitle"), description: t("finRules.rulesPanel.costDesc"), icon: Calculator },
        { key: "allowNegativeInventory", title: t("finRules.rulesPanel.negativeTitle"), description: t("finRules.rulesPanel.negativeDesc"), icon: AlertTriangle },
      ],
    },
    {
      titleKey: "finRules.rulesPanel.groupApprovals",
      sectionId: "approvals" as FinancialRuleSectionId,
      rules: [
        { key: "enableExpenseApproval", title: t("finRules.check.expenseApproval"), description: t("finRules.rulesPanel.expenseDesc"), icon: FileCheck2 },
        { key: "requireSecondApproverForSensitiveRules", title: t("finRules.rulesPanel.secondApproverTitle"), description: t("finRules.rulesPanel.secondApproverDesc"), icon: ShieldAlert },
      ],
    },
    {
      titleKey: "finRules.rulesPanel.groupPayroll",
      rules: [
        { key: "payrollTaxEnabled", title: t("finRules.rulesPanel.payrollTaxTitle"), description: t("finRules.rulesPanel.payrollTaxDesc"), icon: Calculator },
      ],
    },
  ];

  const payrollEnabled = Boolean(rules.payrollTaxEnabled);
  const socialRangeInvalid =
    Number(rules.socialInsuranceMonthlyMin || 0) > Number(rules.socialInsuranceMonthlyCap || 0);

  const bracketList: Array<{ upTo: number | null; rate: number }> = Array.isArray(rules.incomeTaxBrackets)
    ? rules.incomeTaxBrackets
    : [];
  const bracketsInvalid = bracketsAreInvalid(bracketList);

  return (
    <div className="space-y-6">
      <PreviewPanel draftRules={rules} t={t} />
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
        <div className="px-6 pb-4">
          {toggleGroups.map((group) => (
            <div key={group.titleKey}>
              <div className="flex items-center justify-between pt-5 first:pt-4">
                <h3 className="text-[11px] font-black text-content-secondary">
                  {t(group.titleKey)}
                </h3>
                {"sectionId" in group && group.sectionId && (
                  <SectionSaveButton
                    sectionId={group.sectionId}
                    dirty={sectionDirty(group.sectionId)}
                    invalid={sectionInvalid(group.sectionId)}
                    saving={saving}
                    savingNow={savingSection === group.sectionId}
                    onSaveSection={onSaveSection}
                    t={t}
                  />
                )}
              </div>
              <div className="divide-y divide-border/50">
                {group.rules.map((rule) => (
                  <ToggleRule key={rule.key} rule={rule} rules={rules} updateRule={updateRule} />
                ))}
              </div>
              {"sectionId" in group && group.sectionId === "discounts" && (
                <div className="mt-1 space-y-5 border-t border-line/50 pt-5">
                  <NumberField id="fr-num-cashierDiscountLimit" label={t("finRules.field.cashierLimit")} value={rules.cashierDiscountLimit} onChange={(v) => updateRule("cashierDiscountLimit", v)} icon={BadgePercent} max={100} hint={t("finRules.field.cashierLimitHint")} />
                  <NumberField id="fr-num-maxInvoiceWithoutApproval" label={t("finRules.field.maxInvoice")} value={rules.maxInvoiceWithoutApproval} onChange={(v) => updateRule("maxInvoiceWithoutApproval", v)} icon={Banknote} hint={t("finRules.field.maxInvoiceHint")} />
                </div>
              )}
            </div>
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
        <div className="space-y-6">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-black text-content-secondary">{t("finRules.rulesPanel.groupTaxes")}</h3>
              <SectionSaveButton sectionId="taxes" dirty={sectionDirty("taxes")} invalid={sectionInvalid("taxes")} saving={saving} savingNow={savingSection === "taxes"} onSaveSection={onSaveSection} t={t} />
            </div>
            <NumberField id="fr-num-taxRate" label={t("finRules.field.taxRate")} value={rules.taxRate} onChange={(v) => updateRule("taxRate", v)} icon={Percent} max={100} hint={t("finRules.field.taxRateHint")} />
            <NumberField id="fr-num-serviceChargeRate" label={t("finRules.field.serviceChargeRate")} value={rules.serviceChargeRate} onChange={(v) => updateRule("serviceChargeRate", v)} icon={Percent} max={100} hint={t("finRules.field.serviceChargeRateHint")} />
            <ToggleRule
              rule={{ key: "serviceChargeTaxable", title: t("finRules.rulesPanel.serviceChargeTaxableTitle"), description: t("finRules.rulesPanel.serviceChargeTaxableDesc"), icon: Percent }}
              rules={rules}
              updateRule={updateRule}
            />
          </div>

          <div className={cn("space-y-5 border-t border-line/50 pt-5", !payrollEnabled && "opacity-60")}>
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-black text-content-secondary">{t("finRules.rulesPanel.groupPayroll")}</h3>
              <SectionSaveButton sectionId="payroll" dirty={sectionDirty("payroll")} invalid={sectionInvalid("payroll")} saving={saving} savingNow={savingSection === "payroll"} onSaveSection={onSaveSection} t={t} />
            </div>
            {!payrollEnabled && (
              <p className="text-[11px] leading-relaxed text-content-secondary">{t("finRules.payrollOffNote")}</p>
            )}
            <NumberField id="fr-num-socialInsuranceEmployeeRate" disabled={!payrollEnabled} label={t("finRules.field.socialRate")} value={rules.socialInsuranceEmployeeRate} onChange={(v) => updateRule("socialInsuranceEmployeeRate", v)} icon={Percent} max={100} hint={t("finRules.field.socialRateHint")} />
            <NumberField id="fr-num-socialInsuranceMonthlyCap" invalid={socialRangeInvalid} disabled={!payrollEnabled} label={t("finRules.field.socialCap")} value={rules.socialInsuranceMonthlyCap} onChange={(v) => updateRule("socialInsuranceMonthlyCap", v)} icon={Banknote} hint={t("finRules.field.socialCapHint")} />
            <NumberField id="fr-num-socialInsuranceMonthlyMin" invalid={socialRangeInvalid} disabled={!payrollEnabled} label={t("finRules.field.socialMin")} value={rules.socialInsuranceMonthlyMin} onChange={(v) => updateRule("socialInsuranceMonthlyMin", v)} icon={Banknote} hint={t("finRules.field.socialMinHint")} />
            <NumberField id="fr-num-incomeTaxAnnualExemption" disabled={!payrollEnabled} label={t("finRules.field.taxExemption")} value={rules.incomeTaxAnnualExemption} onChange={(v) => updateRule("incomeTaxAnnualExemption", v)} icon={Percent} hint={t("finRules.field.taxExemptionHint")} />
            <div className="space-y-2">
              <label htmlFor="fr-payroll-effective-from" className="block text-xs font-bold text-content-secondary">
                {t("finRules.field.payrollEffectiveFrom")}
              </label>
              <Input
                id="fr-payroll-effective-from"
                type="month"
                disabled={!payrollEnabled}
                dir="ltr"
                value={(rules.payrollEffectiveFrom || "").slice(0, 7)}
                onChange={(event) =>
                  updateRule(
                    "payrollEffectiveFrom",
                    event.target.value ? `${event.target.value}-01` : null,
                  )
                }
                className="h-12 rounded-xl border-line/60 bg-sunken/40 px-4 font-bold tabular-nums shadow-sm focus-visible:ring-accent/30"
              />
              <p className="text-[11px] leading-relaxed text-content-secondary">
                {t("finRules.field.payrollEffectiveFromHint")}
              </p>
            </div>
            <div className="space-y-2">
              <label htmlFor="fr-payroll-tax-plugin" className="block text-xs font-bold text-content-secondary">
                {t("finRules.field.payrollTaxPlugin")}
              </label>
              <Select
                value={rules.payrollTaxPlugin || "egypt"}
                onValueChange={(v) => updateRule("payrollTaxPlugin", v)}
                disabled={!payrollEnabled}
              >
                <SelectTrigger
                  id="fr-payroll-tax-plugin"
                  aria-label={t("finRules.field.payrollTaxPlugin")}
                  className="h-12 rounded-xl border-line/60 bg-sunken/40 px-4 font-bold shadow-sm focus-visible:ring-accent/30"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYROLL_TAX_PLUGINS.map((plugin) => (
                    <SelectItem key={plugin} value={plugin}>
                      {t(`finRules.field.payrollTaxPlugin_${plugin}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] leading-relaxed text-content-secondary">
                {t("finRules.field.payrollTaxPluginHint")}
              </p>
            </div>
            {payrollEnabled && socialRangeInvalid && (
              <InlineNotice tone="warning" className="rounded-xl border-warning-line bg-warning-bg text-warning">
                {t("finRules.socialRangeInvalid")}
              </InlineNotice>
            )}
          </div>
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
        <BracketsEditor
          brackets={bracketList}
          disabled={!payrollEnabled}
          invalid={bracketsInvalid}
          onChange={(next) => updateRule("incomeTaxBrackets", next)}
          t={t}
        />
      </ContentPanel>
      </div>
    </div>
  );
}

function SectionSaveButton({
  sectionId,
  dirty,
  invalid = false,
  saving = false,
  savingNow = false,
  onSaveSection,
  t,
}: {
  sectionId: FinancialRuleSectionId;
  dirty: boolean;
  invalid?: boolean;
  /** Any save in flight: every section button is disabled. */
  saving?: boolean;
  /** This section's own save: only this button spins. */
  savingNow?: boolean;
  onSaveSection: (sectionId: FinancialRuleSectionId) => void;
  t: TranslateFn;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      loading={savingNow}
      disabled={!dirty || invalid || saving}
      onClick={() => onSaveSection(sectionId)}
      className="min-h-11 gap-1.5 px-3 text-[11px] font-black"
    >
      <Save size={13} aria-hidden="true" />
      {t("finRules.saveSection")}
    </Button>
  );
}
