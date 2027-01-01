/** Customer helpers (moved from Customers page, no logic changes). */
import { Award, BadgeDollarSign, CheckCircle2, Clock, Crown, Loader2, Star, XCircle } from "lucide-react";
import i18n from "@/i18n";
import type { CustomerRecordLike } from "@/features/customers/types";

export function customerId(customer: CustomerRecordLike | null | undefined) {
    return customer?.customer_id || customer?.id || customer?.invoiceId;
  }

export function getInitials(name: string | null | undefined) {
    if (!name) return "?";
    const parts = String(name).trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (
      parts[0].charAt(0) + parts[parts.length - 1].charAt(0)
    ).toUpperCase();
  }

export function customerName(customer: CustomerRecordLike | null | undefined) {
    return (
      `${customer?.first_name || ""} ${customer?.last_name || ""}`.trim() ||
      customer?.name ||
      (i18n.t("customers:customer.unknown") as string)
    );
  }

export function secondPhone(customer: CustomerRecordLike | null | undefined) {
    return customer?.second_phone || null;
  }

/** Longest phone string the form accepts (space for "+20 100 000 0000"). */
export const PHONE_MAX_LENGTH = 20;

/** Keep only characters a phone number may contain and cap the length. */
export function sanitizePhoneInput(value: unknown): string {
  return String(value ?? "")
    .replace(/[^\d+\s\-()]/g, "")
    .slice(0, PHONE_MAX_LENGTH);
}

/**
 * Same rule as the backend schema (PHONE_PATTERN + E.164 digit bounds):
 * 5–15 digits with an optional leading + and spaces/dashes/parentheses.
 * Local Egyptian numbers and international "+20…" both pass, so the form no
 * longer truncates every number to 11 digits (CUST-16).
 */
export function isValidPhone(value: unknown): boolean {
  const raw = String(value ?? "").trim();
  if (!/^\+?[0-9\s\-()]{5,30}$/.test(raw)) return false;
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 5 && digits.length <= 15;
}

export const TIER_CONFIG = {
  gold: {
    label: "tier.gold",
    // --content of --status-warning-content: amber-800 on amber-50 in light
    // (6.84:1) and amber-300 on the dark amber tint (10.19:1) → WCAG AA.
    color: "text-warning-content",
    bg: "bg-warning-bg",
    border: "border-warning-line",
    icon: Crown,
  },
  silver: {
    label: "tier.silver",
    // slate-600 on slate-400/10 = 6.99:1 (light); slate-300 in dark = 10.81:1.
    // Plain slate-400 was 2.37:1 in light mode (CUST-23).
    color: "text-slate-600 dark:text-slate-300",
    bg: "bg-slate-400/10",
    border: "border-slate-400",
    icon: Award,
  },
  bronze: {
    label: "tier.bronze",
    // orange-700 on orange-600/10 = 4.58:1 (light); orange-300 in dark = 9.93:1.
    color: "text-orange-700 dark:text-orange-300",
    bg: "bg-orange-600/10",
    border: "border-orange-500",
    icon: Star,
  },
};

/**
 * The DB stores tier names in mixed shapes ("Bronze", "برونزي", "ذهبي"…)
 * because tier rows were seeded in different eras. Every display path must
 * normalize before building an i18n key, otherwise `t("tier.Bronze")`
 * misses the lowercase key and renders the raw key to the user.
 */
export function normalizeTier(tier: unknown): "bronze" | "silver" | "gold" {
  return matchTier(tier) ?? "bronze";
}

/**
 * Neutral badge for an owner-defined tier the built-in ladder does not know.
 * `label` is the stored name itself; rendering it through `t()` returns the
 * name unchanged (there is no key for it), which is the honest display.
 */
const CUSTOM_TIER_CONFIG = {
  color: "text-content-secondary",
  bg: "bg-sunken",
  border: "border-line",
  icon: Star,
};

