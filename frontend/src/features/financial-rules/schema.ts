import {
  BOOLEAN_RULE_KEYS,
  DEFAULT_FINANCIAL_RULES,
  SENSITIVE_RULE_KEYS,
} from "./constants";
import type {
  AnyRecord,
  EnabledPaymentMethods,
  FinancialRules,
  IncomeTaxBracket,
} from "./types";

/**
 * Pure rules logic: sanitization (the client mirror of the backend
 * sanitize_financial_rules), sensitive-change detection, diffing and
 * bracket validation. No React, no I/O — unit-tested in schema.test.ts.
 */

export function toBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(normalized)) return true;
    if (["false", "0", "no", "off", ""].includes(normalized)) return false;
  }
  return fallback;
}

function clampPercent(value: unknown, fallback: number): number {
  return Math.min(100, Math.max(0, Number(value ?? fallback) || 0));
}

function clampNonNegative(value: unknown, fallback: number): number {
  return Math.max(0, Number(value ?? fallback) || 0);
}

/**
 * First-of-month ISO date for the payroll effective-from gate, or null
 * when unset/invalid. Mirrors the backend normalization exactly.
 */
export function normalizePayrollEffectiveFrom(
  value: unknown,
): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = match[3] ? Number(match[3]) : 1;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return `${match[1]}-${match[2]}-01`;
}

/** Registered statutory engines (mirrors backend payroll_plugins registry). */
export const PAYROLL_TAX_PLUGINS = ["generic", "egypt", "saudi_gosi"] as const;
export type PayrollTaxPlugin = (typeof PAYROLL_TAX_PLUGINS)[number];

export function normalizePayrollTaxPlugin(value: unknown): string {
  const name = typeof value === "string" ? value.trim().toLowerCase() : "";
  return (PAYROLL_TAX_PLUGINS as readonly string[]).includes(name)
    ? name
    : DEFAULT_FINANCIAL_RULES.payrollTaxPlugin;
}

