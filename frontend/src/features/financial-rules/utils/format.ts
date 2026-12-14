import { formatCurrency as formatCurrencyShared } from "@/lib/core/utils";
import { salonDayKey } from "@/lib/format/salonTime";
import { paymentLabels } from "@/features/financial-rules/constants";
import type { IncomeTaxBracket, TranslateFn } from "@/features/financial-rules/types";

export function formatCurrency(value: number): string {
  return formatCurrencyShared(value);
}

export function formatDate(
  value: string | null | undefined,
  locale = "ar",
): string {
  if (!value) return "---";
  try {
    return new Date(value).toLocaleString(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(value);
  }
}

/** The salon day, not the UTC day (see salonDayKey notes). */
export function todayKey(): string {
  return salonDayKey(new Date());
}

/**
 * Human-readable rendering of one rule value for review dialogs and the
 * history diff: brackets become a ladder, payment methods become their
 * enabled names, booleans become on/off. Falls back to JSON for keys we
 * do not know yet.
 */
export function formatRuleValue(
  value: unknown,
  key: string,
  t: TranslateFn,
): string {
  if (value === null || value === undefined) {
    return key === "incomeTaxBrackets" ? t("finRules.brackets.openEnded") : "—";
  }
  if (typeof value === "boolean") {
    return value ? t("finRules.protection.on") : t("finRules.protection.off");
  }
  if (Array.isArray(value)) {
    if (key === "incomeTaxBrackets") {
      const parts = (value as IncomeTaxBracket[]).map(
        (b) =>
          `${b.upTo === null ? t("finRules.brackets.openEnded") : b.upTo}: ${b.rate}%`,
      );
      return parts.length ? parts.join("؛ ") : "—";
    }
    return value.map((v) => formatRuleValue(v, key, t)).join("، ");
  }
  if (typeof value === "object") {
    if (key === "enabledPaymentMethods") {
      const enabled = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v)
        .map(([k]) => t(paymentLabels[k] || k));
      return enabled.length ? enabled.join("، ") : "—";
    }
    return JSON.stringify(value);
  }
  return String(value);
}

/** Reading-direction arrow for before → after pairs. */
export function diffArrow(): string {
  try {
    return document.documentElement.dir === "rtl" ? "←" : "→";
  } catch {
    return "→";
  }
}
