import type { PresetId } from "@/features/financial-reports/constants";
import { presetRange } from "@/features/financial-reports/hooks/financialRange";
import { createRangeUrlCodec } from "@/lib/reporting/urlState";
import type { ReportRange } from "@/lib/reporting/range";

/**
 * URL state of the financial reports page (`?tab=&from=&to=&preset=`).
 *
 * Behaviour pinned from the previous inline implementation (now in the
 * shared codec):
 *  - a valid preset wins over raw dates;
 *  - raw dates alone keep the "month" preset highlighted;
 *  - from/to must be real calendar days (a reversed pair is kept as
 *    written - the date inputs are what guard it);
 *  - the writer always emits tab/from/to/preset, so every shared link is
 *    explicit.
 *
 * `compare` and `drill` are page concerns and stay outside this codec.
 */
export const FINANCIAL_TAB_IDS = [
  "overview",
  "cashflow",
  "expenses",
  "forecast",
  "reports",
] as const;
export type FinancialTabId = (typeof FINANCIAL_TAB_IDS)[number];

const NAMED_PRESETS: PresetId[] = ["today", "week", "month", "lastMonth", "ytd", "quarter"];

export interface FinancialUrlState {
  range: ReportRange;
  preset: PresetId;
  tab: FinancialTabId;
}

const codec = createRangeUrlCodec<PresetId, FinancialTabId>({
  namedPresets: NAMED_PRESETS,
  tabs: FINANCIAL_TAB_IDS,
  defaultPreset: "month",
  defaultTab: "overview",
  customPreset: null,
  explicitDatesWin: false,
  clampReversed: false,
  requireCalendarDay: true,
  omitDefaults: false,
  resolvePreset: presetRange,
});

export function readFinancialUrl(params: URLSearchParams): FinancialUrlState {
  return codec.read(params);
}

export function writeFinancialUrl(
  params: URLSearchParams,
  state: FinancialUrlState,
): URLSearchParams {
  return codec.write(params, state);
}

export function isFinancialTabId(value: unknown): value is FinancialTabId {
  return typeof value === "string" && (FINANCIAL_TAB_IDS as readonly string[]).includes(value);
}