export function sanitizeFinancialRules(input: unknown = {}): FinancialRules {
  const source: AnyRecord =
    input && typeof input === "object" ? (input as AnyRecord) : {};
  const merged: AnyRecord = { ...DEFAULT_FINANCIAL_RULES, ...source };
  const defaults = DEFAULT_FINANCIAL_RULES as unknown as AnyRecord;

  const coercedBooleans = Object.fromEntries(
    BOOLEAN_RULE_KEYS.map((key) => [
      key,
      toBool(merged[key], defaults[key] as boolean),
    ]),
  ) as unknown as Pick<
    FinancialRules,
    (typeof BOOLEAN_RULE_KEYS)[number]
  >;

  const methods = {
    ...(DEFAULT_FINANCIAL_RULES.enabledPaymentMethods as AnyRecord),
    ...((merged.enabledPaymentMethods as AnyRecord) || {}),
  };
  const enabledPaymentMethods = Object.fromEntries(
    Object.entries(methods).map(([key, value]) => [
      key,
      toBool(
        value,
        (DEFAULT_FINANCIAL_RULES.enabledPaymentMethods as AnyRecord)[key] ??
          false,
      ),
    ]),
  ) as unknown as EnabledPaymentMethods;

  // A tender policy must be coherent no matter how it arrived (load,
  // restore, API): never an all-off set, never a default on a disabled
  // channel.
  const enabledRecord = enabledPaymentMethods as unknown as AnyRecord;
  if (!Object.values(enabledRecord).some(Boolean)) {
    enabledRecord.cash = true;
  }
  const requestedDefault = String(merged.defaultPaymentMethod ?? "cash");
  const defaultPaymentMethod = enabledRecord[requestedDefault]
    ? requestedDefault
    : (Object.keys(enabledRecord).find((key) => enabledRecord[key]) ?? "cash");

  return {
    ...merged,
    ...coercedBooleans,
    taxRate: clampPercent(merged.taxRate, DEFAULT_FINANCIAL_RULES.taxRate),
    cashierDiscountLimit: clampPercent(
      merged.cashierDiscountLimit,
      DEFAULT_FINANCIAL_RULES.cashierDiscountLimit,
    ),
    maxCashDiscrepancyWithoutNote: clampNonNegative(
      merged.maxCashDiscrepancyWithoutNote,
      DEFAULT_FINANCIAL_RULES.maxCashDiscrepancyWithoutNote,
    ),
    maxInvoiceWithoutApproval: clampNonNegative(
      merged.maxInvoiceWithoutApproval,
      DEFAULT_FINANCIAL_RULES.maxInvoiceWithoutApproval,
    ),
    autoLockShiftHours: clampNonNegative(
      merged.autoLockShiftHours,
      DEFAULT_FINANCIAL_RULES.autoLockShiftHours,
    ),
    shiftAutoCloseGracePeriod: clampNonNegative(
      merged.shiftAutoCloseGracePeriod,
      DEFAULT_FINANCIAL_RULES.shiftAutoCloseGracePeriod,
    ),
    shiftCloseWarningMinutes: clampNonNegative(
      merged.shiftCloseWarningMinutes,
      DEFAULT_FINANCIAL_RULES.shiftCloseWarningMinutes,
    ),
    socialInsuranceEmployeeRate: clampPercent(
      merged.socialInsuranceEmployeeRate,
      DEFAULT_FINANCIAL_RULES.socialInsuranceEmployeeRate,
    ),
    socialInsuranceMonthlyCap: clampNonNegative(
      merged.socialInsuranceMonthlyCap,
      DEFAULT_FINANCIAL_RULES.socialInsuranceMonthlyCap,
    ),
    serviceChargeRate: clampPercent(
      merged.serviceChargeRate,
      DEFAULT_FINANCIAL_RULES.serviceChargeRate,
    ),
    incomeTaxBrackets:
      Array.isArray(merged.incomeTaxBrackets) && merged.incomeTaxBrackets.length
        ? (merged.incomeTaxBrackets as IncomeTaxBracket[])
        : DEFAULT_FINANCIAL_RULES.incomeTaxBrackets,
    socialInsuranceMonthlyMin: clampNonNegative(
      merged.socialInsuranceMonthlyMin,
      DEFAULT_FINANCIAL_RULES.socialInsuranceMonthlyMin,
    ),
    incomeTaxAnnualExemption: clampNonNegative(
      merged.incomeTaxAnnualExemption,
      DEFAULT_FINANCIAL_RULES.incomeTaxAnnualExemption,
    ),
    payrollTaxPlugin: normalizePayrollTaxPlugin(merged.payrollTaxPlugin),
    payrollEffectiveFrom: normalizePayrollEffectiveFrom(
      merged.payrollEffectiveFrom,
    ),
    defaultPaymentMethod,
    enabledPaymentMethods,
  } as FinancialRules;
}

/** Top-level keys whose JSON representation differs between two documents. */
export function diffRuleKeys(a: AnyRecord, b: AnyRecord): string[] {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].filter(
    (key) => JSON.stringify(a?.[key]) !== JSON.stringify(b?.[key]),
  );
}

export function sensitiveRulesChanged(
  draft: AnyRecord,
  saved: AnyRecord,
  keys: readonly string[] = SENSITIVE_RULE_KEYS,
): boolean {
  return keys.some(
    (key) => JSON.stringify(draft[key]) !== JSON.stringify(saved[key]),
  );
}

/**
 * True when the bracket ladder is incoherent: rates out of 0–100,
 * thresholds not strictly increasing, or more than one / misplaced
 * open-ended bracket. Saves are blocked on this (validateRulesForSave)
 * so the backend's sort-and-repair never changes values the owner did
 * not see.
 */
