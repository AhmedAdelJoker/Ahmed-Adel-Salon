import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";

import api from "@/services/api";
import { formatCurrency, formatMoneyExact } from "@/lib/core/utils";

/**
 * Payroll display currency (multi-currency presentation layer).
 *
 * Stored amounts are always EGP — the salon's functional currency — and
 * never rewritten. A viewer may present them in another currency using the
 * owner-maintained EGP-per-unit rates from the financial rules; conversion
 * happens only at format time, so a rate change can never rewrite history.
 *
 * The selected display currency is a per-browser preference (like density),
 * shared across payroll surfaces through a tiny external store.
 */

export const PAYROLL_DISPLAY_CURRENCIES = ["EGP", "USD", "EUR", "SAR", "KWD", "AED"] as const;
export type PayrollDisplayCurrency = (typeof PAYROLL_DISPLAY_CURRENCIES)[number];

/** Fallback EGP-per-unit rates when the rules endpoint is unreachable. */
export const DEFAULT_PAYROLL_EXCHANGE_RATES: Record<string, number> = {
  USD: 50.5,
  EUR: 54.8,
  SAR: 13.45,
  KWD: 164.2,
  AED: 13.75,
};

const STORAGE_KEY = "payroll.displayCurrency";
const listeners = new Set<() => void>();

function readStoredCurrency(): PayrollDisplayCurrency {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return (PAYROLL_DISPLAY_CURRENCIES as readonly string[]).includes(raw || "")
      ? (raw as PayrollDisplayCurrency)
      : "EGP";
  } catch {
    return "EGP";
  }
}

let currentCurrency: PayrollDisplayCurrency = readStoredCurrency();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setDisplayCurrency(code: PayrollDisplayCurrency) {
  currentCurrency = code;
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    // Storage unavailable: the choice still applies for this session.
  }
  for (const listener of listeners) listener();
}

/** Converts an EGP amount into the display currency (rate = EGP per unit). */
export function convertPayrollAmount(
  amountEgp: unknown,
  currency: string,
  rates: Record<string, number>,
): number {
  const amount = Number(amountEgp) || 0;
  if (currency === "EGP") return amount;
  const rate = Number(rates[currency]);
  if (!Number.isFinite(rate) || rate <= 0) return amount;
  return amount / rate;
}

/** Formats an EGP amount in the display currency (exact cents when converted). */
export function formatPayrollMoney(
  amountEgp: unknown,
  currency: string,
  rates: Record<string, number>,
): string {
  const converted = convertPayrollAmount(amountEgp, currency, rates);
  return currency === "EGP"
    ? formatCurrency(converted, "EGP")
    : formatMoneyExact(converted, currency);
}

export function usePayrollMoney() {
  const currency = useSyncExternalStore(subscribe, () => currentCurrency, () => "EGP" as PayrollDisplayCurrency);

  const ratesQuery = useQuery({
    queryKey: ["payroll-exchange-rates"],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<Record<string, number>> => {
      const rates = { ...DEFAULT_PAYROLL_EXCHANGE_RATES };
      const merge = (raw: unknown) => {
        if (!raw || typeof raw !== "object") return;
        for (const [code, value] of Object.entries(raw as Record<string, unknown>)) {
          const rate = Number(value);
          if (Number.isFinite(rate) && rate > 0) rates[String(code).toUpperCase()] = rate;
        }
      };
      // Live reference rates first (any staff): keeps untouched currencies current.
      try {
        const live = await api.get("/payroll/exchange-rates");
        merge(live.data?.rates);
      } catch {
        // Offline/backend hiccup: static defaults remain.
      }
      // Owner-maintained policy rates win over the live reference.
      try {
        const res = await api.get("/financial-rules");
        merge(res.data?.exchangeRates ?? res.data?.exchange_rates);
      } catch {
        // Roles without financial-rules access (e.g. accountant) keep live rates.
      }
      return rates;
    },
  });

  const rates = ratesQuery.data ?? DEFAULT_PAYROLL_EXCHANGE_RATES;

  return {
    currency,
    currencies: PAYROLL_DISPLAY_CURRENCIES,
    setCurrency: setDisplayCurrency,
    rates,
    convert: (amountEgp: unknown) => convertPayrollAmount(amountEgp, currency, rates),
    format: (amountEgp: unknown) => formatPayrollMoney(amountEgp, currency, rates),
  };
}
