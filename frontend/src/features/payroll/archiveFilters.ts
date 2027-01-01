/**
 * Payroll archive filters — the URL is the state.
 *
 * The payroll screen already keeps period/search/status/view in the URL so a
 * view can be copied, refreshed and shared; the archive kept its filters in
 * component state only, so a shared link always landed on the default year.
 * These pure helpers parse/serialize the archive filters the same way, with
 * the same rules as the payroll parsers: only real values survive, anything
 * malformed falls back to the default instead of throwing.
 *
 * URL vocabulary (only non-defaults are written):
 *   ?from=2026&to=2026&month=3&status=paid&q=ahmed&limit=30
 * Paging itself is keyset-based (the API's `nextCursor`), so there is no
 * page number in the URL to keep in sync.
 * `from`/`to` are the year range ("all" = omitted), `month` is the single
 * month across that range, exactly like the archive API params.
 */

export type ArchiveYearFilter = number | "all";

export interface ArchiveFilters {
  start_year: ArchiveYearFilter;
  end_year: ArchiveYearFilter;
  period_month: number | "all";
  status: string;
  q: string;
  limit: number;
}

export const ARCHIVE_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export const ARCHIVE_LIMITS: readonly number[] = [10, 20, 25, 30];
export const ARCHIVE_STATUSES = ["all", "paid", "calculated", "audited", "cancelled"] as const;

/** The page size the archive opens with; it stays out of the URL. */
export const ARCHIVE_DEFAULT_LIMIT = 20;

/** Every param this feature owns — anything else in the URL is left alone. */
export const ARCHIVE_FILTER_PARAMS = ["from", "to", "month", "status", "q", "limit"] as const;

function parseYearParam(raw: string | null, fallback: ArchiveYearFilter): ArchiveYearFilter {
  if (raw === "all") return "all";
  if (raw === null || raw.trim() === "") return fallback;
  const year = Number(raw);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : fallback;
}

function parseMonthParam(raw: string | null): number | "all" {
  if (raw === null || raw === "all") return "all";
  const month = Number(raw);
  return Number.isInteger(month) && month >= 1 && month <= 12 ? month : "all";
}

function parseStatusParam(raw: string | null): string {
  return raw && (ARCHIVE_STATUSES as readonly string[]).includes(raw) ? raw : "all";
}

function parseLimitParam(raw: string | null): number {
  const limit = Number(raw);
  return ARCHIVE_LIMITS.includes(limit) ? limit : ARCHIVE_DEFAULT_LIMIT;
}

/**
 * Reads the archive filters out of the URL. `currentYear` is the salon's
 * year (the default `from` the screen has always opened with).
 */
export function parseArchiveFilters(params: URLSearchParams, currentYear: number): ArchiveFilters {
  return {
    start_year: parseYearParam(params.get("from"), currentYear),
    end_year: parseYearParam(params.get("to"), "all"),
    period_month: parseMonthParam(params.get("month")),
    status: parseStatusParam(params.get("status")),
    q: (params.get("q") ?? "").trim(),
    limit: parseLimitParam(params.get("limit")),
  };
}

/**
 * Writes the archive filters into a param set, omitting every default so a
 * default view keeps a clean URL (`/owner/payroll/archive` with no query).
 */
export function serializeArchiveFilters(filters: ArchiveFilters): URLSearchParams {
  const out = new URLSearchParams();
  // `from` is always written: its default is the current year, so omitting
  // it would make "all years" and "this year" share one URL.
  out.set("from", String(filters.start_year));
  if (filters.end_year !== "all") out.set("to", String(filters.end_year));
  if (filters.period_month !== "all") out.set("month", String(filters.period_month));
  if (filters.status !== "all") out.set("status", filters.status);
  const q = filters.q.trim();
  if (q) out.set("q", q);
  if (filters.limit !== ARCHIVE_DEFAULT_LIMIT) out.set("limit", String(filters.limit));
  return out;
}