export function bracketsAreInvalid(brackets: IncomeTaxBracket[]): boolean {
  let invalid = false;
  let prevUpTo = 0;
  let openEndedCount = 0;
  brackets.forEach((bracket, index) => {
    if (bracket.rate < 0 || bracket.rate > 100) invalid = true;
    if (bracket.upTo === null) {
      openEndedCount += 1;
      if (index !== brackets.length - 1) invalid = true;
    } else {
      if (bracket.upTo <= prevUpTo) invalid = true;
      prevUpTo = bracket.upTo;
    }
  });
  if (openEndedCount > 1) invalid = true;
  return invalid;
}

/**
 * Save-blocking coherence checks, returned as i18n keys. Scoped saves only
 * validate their own slice (plus the all-channels-off rule on full saves),
 * so an invalid payroll ladder never blocks an inventory section save.
 */
export function validateRulesForSave(
  rules: FinancialRules,
  keys?: readonly string[],
): string[] {
  const errors: string[] = [];
  const relevant = (key: string) => !keys || keys.includes(key);
  // Payroll inputs are disabled while the engine is off, so an invalid
  // ladder stored earlier must never block unrelated saves the owner
  // cannot repair without enabling a sensitive engine first.
  const payrollRelevant =
    Boolean(rules.payrollTaxEnabled) &&
    (relevant("incomeTaxBrackets") ||
      relevant("socialInsuranceMonthlyMin") ||
      relevant("socialInsuranceMonthlyCap"));
  if (
    payrollRelevant &&
    relevant("incomeTaxBrackets") &&
    bracketsAreInvalid(rules.incomeTaxBrackets || [])
  ) {
    errors.push("finRules.bracketsInvalid");
  }
  const socialCap = Number(rules.socialInsuranceMonthlyCap || 0);
  if (
    payrollRelevant &&
    (relevant("socialInsuranceMonthlyMin") ||
      relevant("socialInsuranceMonthlyCap")) &&
    // Cap 0 is documented as "no cap", so it can never be below the min.
    socialCap > 0 &&
    Number(rules.socialInsuranceMonthlyMin || 0) > socialCap
  ) {
    errors.push("finRules.socialRangeInvalid");
  }
  if (
    !keys &&
    Object.values(rules.enabledPaymentMethods || {}).every((v) => !v)
  ) {
    errors.push("finRules.allChannelsDisabled");
  }
  return errors;
}

/**
 * Stable machine code from a structured API error: the axios interceptor
 * lifts detail.code onto error.code, and the raw detail is the fallback.
 */
export function errorCodeOf(error: unknown): string | undefined {
  const err = error as {
    code?: unknown;
    response?: { data?: { detail?: { code?: unknown } | string } };
  };
  const fromDetail = err?.response?.data?.detail;
  if (
    fromDetail &&
    typeof fromDetail === "object" &&
    typeof fromDetail.code === "string"
  ) {
    return fromDetail.code;
  }
  return typeof err?.code === "string" ? err.code : undefined;
}

/** Normalize the several list envelopes the API returns into a flat array. */
export function asArray(response: unknown): AnyRecord[] {
  const data = (response as { data?: unknown } | null)?.data ?? response;
  if (Array.isArray(data)) return data as AnyRecord[];
  if (Array.isArray((data as AnyRecord)?.items))
    return (data as AnyRecord).items as AnyRecord[];
  if (Array.isArray((data as AnyRecord)?.data))
    return (data as AnyRecord).data as AnyRecord[];
  return [];
}

export interface CapturedSuccess<T = unknown> {
  ok: true;
  response: T;
}

export interface CapturedFailure {
  ok: false;
  error: { response?: { status?: number; data?: unknown } };
}

/** Await a request without throwing: one failed leg must not blank the page. */
export async function captureRequest<T>(
  request: Promise<T>,
): Promise<CapturedSuccess<T> | CapturedFailure> {
  try {
    const response = await request;
    return { ok: true, response };
  } catch (error) {
    return {
      ok: false,
      error: error as CapturedFailure["error"],
    };
  }
}
