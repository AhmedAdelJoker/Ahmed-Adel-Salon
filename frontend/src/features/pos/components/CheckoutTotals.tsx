import { Button } from "@/components/ui/button";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency } from "@/lib/core/utils";
import { currencyLabel } from "@/lib/core/currency";
import type { Dispatch, SetStateAction } from "react";
import type { DiscountAllowance } from "@/features/pos/utils";
import type { PaymentMethod, SplitLine, SplitMethod } from "@/features/pos/types";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Banknote,
  CreditCard,
  Landmark,
  Plus,
  RefreshCw,
  Star,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** One entry per instrument the invoice endpoint accepts in a split —
 * the id doubles as the payload's `payment_method` value. Labels live in the
 * `pos` namespace (`payments.*`), keyed by this id. */
const SPLIT_METHODS: Array<{
  id: SplitMethod;
  icon: LucideIcon;
}> = [
  { id: "cash", icon: Banknote },
  { id: "card", icon: CreditCard },
  { id: "wallet", icon: Wallet },
  { id: "bank_transfer", icon: Landmark },
];

export interface CheckoutTotalsProps {
  subtotal: number;
  discount: number;
  setDiscount: Dispatch<SetStateAction<number>>;
  discountReason: string;
  setDiscountReason: Dispatch<SetStateAction<string>>;
  /** The discount a cashier may apply without a manager's approval. */
  discountAllowance?: DiscountAllowance;
  loyaltyDiscount: number;
  pointsToRedeem?: number;
  setPointsToRedeem?: Dispatch<SetStateAction<number>>;
  redemptionDiscount?: number;
  availableLoyaltyPoints?: number;
  maxRedeemablePoints?: number;
  redemptionRate?: number;
  taxRate: number;
  taxAmount: number;
  /** Service charge line (owner rule); omitted/0 hides the row. */
  serviceCharge?: number;
  finalTotal: number;
  paymentMethod: PaymentMethod;
  setPaymentMethod: Dispatch<SetStateAction<PaymentMethod>>;
  isSplitPayment: boolean;
  setIsSplitPayment: Dispatch<SetStateAction<boolean>>;
  splitLines: SplitLine[];
  setSplitLines: Dispatch<SetStateAction<SplitLine[]>>;
  isReady: boolean;
  isSubmitting: boolean;
  onCheckout: () => void;
}

/**
 * The money block: totals, payment instrument, split rows and the one primary
 * action on the whole screen.
 *
 * Colour is used as meaning, not decoration: the total and the checkout action
 * share the accent, the loyalty line is the only green, and the payment
 * instruments stay neutral until one is selected. The five differently
 * coloured payment buttons the till used to show competed with the total for
 * attention and made the CTA look like one option among many.
 */
