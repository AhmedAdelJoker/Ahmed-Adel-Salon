import {
  Wallet,
  Users,
  Package,
  TrendingUp,
  PieChart as PieIcon,
  BarChart3,
  ShieldCheck,
  TrendingDown,
  Receipt,
  DollarSign,
  FileText,
  Building2,
  Wrench,
  Zap,
} from "lucide-react";
import type { TFunction } from "i18next";

/**
 * Quick date-range chips offered in the ledger toolbar.
 *
 * `custom` is not a chip — it is the state a hand-typed date range puts the
 * group in, so no chip stays lit while the range is something else.
 */
export type ExpenseQuickRange = "all" | "thisMonth" | "lastMonth" | "thisYear" | "custom";

/** Whitelisted server-side sort values (see allowlist in expenses router). */
export type ExpenseSort = "-expense_date" | "-amount" | "title";

/**
 * Canonical Arabic category label -> group key.
 *
 * Mirrors the backend's `EXPENSE_CATEGORY_AR` (app/utils/expense_labels.py):
 * legacy English values ("rent", "salaries") and the canonical Arabic labels
 * ("إيجار", "رواتب") describe the same category and must land on the same
 * colour, icon and translation.
 */
const CATEGORY_GROUP_BY_AR_LABEL: Record<string, string> = {
  "رواتب": "salaries",
  "إيجار": "rent",
  "مشتريات": "purchases",
  "أدوات": "tools",
  "كهرباء": "power",
  "مياه": "water",
  "إنترنت": "internet",
  "صيانة": "maintenance",
  "تسويق": "marketing",
  "ضيافة": "hospitality",
  "سلف": "advance",
  "مرافق": "utilities",
  "أخرى": "other",
};

/** English/legacy alias -> group key. */
const CATEGORY_GROUP_BY_EN_ALIAS: Record<string, string> = {
  salaries: "salaries",
  salary: "salaries",
  payroll: "salaries",
  wages: "salaries",
  rent: "rent",
  rents: "rent",
  purchases: "purchases",
  supplies: "purchases",
  products: "purchases",
  stock: "purchases",
  inventory: "purchases",
  tools: "tools",
  equipment: "tools",
  electricity: "power",
  electric: "power",
  power: "power",
  water: "water",
  internet: "internet",
  wifi: "internet",
  maintenance: "maintenance",
  repair: "maintenance",
  repairs: "maintenance",
  marketing: "marketing",
  ads: "marketing",
  advertising: "marketing",
  hospitality: "hospitality",
  advance: "advance",
  advances: "advance",
  loan: "advance",
  loans: "advance",
  utilities: "utilities",
  other: "other",
  others: "other",
  general: "other",
  misc: "other",
  miscellaneous: "other",
};

/** Group key -> the canonical Arabic label the API stores. */
const CATEGORY_GROUP_AR_LABEL: Record<string, string> = {
  salaries: "رواتب",
  rent: "إيجار",
  purchases: "مشتريات",
  tools: "أدوات",
  power: "كهرباء",
  water: "مياه",
  internet: "إنترنت",
  maintenance: "صيانة",
  marketing: "تسويق",
  hospitality: "ضيافة",
  advance: "سلف",
  utilities: "مرافق",
  other: "أخرى",
};

/**
 * The categories the entry form offers.
 *
 * The VALUES are the canonical Arabic labels — that is what the API stores
 * and what it validates against ("إيجار"/"مشتريات" require a recipient).
 * The LABELS come from `t()`; see `categoryLabel`.
 */
export const CATEGORIES = Object.keys(CATEGORY_GROUP_BY_AR_LABEL);

/**
 * Canonical category codes in catalog order ("salaries", "rent", ...).
 * Since Phase 2 these codes are what the API stores in `expenses.category`
 * and what the form/filter dropdowns submit; the Arabic labels above stay
 * as the display fallback for legacy rows.
 */
export const CATEGORY_CODES = Object.values(CATEGORY_GROUP_BY_AR_LABEL);

/**
 * Payment methods and their translation keys.
 *
 * `labelKey` points at the shared `owner` namespace (`finFeat.pay.*`) so the
 * ledger, the filters, the CSV and the printed statement all say the same
 * word for the same method.
 */
export const PAYMENT_METHODS = [
  { value: "cash", labelKey: "finFeat.pay.cash" },
  { value: "card", labelKey: "finFeat.pay.card" },
  { value: "bank_transfer", labelKey: "finFeat.pay.bank_transfer" },
  { value: "wallet", labelKey: "finFeat.pay.wallet" },
];

/** Payment methods the API may hold that the form does not offer. */
const EXTRA_PAYMENT_LABEL_KEYS: Record<string, string> = {
  credit_card: "finFeat.pay.credit_card",
  visa: "finFeat.pay.visa",
  mastercard: "finFeat.pay.mastercard",
  instapay: "finFeat.pay.instapay",
  vodafone_cash: "finFeat.pay.vodafone_cash",
  orange_money: "finFeat.pay.orange_money",
};