export function getTierInfo(tier: unknown) {
  const key = matchTier(tier);
  if (key) return TIER_CONFIG[key];
  const raw = String(tier ?? "").trim();
  // A custom tier must never be shown as "Bronze" (CUST-13).
  if (raw) return { ...CUSTOM_TIER_CONFIG, label: raw };
  return TIER_CONFIG.bronze;
}

function matchTier(tier: unknown): "bronze" | "silver" | "gold" | null {
  const key = String(tier ?? "").trim().toLowerCase();
  if (!key) return null;
  if (key.includes("gold") || key.includes("ذهبي")) return "gold";
  if (key.includes("silver") || key.includes("فضي")) return "silver";
  if (key.includes("bronze") || key.includes("برونزي")) return "bronze";
  return null;
}

const normalizeStatus = (status?: string | null) =>
  String(status || "")
    .toLowerCase()
    .replace(/-/g, "_");

export function getStatusConfig(status) {
  const map: Record<string, { label: string; color: string; bg: string; icon: any }> = {
    PENDING: {
      label: "status.PENDING",
      color: "text-blue-500",
      bg: "bg-blue-500/10",
      icon: Clock,
    },
    CONFIRMED: {
      label: "status.CONFIRMED",
      color: "text-warning",
      bg: "bg-warning-bg",
      icon: CheckCircle2,
    },
    WAITING: {
      label: "status.WAITING",
      color: "text-cyan-500",
      bg: "bg-cyan-500/10",
      icon: Clock,
    },
    IN_PROGRESS: {
      label: "status.IN_PROGRESS",
      color: "text-indigo-500",
      bg: "bg-indigo-500/10",
      icon: Loader2,
    },
    READY_FOR_PAYMENT: {
      label: "status.READY_FOR_PAYMENT",
      color: "text-violet-500",
      bg: "bg-violet-500/10",
      icon: BadgeDollarSign,
    },
    COMPLETED: {
      label: "status.COMPLETED",
      color: "text-success",
      bg: "bg-success-bg",
      icon: CheckCircle2,
    },
    CANCELLED: {
      label: "status.CANCELLED",
      color: "text-danger",
      bg: "bg-danger-bg",
      icon: XCircle,
    },
    AUTO_CANCELLED: {
      label: "status.AUTO_CANCELLED",
      color: "text-danger",
      bg: "bg-danger-bg",
      icon: XCircle,
    },
    NO_SHOW: {
      label: "status.NO_SHOW",
      color: "text-danger",
      bg: "bg-danger-bg",
      icon: XCircle,
    },
  };
  const aliases: Record<string, string> = {
    ready_for_pos: "READY_FOR_PAYMENT",
    done: "COMPLETED",
    checked_out: "COMPLETED",
    paid: "COMPLETED",
    in_service: "IN_PROGRESS",
  };
  const normalized = normalizeStatus(status);
  const key = map[normalized.toUpperCase()]
    ? normalized.toUpperCase()
    : aliases[normalized] || "PENDING";
  return map[key];
}

/**
 * Invoices have no status column — real state comes from the closed/draft
 * flags on the row itself. `is_voided` marks an invoice that was voided on
 * its own (a month lock lives in its own table and never touches the row).
 */
export function getInvoiceStatusConfig(invoice) {
  const key = invoice?.is_voided ? "CLOSED" : invoice?.is_draft ? "DRAFT" : "OPEN";
  const map: Record<string, { label: string; color: string; bg: string }> = {
    CLOSED: {
      label: "invoices.statusClosed",
      color: "text-red-500",
      bg: "bg-red-500/10",
    },
    OPEN: {
      label: "invoices.statusOpen",
      color: "text-blue-500",
      bg: "bg-blue-500/10",
    },
    DRAFT: {
      label: "invoices.statusDraft",
      color: "text-slate-400",
      bg: "bg-slate-400/10",
    },
  };
  return map[key];
}
