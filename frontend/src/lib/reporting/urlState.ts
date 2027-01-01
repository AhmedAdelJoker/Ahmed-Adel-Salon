/**
 * Generic range/tab URL codec for report surfaces.
 *
 * Each report keeps its own URL vocabulary and defaults by supplying a spec;
 * the codec owns the mechanics: parameter names, validation guards,
 * precedence between explicit dates and a named preset, clamping, and whether
 * defaults are omitted (short canonical links) or always written.
 */
import {
  clampRange,
  isCalendarDay,
  isDayKey,
  type ReportRange,
} from "./range";

export interface RangeUrlState<P extends string = string, T extends string = string> {
  range: ReportRange;
  preset: P;
  tab: T;
}

export interface RangeUrlSpec<P extends string, T extends string> {
  namedPresets: readonly P[];
  tabs: readonly T[];
  defaultPreset: P;
  defaultTab: T;
  /** Preset applied (and highlighted) when only explicit dates are present. */
  customPreset: P | null;
  /** true: from/to beat a named preset (operational). false: a named preset wins (financial). */
  explicitDatesWin: boolean;
  /** true: a reversed from/to is swapped. false: kept as written. */
  clampReversed: boolean;
  /** true: from/to must be real calendar days, not just YYYY-MM-DD. */
  requireCalendarDay: boolean;
  /** true: defaults are deleted from the URL. false: tab/from/to/preset always written. */
  omitDefaults: boolean;
  resolvePreset: (id: P) => ReportRange;
  presetParam?: string;
  fromParam?: string;
  toParam?: string;
  tabParam?: string;
}

export interface RangeUrlCodec<P extends string, T extends string> {
  read(params: URLSearchParams): RangeUrlState<P, T>;
  write(params: URLSearchParams, state: RangeUrlState<P, T>): URLSearchParams;
}

export function createRangeUrlCodec<P extends string, T extends string>(
  spec: RangeUrlSpec<P, T>,
): RangeUrlCodec<P, T> {
  const presetParam = spec.presetParam ?? "preset";
  const fromParam = spec.fromParam ?? "from";
  const toParam = spec.toParam ?? "to";
  const tabParam = spec.tabParam ?? "tab";

  const read = (params: URLSearchParams): RangeUrlState<P, T> => {
    const tabRaw = params.get(tabParam);
    const tab = spec.tabs.includes(tabRaw as T) ? (tabRaw as T) : spec.defaultTab;

    const from = params.get(fromParam);
    const to = params.get(toParam);
    const dayOk = (value: string | null): value is string =>
      value !== null && (spec.requireCalendarDay ? isCalendarDay(value) : isDayKey(value));
    const explicit: ReportRange | null =
      dayOk(from) && dayOk(to)
        ? spec.clampReversed
          ? clampRange({ from, to })
          : { from, to }
        : null;

    const presetRaw = params.get(presetParam);
    const namedPreset = spec.namedPresets.includes(presetRaw as P) ? (presetRaw as P) : null;

    if (spec.explicitDatesWin && explicit) {
      return { range: explicit, preset: (spec.customPreset ?? spec.defaultPreset) as P, tab };
    }
    if (namedPreset) {
      return { range: spec.resolvePreset(namedPreset), preset: namedPreset, tab };
    }
    if (explicit) {
      return { range: explicit, preset: (spec.customPreset ?? spec.defaultPreset) as P, tab };
    }
    return { range: spec.resolvePreset(spec.defaultPreset), preset: spec.defaultPreset, tab };
  };

  const write = (
    params: URLSearchParams,
    state: RangeUrlState<P, T>,
  ): URLSearchParams => {
    const next = new URLSearchParams(params);

    if (!spec.omitDefaults) {
      next.set(tabParam, state.tab);
      next.set(fromParam, state.range.from);
      next.set(toParam, state.range.to);
      next.set(presetParam, state.preset);
      return next;
    }

    if (state.tab === spec.defaultTab) next.delete(tabParam);
    else next.set(tabParam, state.tab);

    if (state.preset === spec.customPreset) {
      next.delete(presetParam);
      next.set(fromParam, state.range.from);
      next.set(toParam, state.range.to);
    } else {
      next.delete(fromParam);
      next.delete(toParam);
      if (state.preset === spec.defaultPreset) next.delete(presetParam);
      else next.set(presetParam, state.preset);
    }
    return next;
  };

  return { read, write };
}