/** Canonical group key of a raw category value, or "" when it is a custom text. */
function categoryGroupKey(raw: unknown): string {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  return CATEGORY_GROUP_BY_AR_LABEL[text] ?? CATEGORY_GROUP_BY_EN_ALIAS[text.toLowerCase()] ?? "";
}

/**
 * The canonical Arabic label of a raw category value.
 *
 * `labelAr` is the backend's own canonicalisation (`label_ar` on the summary
 * slices); it is only consulted when the raw value is not known here.
 */
function categoryCanonicalLabel(raw: unknown, labelAr?: string | null): string {
  const group = categoryGroupKey(raw) || categoryGroupKey(String(labelAr ?? "").trim());
  if (group) return CATEGORY_GROUP_AR_LABEL[group] ?? String(raw ?? "").trim();
  return String(labelAr ?? raw ?? "").trim();
}

/** Localized category label. Custom (free-text) categories pass through. */
export function categoryLabel(t: TFunction, raw: unknown, labelAr?: string | null): string {
  const group = categoryGroupKey(raw) || categoryGroupKey(String(labelAr ?? "").trim());
  if (group) return String(t(`finFeat.cat.${group}`));
  const fallback = String(labelAr ?? "").trim() || String(raw ?? "").trim();
  return fallback || "—";
}

/** Localized payment-method label. Unknown raw values pass through. */
export function paymentMethodLabel(t: TFunction, raw: unknown): string {
  const value = String(raw ?? "").trim();
  if (!value) return "—";
  const known = PAYMENT_METHODS.find((m) => m.value === value);
  if (known) return String(t(known.labelKey));
  const extra = EXTRA_PAYMENT_LABEL_KEYS[value.toLowerCase()];
  return extra ? String(t(extra)) : value;
}

/**
 * Localized status label.
 *
 * The three statuses the ledger filters on are translated; anything else
 * (a legacy status the API still holds) passes through unchanged rather than
 * showing an empty cell.
 */
export function expenseStatusLabel(t: TFunction, status: unknown): string {
  const value = String(status ?? "");
  if (value === "approved") return String(t("expenses.statusApproved"));
  if (value === "pending_audit") return String(t("expenses.statusPending"));
  if (value === "rejected") return String(t("expenses.statusRejected"));
  return value || "—";
}

/**
 * Category accent colours.
 *
 * These drive pie slices, chips and table accents. They were the raw Tailwind
 * palette, so on the dark surface they read as unrelated colours next to the
 * gold brand. The chart tokens keep the categories distinguishable while
 * following the theme in both modes.
 *
 * They are CSS custom properties, so anything that needs a translucent variant
 * must use `color-mix()` rather than appending an alpha suffix.
 *
 * The keys are the CANONICAL ARABIC labels — `categoryCanonicalLabel`
 * resolves a raw stored value to one of them.
 */
const CATEGORY_COLORS: Record<string, string> = {
  "رواتب": "var(--chart-2)",
  "إيجار": "var(--chart-4)",
  "مشتريات": "var(--chart-3)",
  "أدوات": "var(--chart-1)",
  "كهرباء": "var(--chart-6)",
  "مياه": "var(--chart-8)",
  "إنترنت": "var(--chart-5)",
  "صيانة": "var(--chart-7)",
  "تسويق": "var(--chart-1)",
  "ضيافة": "var(--warning)",
  "سلف": "var(--info)",
  "مرافق": "var(--chart-4)",
  "أخرى": "var(--text-content-secondary)",
};

/** Accent colour of a raw category value, with a neutral fallback. */
export function categoryColor(raw: unknown, labelAr?: string | null): string {
  return CATEGORY_COLORS[categoryCanonicalLabel(raw, labelAr)] || "var(--content-secondary)";
}

const CATEGORY_ICONS: Record<string, typeof Users> = {
  "رواتب": Users,
  "إيجار": Building2,
  "مشتريات": Package,
  "أدوات": Wrench,
  "كهرباء": TrendingUp,
  "مياه": PieIcon,
  "إنترنت": BarChart3,
  "صيانة": ShieldCheck,
  "تسويق": TrendingDown,
  "ضيافة": Receipt,
  "سلف": DollarSign,
  "مرافق": Zap,
  "أخرى": FileText,
};

/** Icon of a raw category value, with a neutral fallback. */
export function categoryIcon(raw: unknown, labelAr?: string | null): typeof Users {
  return CATEGORY_ICONS[categoryCanonicalLabel(raw, labelAr)] || FileText;
}

export interface SystemLink {
  key: "inventory" | "payroll" | "cashbox" | "invoices";
  icon: typeof Users;
  href: string;
}

/**
 * Labels/descriptions are NOT stored here on purpose — they are translated
 * via `expenses.systemLinks.<key>Label` / `.<key>Desc` so the panel renders
 * in the user's language.
 */
export const SYSTEM_LINKS: SystemLink[] = [
  { key: "inventory", icon: Package, href: "/inventory" },
  { key: "payroll", icon: Users, href: "/owner/payroll" },
  { key: "cashbox", icon: Wallet, href: "/owner/cashbox" },
  { key: "invoices", icon: Receipt, href: "/invoices" },
];
