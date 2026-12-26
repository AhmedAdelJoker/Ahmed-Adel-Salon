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
/** List punctuation follows the reading direction, not the locale file. */
function listSeparators(): { semi: string; comma: string } {
  try {
    return document.documentElement.dir === "rtl"
      ? { semi: "؛ ", comma: "، " }
      : { semi: "; ", comma: ", " };
  } catch {
    return { semi: "; ", comma: ", " };
  }
}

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
  const { semi, comma } = listSeparators();
  if (Array.isArray(value)) {
    if (key === "incomeTaxBrackets") {
      const parts = (value as IncomeTaxBracket[]).map(
        (b) =>
          `${b.upTo === null ? t("finRules.brackets.openEnded") : b.upTo}: ${b.rate}%`,
      );
      return parts.length ? parts.join(semi) : "—";
    }
    return value.map((v) => formatRuleValue(v, key, t)).join(comma);
  }
  if (typeof value === "object") {
    if (key === "enabledPaymentMethods") {
      const enabled = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v)
        .map(([k]) => t(paymentLabels[k] || k));
      return enabled.length ? enabled.join(comma) : "—";
    }
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    // Enum-valued rules read as their UI labels, not raw identifiers.
    if (key === "defaultPaymentMethod" && paymentLabels[value]) {
      return t(paymentLabels[value]);
    }
    if (key === "payrollTaxPlugin") {
      return t(`finRules.field.payrollTaxPlugin_${value}`, {
        defaultValue: value,
      });
    }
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
