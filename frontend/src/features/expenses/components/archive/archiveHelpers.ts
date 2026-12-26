import { CATEGORY_CODES } from "@/features/expenses/constants";
import { parseDayKey, salonDayKey } from "@/lib/format/salonTime";
import type { ExpenseCreatorOption, ExpenseRecord } from "@/types/expenses";

/** One archive row — the shared expense record shape, not an untyped map. */
export type ArchiveRow = ExpenseRecord;

export type ArchiveView = "months" | "details";
export type ArchiveExportFormat = "csv" | "excel";

/** Fallback filter options (canonical codes) until the catalog loads. */
export const CATEGORY_VALUES = ["all", ...CATEGORY_CODES] as const;
export const PAYMENT_METHOD_VALUES = [
  "all",
  "cash",
  "card",
  "bank_transfer",
  "wallet",
] as const;
export const LIMITS = [10, 20, 25, 30] as const;

export type ArchiveFilters = {
  start_date: string;
  end_date: string;
  category: string;
  payment_method: string;
  created_by: string;
  q: string;
  page: number;
  limit: number;
  sortBy: "date" | "amount";
  sortDir: "asc" | "desc";
};

export const DEFAULT_FILTERS: ArchiveFilters = {
  start_date: "",
  end_date: "",
  category: "all",
  payment_method: "all",
  created_by: "all",
  q: "",
  page: 1,
  limit: 20,
  sortBy: "date",
  sortDir: "desc",
};

/** URL keys owned by the filter state (`view`/`year` belong to the tabs). */
export const ARCHIVE_FILTER_PARAMS = [
  "from",
  "to",
  "category",
  "payment",
  "creator",
  "q",
  "page",
  "limit",
  "sort",
  "dir",
] as const;

/**
 * Read the initial filters from the URL so a shared/refreshed archive link
 * lands on the same filtered ledger. Only non-default values are written
 * back (see `filtersToSearchParams`), keeping links short.
 */
export function filtersFromSearchParams(
  params: URLSearchParams,
): ArchiveFilters {
  const page = Number(params.get("page"));
  const limit = Number(params.get("limit"));
  return {
    start_date: params.get("from") ?? "",
    end_date: params.get("to") ?? "",
    category: params.get("category") ?? "all",
    payment_method: params.get("payment") ?? "all",
    created_by: params.get("creator") ?? "all",
    q: params.get("q") ?? "",
    page: Number.isInteger(page) && page > 0 ? page : 1,
    limit: (LIMITS as readonly number[]).includes(limit)
      ? limit
      : DEFAULT_FILTERS.limit,
    sortBy: params.get("sort") === "amount" ? "amount" : "date",
    sortDir: params.get("dir") === "asc" ? "asc" : "desc",
  };
}

export function filtersToSearchParams(
  filters: ArchiveFilters,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (filters.start_date) out.from = filters.start_date;
  if (filters.end_date) out.to = filters.end_date;
  if (filters.category !== "all") out.category = filters.category;
  if (filters.payment_method !== "all") out.payment = filters.payment_method;
  if (filters.created_by !== "all") out.creator = filters.created_by;
  if (filters.q) out.q = filters.q;
  if (filters.page > 1) out.page = String(filters.page);
  if (filters.limit !== DEFAULT_FILTERS.limit)
    out.limit = String(filters.limit);
  if (filters.sortBy !== "date") out.sort = filters.sortBy;
  if (filters.sortDir !== "desc") out.dir = filters.sortDir;
  return out;
}

export function buildCleanParams(
  filters: ArchiveFilters,
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    page: filters.page,
    limit: filters.limit,
    sort_by: filters.sortBy,
    sort_dir: filters.sortDir,
  };
  if (filters.start_date) params.start_date = filters.start_date;
  if (filters.end_date) params.end_date = filters.end_date;
  if (filters.category !== "all") params.category = filters.category;
  if (filters.payment_method !== "all")
    params.payment_method = filters.payment_method;
  if (filters.created_by !== "all")
    params.created_by = Number(filters.created_by);
  if (filters.q.trim()) params.search = filters.q.trim();
  return params;
}

export function buildExportParams(
  filters: ArchiveFilters,
): Record<string, unknown> {
  const params = buildCleanParams(filters);
  delete params.page;
  delete params.limit;
  return params;
}

export type ArchiveCreator = {
  id?: number | string;
  name?: unknown;
  full_name?: unknown;
  username?: unknown;
  role?: unknown;
};

export function creatorOptionLabel(creator: ExpenseCreatorOption): string {
  const name = String(creator.name || creator.username || "").trim();
  const username = String(creator.username || "").trim();
  return username && username !== name ? `${name} (${username})` : name;
}

export function getArchiveCreator(
  row: ArchiveRow,
  creators: ExpenseCreatorOption[],
): ArchiveCreator | null {
  const nested = [row.created_by, row.created_by_user].find(
    (value): value is Record<string, unknown> =>
      Boolean(value) && typeof value === "object" && !Array.isArray(value),
  );
  if (nested && (nested.full_name || nested.name || nested.username))
    return nested;

  const creatorId = row.created_by_user_id ?? nested?.id;
  if (creatorId == null) return nested || null;
  return (
    creators.find((creator) => String(creator.id) === String(creatorId)) ||
    nested ||
    null
  );
}

export function archiveCreatorName(creator: ArchiveCreator | null): string {
  if (!creator) return "";
  return String(
    creator.full_name || creator.name || creator.username || "",
  ).trim();
}

export function getStatusVariant(
  status: unknown,
): "success" | "danger" | "secondary" | "warning" {
  const value = String(status || "").toLowerCase();
  if (value === "approved") return "success";
  if (value === "cancelled" || value === "canceled") return "danger";
  if (value === "recorded") return "warning";
  return "secondary";
}

export function expenseDateKey(row: ArchiveRow): string {
  const value = row.expense_date ?? row.created_at;
  const raw = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return salonDayKey(raw);
}

export function formatDayKey(dayKey: string, locale: string): string {
  if (!dayKey) return "—";
  const date = parseDayKey(dayKey);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(locale);
}
