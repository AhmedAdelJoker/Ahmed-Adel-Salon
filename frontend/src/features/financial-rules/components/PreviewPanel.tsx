import React, { useEffect, useRef, useState } from "react";
import { Calculator, CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ContentPanel } from "@/components/shared/PremiumUI";
import InlineNotice from "@/components/shared/InlineNotice";
import { cn } from "@/lib/core/utils";
import { PAYMENT_METHOD_ORDER, paymentLabels } from "@/features/financial-rules/constants";
import { sanitizeFinancialRules } from "@/features/financial-rules/schema";
import { useFinancialRulesPreview } from "@/features/financial-rules/hooks/useFinancialRulesQuery";
import { formatCurrency } from "@/features/financial-rules/utils/format";
import type { FinancialRules } from "@/features/financial-rules/types";

type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

/**
 * Live what-if simulation of the current DRAFT against one sample sale,
 * via POST /financial-rules/preview (the same merge+sanitize path a
 * real save takes). The owner sees VAT, caps and channel legality
 * before committing anything.
 */
export function PreviewPanel({
  draftRules,
  t,
}: {
  draftRules: FinancialRules;
  t: TranslateFn;
}) {
  const [subtotalText, setSubtotalText] = useState("1000");
  const [discountText, setDiscountText] = useState("0");
  const [method, setMethod] = useState(
    () => draftRules.defaultPaymentMethod || "cash",
  );
  const methodTouchedRef = useRef(false);
  // Follow the owner's default tender until the user picks explicitly.
  useEffect(() => {
    if (!methodTouchedRef.current) {
      setMethod(draftRules.defaultPaymentMethod || "cash");
    }
  }, [draftRules.defaultPaymentMethod]);
  const preview = useFinancialRulesPreview();
  const mutate = preview.mutate;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      mutate({
        policy: sanitizeFinancialRules(draftRules),
        subtotal: Number(subtotalText) || 0,
        discountAmount: Number(discountText) || 0,
        paymentMethod: method,
        role: "cashier",
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [draftRules, method, subtotalText, discountText, mutate]);

  const result = preview.data;

  return (
    <ContentPanel
      title={
        <span className="flex items-center gap-2">
          <Calculator size={16} className="text-accent" aria-hidden="true" />
          {t("finRules.previewTitle")}
        </span>
      }
      subtitle={t("finRules.previewSubtitle")}
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label
              htmlFor="fr-preview-subtotal"
              className="block text-xs font-bold text-content-secondary"
            >
              {t("finRules.previewSubtotal")}
            </label>
            <Input
              id="fr-preview-subtotal"
              type="number"
              min={0}
              dir="ltr"
              value={subtotalText}
              onChange={(e) => setSubtotalText(e.target.value)}
              className="h-11 rounded-xl border-line/60 bg-sunken/40 px-4 font-bold tabular-nums"
            />
          </div>
          <div className="space-y-2">
            <label
              htmlFor="fr-preview-discount"
              className="block text-xs font-bold text-content-secondary"
            >
              {t("finRules.previewDiscount")}
            </label>
            <Input
              id="fr-preview-discount"
              type="number"
              min={0}
              dir="ltr"
              value={discountText}
              onChange={(e) => setDiscountText(e.target.value)}
              className="h-11 rounded-xl border-line/60 bg-sunken/40 px-4 font-bold tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label={t("finRules.cash.channelsTitle")}>
          {PAYMENT_METHOD_ORDER.map((candidate) => {
            const selected = method === candidate;
            const channelEnabled = Boolean(
              draftRules.enabledPaymentMethods?.[candidate],
            );
            return (
              <button
                key={candidate}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  methodTouchedRef.current = true;
                  setMethod(candidate);
                }}
                className={cn(
                  "min-h-11 rounded-xl border px-4 py-2 text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                  selected
                    ? "border-accent bg-accent/5 text-accent shadow-sm"
                    : "border-line/50 bg-sunken/30 text-content-secondary hover:bg-sunken hover:text-content",
                  !channelEnabled && "opacity-55",
                )}
              >
                {t(paymentLabels[candidate])}
                {!channelEnabled && (
                  <span className="ms-1 text-[10px] font-bold text-danger">
                    ({t("finRules.previewChannelOff")})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div aria-live="polite">
          {preview.isPending && (
            <p className="text-xs font-bold text-content-secondary">
              {t("finRules.previewRunning")}
            </p>
          )}
          {preview.isError && (
            <InlineNotice tone="warning" className="rounded-xl">
              {t("finRules.previewFailed")}
            </InlineNotice>
          )}
          {result && !preview.isPending && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <PreviewFigure
                  label={t("finRules.previewTaxable")}
                  value={formatCurrency(result.taxable_amount)}
                />
                <PreviewFigure
                  label={t("finRules.previewTax")}
                  value={formatCurrency(result.tax_amount)}
                />
                <PreviewFigure
                  label={t("finRules.previewTotal")}
                  value={formatCurrency(result.final_total)}
                  highlight
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className={cn(
                    "gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-black",
                    result.discount_within_cap
                      ? "border-success-line bg-success-bg text-success-content"
                      : "border-danger-line bg-danger-bg text-danger",
                  )}
                >
                  {result.discount_within_cap ? (
                    <CheckCircle2 size={13} aria-hidden="true" />
                  ) : (
                    <XCircle size={13} aria-hidden="true" />
                  )}
                  {t("finRules.previewCap")}:{" "}
                  <span dir="ltr">{formatCurrency(result.discount_cap)}</span>
                  {result.discount_within_cap
                    ? ` · ${t("finRules.previewWithinCap")}`
                    : ` · ${t("finRules.previewOverCap")}`}
                </Badge>
                {result.discount_reason_required && (
                  <Badge variant="outline" className="rounded-lg border-warning-line bg-warning-bg px-2.5 py-1 text-[11px] font-black text-warning">
                    {t("finRules.previewReasonRequired")}
                  </Badge>
                )}
                {result.manager_approval_required && (
                  <Badge variant="outline" className="rounded-lg border-warning-line bg-warning-bg px-2.5 py-1 text-[11px] font-black text-warning">
                    {t("finRules.previewApprovalRequired")}
                  </Badge>
                )}
                <Badge
                  variant="outline"
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-[11px] font-black",
                    result.payment_method_enabled
                      ? "border-success-line bg-success-bg text-success-content"
                      : "border-danger-line bg-danger-bg text-danger",
                  )}
                >
                  {result.payment_method_enabled
                    ? t("finRules.previewChannelOn")
                    : t("finRules.previewChannelOff")}
                </Badge>
              </div>
            </div>
          )}
        </div>
      </div>
    </ContentPanel>
  );
}

function PreviewFigure({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-4",
        highlight
          ? "border-accent/25 bg-accent/5"
          : "border-line/60 bg-sunken/40",
      )}
    >
      <p className="text-[11px] font-bold text-content-secondary">{label}</p>
      <p
        className={cn(
          "mt-1 text-lg font-black tabular-nums",
          highlight ? "text-accent" : "text-content",
        )}
        dir="ltr"
      >
        {value}
      </p>
    </div>
  );
}
