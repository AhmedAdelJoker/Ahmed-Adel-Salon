import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, BellRing, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import { cn, formatCurrency } from "@/lib/core/utils";
import type { NeedsAttentionItem, NeedsAttentionResponse } from "@/types/expenses";

type NeedsAttentionProps = {
  /**
   * Optional destination resolver. Returning `null` keeps the count visible
   * but renders the tile as a non-link: a manager who cannot open the target
   * page must not be sent to a route the guard will bounce.
   */
  resolveHref?: (item: NeedsAttentionItem) => string | null;
  /** Why a tile has no link, shown in its subtitle and title attribute. */
  blockedHint?: string;
};

const LABEL_KEYS: Record<string, string> = {
  pending_expenses: "cashbox.naPendingExpenses",
  large_pending_expenses: "cashbox.naLargePending",
  edit_requests_pending: "cashbox.naEditRequests",
  unsettled_shifts: "cashbox.naUnsettledShifts",
  unapproved_settlements: "cashbox.naUnapprovedSettlements",
  shortage_shifts: "cashbox.naShortageShifts",
  unclosed_months: "cashbox.naUnclosedMonths",
  cashbox_drift: "cashbox.naCashboxDrift",
};

/**
 * Phase 3 "needs action" board on the cashbox screen: every item is
 * server-aggregated (counts, money, age) with a deep link to the
 * screen that resolves it. Renders nothing when the desk is clean or
 * the board fails to load — an outage here must never blank the vault.
 */
export function NeedsAttention({ resolveHref, blockedHint }: NeedsAttentionProps = {}) {
  const { t } = useTranslation("owner");
  const { data, isLoading, isError } = useQuery<NeedsAttentionResponse>({
    queryKey: ["reports", "needs-attention"],
    queryFn: async () => (await api.get("/reports/needs-attention")).data,
    staleTime: 60_000,
  });

  if (isLoading) {
    return (
      <section aria-busy="true" aria-label={t("cashbox.needsAttentionTitle")} className="flex gap-2">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="h-16 flex-1 animate-pulse rounded-2xl border border-line bg-sunken/60" />
        ))}
      </section>
    );
  }
  if (isError || !data?.items?.length) return null;

  return (
    <section aria-label={t("cashbox.needsAttentionTitle")} className="space-y-2">
      <h2 className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.14em] text-content-secondary">
        <BellRing size={14} aria-hidden className="text-content-accent" />
        {t("cashbox.needsAttentionTitle")}
        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-black tabular-nums text-warning-content">
          {data.items.reduce((sum, item) => sum + item.count, 0)}
        </span>
      </h2>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {data.items.map((item) => (
          <NeedsAttentionTile
            key={item.key}
            item={item}
            href={resolveHref ? resolveHref(item) : item.href}
            blockedHint={blockedHint}
          />
        ))}
      </div>
    </section>
  );
}

function NeedsAttentionTile({
  item,
  href,
  blockedHint,
}: {
  item: NeedsAttentionItem;
  href: string | null;
  blockedHint?: string;
}) {
  const { t } = useTranslation("owner");
  const danger = item.severity === "danger";
  const label = LABEL_KEYS[item.key] ? t(LABEL_KEYS[item.key]) : item.key;
  const ageText =
    item.key === "unclosed_months" && item.oldest_month
      ? t("cashbox.naFromMonth", { month: item.oldest_month })
      : item.oldest_days != null && item.oldest_days > 0
        ? t("cashbox.naOldest", { days: item.oldest_days })
        : null;

  const className = cn(
    "group flex min-h-16 items-center gap-3 rounded-2xl border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
    danger
      ? "border-danger-line bg-danger-bg hover:border-danger/50"
      : "border-warning-line bg-warning-soft hover:border-warning/50",
    !href && "cursor-default opacity-80 hover:border-line",
  );

  const body = (
    <>
      <AlertTriangle
        size={18}
        aria-hidden
        className={cn("shrink-0", danger ? "text-danger" : "text-warning-content")}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-black text-content">{label}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] font-bold text-content-secondary">
          <span className="tabular-nums">{item.count}</span>
          {item.total != null && item.total > 0 ? (
            <span dir="ltr" className="tabular-nums">{formatCurrency(item.total)}</span>
          ) : null}
          {ageText ? <span>{ageText}</span> : null}
          {!href && blockedHint ? <span className="text-content-tertiary">{blockedHint}</span> : null}
        </span>
      </span>
      {href ? (
        <ArrowUpRight
          size={14}
          aria-hidden
          className="shrink-0 text-content-tertiary transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
        />
      ) : (
        <Lock size={14} aria-hidden className="shrink-0 text-content-tertiary" />
      )}
    </>
  );

  if (!href) {
    return (
      <div className={className} title={blockedHint} aria-disabled="true">
        {body}
      </div>
    );
  }

  return (
    <Link to={href} className={className}>
      {body}
    </Link>
  );
}

export default NeedsAttention;
