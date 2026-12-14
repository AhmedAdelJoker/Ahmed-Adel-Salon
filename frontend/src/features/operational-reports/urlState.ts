import type {
  OpPresetId,
  OpTabId,
  OperationalUrlState,
} from "@/features/operational-reports/types";
import { presetRange } from "@/features/operational-reports/presets";

/**
 * URL state for the reports hub.
 *
 * The range, preset and inner tab used to live only in React state, so a
 * refresh, a Back press or a pasted link silently reset the page to
 * "this week / overview". Every other hot page in the project already keeps
 * its filters in search params (approvals `?tab=`, inventory `q/tab/...`);
 * this module gives the reports page the same behaviour without coupling the
 * data hook to the router.
 *
 * Rules:
 *  - explicit `from`/`to` win over a named preset (they describe an exact
 *    window someone may have shared);
 *  - a named preset stays relative ("this week" is re-evaluated on open);
 *  - invalid or reversed values are ignored/clamped, never rendered as an
 *    empty report with no explanation.
 */

export type { OperationalUrlState } from "@/features/operational-reports/types";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const TAB_IDS: OpTabId[] = ["overview", "performance", "operations", "ledger", "customers"];
const NAMED_PRESETS: OpPresetId[] = ["today", "week", "month", "quarter"];

function isDay(value: string | null): value is string {
  return value !== null && DAY_RE.test(value);
}

export function readOperationalUrl(params: URLSearchParams): OperationalUrlState {
  const tabParam = params.get("tab");
  const tab = TAB_IDS.includes(tabParam as OpTabId) ? (tabParam as OpTabId) : "overview";

  const from = params.get("from");
  const to = params.get("to");
  if (isDay(from) && isDay(to)) {
    return {
      range: from <= to ? { from, to } : { from: to, to: from },
      preset: "custom",
      tab,
    };
  }

  const presetParam = params.get("preset");
  const preset = NAMED_PRESETS.includes(presetParam as OpPresetId)
    ? (presetParam as OpPresetId)
    : "week";
  return { range: presetRange(preset), preset, tab };
}

/**
 * A copy of `params` carrying `state`.
 *
 * Defaults are removed instead of written, so a link stays short and the
 * canonical URL of the untouched page is the bare path.
 */
export function writeOperationalUrl(
  params: URLSearchParams,
  state: OperationalUrlState,
): URLSearchParams {
  const next = new URLSearchParams(params);

  if (state.tab === "overview") next.delete("tab");
  else next.set("tab", state.tab);

  if (state.preset === "custom") {
    next.delete("preset");
    next.set("from", state.range.from);
    next.set("to", state.range.to);
  } else {
    next.delete("from");
    next.delete("to");
    if (state.preset === "week") next.delete("preset");
    else next.set("preset", state.preset);
  }

  return next;
}

/** Hub view segment of the reports URL (`?view=`), shared by page and palette. */
export type ReportsHubView = "overview" | "employees" | "daily";

/**
 * The reports URL after a partial state change — the one place the command
 * palette and the page agree on how a navigation preserves the rest of the
 * state. `view` omitted (or "overview") clears the hub view segment.
 */
export function buildReportsPath(
  params: URLSearchParams,
  partial: Partial<OperationalUrlState>,
  view?: ReportsHubView,
): string {
  const next = writeOperationalUrl(params, { ...readOperationalUrl(params), ...partial });
  if (!view || view === "overview") next.delete("view");
  else next.set("view", view);
  const qs = next.toString();
  return qs ? `/owner/reports?${qs}` : "/owner/reports";
}

/**
 * Guards for applying a saved view. Rows written before server-side
 * payload validation can hold anything; a bad tab or range must never
 * blank the page when such a row is applied.
 */
export function isOpTabId(value: unknown): value is OpTabId {
  return typeof value === "string" && TAB_IDS.includes(value as OpTabId);
}

export function isDayKey(value: unknown): value is string {
  return typeof value === "string" && DAY_RE.test(value);
}