const CheckoutTotalsInner = ({
  subtotal,
  discount,
  setDiscount,
  discountReason,
  setDiscountReason,
  discountAllowance,
  loyaltyDiscount,
  pointsToRedeem = 0,
  setPointsToRedeem,
  redemptionDiscount = 0,
  availableLoyaltyPoints = 0,
  maxRedeemablePoints = 0,
  redemptionRate = 0,
  taxRate,
  taxAmount,
  serviceCharge = 0,
  finalTotal,
  paymentMethod,
  setPaymentMethod,
  isSplitPayment,
  setIsSplitPayment,
  splitLines,
  setSplitLines,
  isReady,
  isSubmitting,
  onCheckout,
}: CheckoutTotalsProps) => {
  const { t } = useTranslation("pos");
  const [cashReceived, setCashReceived] = useState<string>("");
  // Keep the manual discount inside sane bounds: never negative and never
  // larger than the subtotal (the server rejects both).
  const handleDiscountChange = (raw: string) => {
    const value = Number(raw);
    setDiscount(
      Number.isFinite(value) && raw !== ""
        ? Math.max(0, Math.min(subtotal, value))
        : 0,
    );
  };

  // Split math (computed during render so every row edit reflects instantly):
  // paid = Σ row amounts, remaining = what's still uncovered.
  const splitPaid = splitLines.reduce(
    (sum, line) => sum + Number(line.amount || 0),
    0,
  );
  const splitRemaining = finalTotal - splitPaid;
  const usedSplitMethods = splitLines.map((line) => line.method);
  const availableSplitMethods = SPLIT_METHODS.filter(
    (method) => !usedSplitMethods.includes(method.id),
  );
  const updateSplitLine = (index: number, patch: Partial<SplitLine>) => {
    setSplitLines((lines) =>
      lines.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );
  };
  /** Push (or pull back) the uncovered remainder onto the last row so the
   * sum lands exactly on the invoice total with one tap. */
  const settleSplitRemaining = () => {
    if (Math.abs(splitRemaining) < 0.01 || splitLines.length === 0) return;
    setSplitLines((lines) =>
      lines.map((line, i) =>
        i === lines.length - 1
          ? {
              ...line,
              amount: Math.max(
                0,
                Number(line.amount || 0) + splitRemaining,
              ).toFixed(2),
            }
          : line,
      ),
    );
  };

  /** Payment-method display label, keyed by the lowercase method id. */
  const methodLabel = (id: string) => t(`payments.${id}`);

  return (
    <div className="sticky bottom-0 z-20 shrink-0 space-y-3 border-t border-line/60 bg-raised p-3 sm:p-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-label-sm font-bold text-content-secondary">
          <span>{t("totals.subtotal")}</span>
          <span className="font-black tabular-nums text-content">
            {formatCurrency(subtotal)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="pos-discount"
            className="text-label-sm font-bold text-content-secondary"
          >
            {t("totals.discount")}
          </label>
          <div className="flex items-center gap-1 rounded-lg border border-line/60 bg-sunken/50 px-2 py-0.5 focus-within:border-accent/50">
            <input
              id="pos-discount"
              type="number"
              min="0"
              inputMode="decimal"
              value={discount}
              onChange={(event) => handleDiscountChange(event.target.value)}
              aria-label={t("totals.discount_amount")}
              className="h-8 w-14 bg-transparent text-end text-xs font-black tabular-nums text-content outline-none touch-target"
            />
            <span className="text-[11px] font-black text-content-secondary">
              {currencyLabel()}
            </span>
          </div>
        </div>

        {Number(discount) > 0 && (
          <label className="block space-y-1">
            <span className="text-label-sm font-bold text-content-secondary">
              {t("totals.discount_reason")}
            </span>
            <input
              type="text"
              value={discountReason}
              onChange={(event) => setDiscountReason(event.target.value)}
              placeholder={t("totals.discount_reason_placeholder")}
              aria-label={t("totals.discount_reason")}
              className="h-9 w-full rounded-lg border border-line/60 bg-sunken/50 px-3 text-xs font-semibold text-content outline-none focus:border-accent/50 touch-target"
            />
          </label>
        )}

        {discountAllowance && Number(discount) > discountAllowance.allowed && (
          <p className="text-label-sm font-bold leading-relaxed text-warning">
            {t("totals.over_limit", { label: discountAllowance.label })}
          </p>
        )}

        {Number(loyaltyDiscount) > 0 && (
          <div className="flex items-center justify-between text-success">
            <span className="flex items-center gap-1 text-label-sm font-black">
              <Star size={13} className="fill-success" aria-hidden="true" />
              {t("totals.loyalty")}
            </span>
            <span className="text-xs font-black tabular-nums">
              -{formatCurrency(loyaltyDiscount)}
            </span>
          </div>
        )}

        {availableLoyaltyPoints > 0 && redemptionRate > 0 && setPointsToRedeem && (
          <div className="space-y-1.5 rounded-lg border border-line/60 bg-sunken/30 p-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="pos-redeem-points" className="text-label-sm font-bold text-content-secondary">
                {t("totals.redeem_points")}
              </label>
              <span className="text-label-sm font-bold tabular-nums text-content-secondary">
                {t("totals.available_points", { count: Number(availableLoyaltyPoints) })}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="pos-redeem-points"
                type="number"
                min="0"
                max={maxRedeemablePoints}
                step="1"
                inputMode="numeric"
                value={pointsToRedeem || ""}
                onChange={(e) => {
                  const raw = Number(e.target.value);
                  const next = Number.isFinite(raw) ? Math.max(0, Math.min(maxRedeemablePoints, raw)) : 0;
                  setPointsToRedeem(next);
                }}
                aria-label={t("totals.redeem_points")}
                className="h-8 w-24 rounded-md border border-line/60 bg-raised px-2 text-end text-xs font-black tabular-nums text-content outline-none focus:border-accent/50"
              />
              <button
                type="button"
                className="h-8 rounded-md border border-line/60 px-2 text-label-sm font-black text-content-secondary hover:border-accent/40 hover:text-accent"
                onClick={() => setPointsToRedeem(Number(maxRedeemablePoints.toFixed(2)))}
              >
                {t("totals.redeem_max")}
              </button>
              {Number(redemptionDiscount) > 0 && (
                <span className="ms-auto text-xs font-black tabular-nums text-success">
                  -{formatCurrency(redemptionDiscount)}
                </span>
              )}
            </div>
          </div>
        )}

        {taxRate > 0 && (
          <div className="flex items-center justify-between text-content-secondary">
            <span className="text-label-sm font-black">
              {t("totals.tax", {
                rate: taxRate > 1 ? taxRate : (taxRate * 100).toFixed(0),
              })}
            </span>
            <span className="text-xs font-black tabular-nums">
              +{formatCurrency(taxAmount)}
            </span>
          </div>
        )}

        {serviceCharge > 0 && (
          <div className="flex items-center justify-between text-content-secondary">
            <span className="text-label-sm font-black">{t("totals.service_charge")}</span>
            <span className="text-xs font-black tabular-nums">
              +{formatCurrency(serviceCharge)}
            </span>
          </div>
        )}

        <div className="flex items-baseline justify-between border-t border-line/50 pt-2">
          <span className="text-label-sm font-black text-content-secondary">
            {t("totals.total")}
          </span>
          <span className="text-2xl font-black tabular-nums tracking-tight text-accent">
            {formatCurrency(finalTotal)}
          </span>
        </div>
      </div>

      {/* Cash received + change (cash only) */}
      {!isSplitPayment && paymentMethod === "cash" && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label
              htmlFor="pos-cash-received"
              className="text-label-sm font-bold text-content-secondary"
            >
              {t("totals.cash_received")}
            </label>
            <input
              id="pos-cash-received"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={cashReceived}
              onChange={(event) => setCashReceived(event.target.value)}
              aria-label={t("totals.cash_received")}
              className="h-10 w-full rounded-lg border border-line/60 bg-background px-2 text-xs font-black tabular-nums text-content outline-none focus:border-accent/50 touch-target"
            />
          </div>
          <div className="space-y-1">
            <span className="text-label-sm font-bold text-content-secondary">
              {t("totals.change")}
            </span>
            <div
              className={cn(
                "flex h-10 w-full items-center rounded-lg border px-2 text-xs font-black tabular-nums",
                cashReceived && Number(cashReceived) >= finalTotal
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-line/60 bg-sunken/40 text-content-secondary",
              )}
            >
              {cashReceived
                ? formatCurrency(Math.max(0, Number(cashReceived) - finalTotal))
                : "—"}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="grid grid-cols-5 gap-1">
          {(
            [
              { id: "cash", icon: Banknote },
              { id: "card", icon: CreditCard },
              { id: "wallet", icon: Wallet },
              { id: "bank_transfer", icon: Landmark },
              { id: "split", icon: Activity },
            ] as Array<{ id: PaymentMethod | "split"; icon: LucideIcon }>
          ).map((method) => {
            const isActive =
              method.id === "split"
                ? isSplitPayment
                : !isSplitPayment && paymentMethod === method.id;
            return (
              <button
                key={method.id}
                type="button"
                aria-pressed={isActive}
                aria-label={methodLabel(method.id)}
                onClick={() => {
                  if (method.id === "split") {
                    setIsSplitPayment(!isSplitPayment);
                    if (!isSplitPayment) {
                      // Seed one row: the whole total sits on cash until the
                      // cashier splits it further.
                      setSplitLines([
                        { method: "cash", amount: finalTotal.toFixed(2) },
                      ]);
                    }
                  } else {
                    setIsSplitPayment(false);
                    setPaymentMethod(method.id);
                  }
                }}
                className={cn(
                  "flex h-11 flex-col items-center justify-center gap-0.5 rounded-lg border transition-colors touch-target",
                  isActive
                    ? "border-accent bg-accent text-primary-foreground shadow-sm"
                    : "border-line/60 bg-sunken/30 text-content-secondary hover:border-accent/40 hover:text-accent",
                )}
              >
                <method.icon size={14} aria-hidden="true" />
                <span className="text-[11px] font-black">
                  {methodLabel(method.id)}
                </span>
              </button>
            );
          })}
        </div>

        {isSplitPayment && (
          <div className="space-y-2 rounded-xl border border-line/60 bg-sunken/25 p-2.5">
            {splitLines.map((line, index) => {
              const meta = SPLIT_METHODS.find(
                (method) => method.id === line.method,
              );
              // The dropdown lists the row's own method plus whatever isn't
              // claimed by another row — two rows can't fight over one
              // instrument, which would read like a double charge.
              const options = SPLIT_METHODS.filter(
                (method) =>
                  method.id === line.method ||
                  !usedSplitMethods.includes(method.id),
              );
              return (
                <div key={index} className="flex items-center gap-1.5">
                  <Select
                    value={line.method}
                    onValueChange={(value) =>
                      updateSplitLine(index, {
                        method: value as SplitMethod,
                      })
                    }
                  >
                    <SelectTrigger
                      aria-label={t("split.method", { n: index + 1 })}
                      className="h-9 w-[6.5rem] shrink-0 rounded-lg border-line/60 bg-raised px-2 text-[11px] font-black"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map((method) => (
                        <SelectItem key={method.id} value={method.id}>
                          {methodLabel(method.id)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="relative min-w-0 flex-1">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      className="h-9 w-full rounded-lg border border-line/60 bg-raised pe-2 ps-7 text-xs font-black tabular-nums text-content outline-none focus:border-accent/50 touch-target"
                      value={line.amount}
                      onChange={(event) =>
                        updateSplitLine(index, {
                          amount: event.target.value,
                        })
                      }
                      aria-label={t("split.amount", {
                        label: meta ? methodLabel(meta.id) : "",
                      })}
                    />
                    <span className="absolute start-2 top-1/2 -translate-y-1/2 text-[11px] font-black text-content-secondary">
                      {currencyLabel()}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={t("split.remove", {
                      label: meta ? methodLabel(meta.id) : "",
                    })}
                    onClick={() =>
                      setSplitLines((lines) =>
                        lines.filter((_, i) => i !== index),
                      )
                    }
                    disabled={splitLines.length === 1}
                    className="flex h-9 w-7 shrink-0 items-center justify-center rounded-lg text-content-secondary transition-colors hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-30 touch-target"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              );
            })}

            {availableSplitMethods.length > 0 && (
              <button
                type="button"
                aria-label={t("split.add_method")}
                onClick={() =>
                  setSplitLines((lines) => [
                    ...lines,
                    { method: availableSplitMethods[0].id, amount: "0.00" },
                  ])
                }
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line/70 text-[11px] font-black text-content-secondary transition-colors hover:border-accent/40 hover:text-accent touch-target"
              >
                <Plus size={12} aria-hidden="true" /> {t("split.add_method")}
              </button>
            )}

            <div className="flex items-center justify-between border-t border-line/40 pt-1.5">
              <div className="text-label-sm font-bold text-content-secondary">
                {t("split.remaining")}:{" "}
                <span
                  className={cn(
                    "font-black tabular-nums",
                    Math.abs(splitRemaining) < 0.01
                      ? "text-success"
                      : splitRemaining > 0
                        ? "text-danger"
                        : "text-warning",
                  )}
                >
                  {Math.abs(splitRemaining) < 0.01
                    ? t("split.balanced")
                    : formatCurrency(Math.abs(splitRemaining))}
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-label-sm font-black text-accent hover:bg-accent/10 touch-target"
                onClick={settleSplitRemaining}
                disabled={Math.abs(splitRemaining) < 0.01}
              >
                {splitRemaining > 0 ? t("split.cover") : t("split.deduct")}
              </Button>
            </div>
          </div>
        )}
      </div>

      <Button
        size="lg"
        data-pos-checkout="true"
        className={cn(
          "group h-14 w-full rounded-xl text-base font-black shadow-lg transition-all",
          isReady
            ? "bg-accent text-primary-foreground shadow-accent/20 hover:bg-accent-strong"
            : "cursor-not-allowed bg-sunken text-content-secondary shadow-none",
        )}
        disabled={!isReady || isSubmitting}
        onClick={onCheckout}
      >
        <span className="flex items-center justify-center gap-2">
          {isSubmitting ? (
            <RefreshCw className="animate-spin" size={19} aria-hidden="true" />
          ) : (
            <>
              <Zap size={18} fill="currentColor" aria-hidden="true" />
              <span>{t("checkout.confirm")}</span>
            </>
          )}
        </span>
      </Button>
    </div>
  );
};

export const CheckoutTotals = memo(CheckoutTotalsInner);

export default CheckoutTotals;
