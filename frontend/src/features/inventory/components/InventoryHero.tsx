import type { ReactNode } from "react";
import { Package, Boxes, Layers, AlertTriangle, Filter, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency } from "@/lib/core/utils";
import {
  computeCategoryShares,
  countOption,
  formatCount,
  OTHER_CATEGORY,
  type CategoryAggregate,
} from "@/features/inventory";

interface InventoryHeroProps {
  value: number;
  cost: number;
  /** Units and packs on the shelf; undefined while the insights call is loading. */
  totals?: { units: number; packs: number; lines: number; missing_pack_size: number } | null;
  /** True until the first /products/summary answer arrives -- renders shimmer, not zeros. */
  loading?: boolean;
  /**
   * How many of the rows the list shows are short of stock.
   *
   * Counted from the same rows the table lists, so the counter and the table
   * can never disagree about how many lines need a delivery.
   */
  lowStock: number;
  showLowStockOnly: boolean;
  onToggleLowStock: () => void;
  /** Categories from /products/insights (all non-archived rows). */
  categories: CategoryAggregate[];
}

/**
 * Segment palette: layered tints of the on-brand colour.
 *
 * The bar sits on the brand gradient, so the slices are opacity steps of the
 * colour the gradient is painted for (`--primary-foreground`) instead of raw
 * hues -- no colour literal outside the token layer, and the separation reads
 * as depth rather than noise.
 */
const SLICE_CLASSES = [
  "bg-primary-foreground/90",
  "bg-primary-foreground/70",
  "bg-primary-foreground/50",
  "bg-primary-foreground/40",
];
const OTHER_CLASS = "bg-primary-foreground/20";

/** The dot grid painted over the gradient, built from the same token. */
const DOT_GRID_IMAGE =
  "radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--primary-foreground) 60%, transparent) 1px, transparent 0)";

/**
 * The inventory hero: how much money is on the shelf and where it sits.
 *
 * Unlike a plain KPI strip this answers the two questions the owner actually
 * asks in front of a warehouse count -- "how much is tied up, and in which
 * categories" -- and folds the low-stock filter toggle into the same surface
 * so the number is one click away from the list it names.
 */
export function InventoryHero({
  value,
  cost,
  totals,
  loading = false,
  lowStock,
  showLowStockOnly,
  onToggleLowStock,
  categories,
}: InventoryHeroProps) {
  const { t } = useTranslation("owner");
  const shares = computeCategoryShares(categories, 4);
  const units = totals?.units ?? 0;
  const packs = totals?.packs ?? 0;
  const lines = totals?.lines ?? 0;
  const missingPack = totals?.missing_pack_size ?? 0;
  const hasLowStock = lowStock > 0;

  const legendPercent = (share: number) => {
    const rounded = Math.round(share * 100);
    if (rounded === 0 && share > 0) return "<1%";
    return `${rounded}%`;
  };

  const legendLabel = (category: string) => {
    if (category === OTHER_CATEGORY) return t("inventory.otherCategory");
    if (category === "—") return t("inventory.categoryNone");
    return category;
  };

  const sliceClass = (index: number, category: string) =>
    category === OTHER_CATEGORY
      ? OTHER_CLASS
      : SLICE_CLASSES[index % SLICE_CLASSES.length];

  return (
    <section
      aria-label={t("inventory.heroValueLabel")}
      className="relative h-full overflow-hidden rounded-3xl border border-line-accent/30 bg-gradient-to-br from-accent-800 via-accent-600 to-accent-700 text-white shadow-glow"
    >
      {/* Ambient decoration */}
      <div
        aria-hidden
        className="pointer-events-none absolute -end-24 -top-28 h-80 w-80 rounded-full bg-white/10 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -start-20 bottom-[-4rem] h-64 w-64 rounded-full bg-black/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage: DOT_GRID_IMAGE,
          backgroundSize: "22px 22px",
        }}
      />
      <Package
        aria-hidden
        size={210}
        strokeWidth={1}
        className="pointer-events-none absolute -bottom-8 -end-8 rotate-12 text-white/10"
      />

      <div className="relative grid h-full gap-6 p-5 sm:p-6 lg:grid-cols-12 lg:gap-8 lg:p-7">
        {/* Left: headline number + composition */}
        <div className="flex flex-col justify-between gap-6 lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-label-sm font-black uppercase tracking-[0.22em] text-white/70">
              <Package size={13} strokeWidth={2.5} aria-hidden />
              {t("inventory.heroValueLabel")}
              {/*
                Scope pill. The money here comes from `/products/summary`
                without a search term, so it describes the WHOLE catalogue --
                exactly like the insights panel next to it. The list below may
                be filtered, and this pill is what says so.
              */}
              <span className="rounded-full border border-white/25 bg-black/20 px-2 py-0.5 text-label-sm font-black tracking-normal text-white/80">
                {t("inventory.scopeCatalogue")}
              </span>
            </div>
            {loading ? (
              <div
                aria-hidden
                className="mt-3 h-12 w-56 animate-pulse rounded-2xl bg-white/15 sm:h-14 sm:w-80"
              />
            ) : (
              <p
                className="mt-3 whitespace-nowrap font-display text-3xl font-black leading-none tracking-tight tabular-nums sm:text-4xl 2xl:text-5xl"
                dir="ltr"
              >
                {formatCurrency(value)}
              </p>
            )}
            {loading ? (
              <div
                aria-hidden
                className="mt-3 h-4 w-64 animate-pulse rounded-lg bg-white/10"
              />
            ) : (
              <p className="mt-2.5 text-xs font-bold text-white/80 sm:text-sm">
                {t("inventory.stockCost")}:{" "}
                <span className="tabular-nums" dir="ltr">
                  {formatCurrency(cost)}
                </span>
                <span className="mx-2 opacity-50" aria-hidden>
                  |
                </span>
                {t("inventory.heroLines", { count: countOption(lines) })}
              </p>
            )}
            {missingPack > 0 && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/25 px-2.5 py-1 text-label-sm font-bold text-white/90 backdrop-blur-sm">
                <AlertTriangle size={11} strokeWidth={2.5} aria-hidden />
                {t("inventory.heroMissingPack", { count: countOption(missingPack) })}
              </p>
            )}
          </div>

          <div>
            <p className="mb-2 text-label-sm font-bold uppercase tracking-[0.18em] text-white/60">
              {t("inventory.heroDistribution")}
            </p>
            {shares.length > 0 ? (
              <>
                <div
                  role="img"
                  aria-label={shares
                    .map(
                      (share) =>
                        `${legendLabel(share.category)}: ${legendPercent(share.share)}`,
                    )
                    .join(", ")}
                  className="flex h-2.5 w-full overflow-hidden rounded-full bg-black/30"
                >
                  {shares.map((share, index) => (
                    <div
                      key={share.category}
                      className={cn(
                        "h-full first:rounded-s-full last:rounded-e-full",
                        sliceClass(index, share.category),
                      )}
                      style={{
                        width: `${Math.max(share.share * 100, 0.5)}%`,
                      }}
                    />
                  ))}
                </div>
                <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-label-sm font-bold text-white/85">
                  {shares.map((share, index) => (
                    <li key={share.category} className="flex items-center gap-1.5">
                      <span
                        aria-hidden
                        className={cn(
                          "h-2 w-2 rounded-full",
                          sliceClass(index, share.category),
                        )}
                      />
                      <span className="max-w-[9rem] truncate" title={legendLabel(share.category)}>
                        {legendLabel(share.category)}
                      </span>
                      <span className="tabular-nums text-white/60">
                        {legendPercent(share.share)}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-[11px] font-bold text-white/60">
                {t("inventory.heroDistributionEmpty")}
              </p>
            )}
          </div>
        </div>

        {/* Right: shelf facts + the low-stock filter, same surface */}
        <div className="flex flex-col justify-between gap-2 lg:col-span-5">
          <HeroStat
            icon={<Layers size={17} strokeWidth={2.2} aria-hidden />}
            label={t("inventory.statUnits")}
            value={formatCount(units, 0)}
            loading={loading || !totals}
          />
          <HeroStat
            icon={<Boxes size={17} strokeWidth={2.2} aria-hidden />}
            label={t("inventory.statPacks")}
            value={formatCount(packs)}
            loading={loading || !totals}
          />
          <button
            type="button"
            onClick={onToggleLowStock}
            aria-pressed={showLowStockOnly}
            aria-label={t("inventory.showLowStockOnly")}
            className={cn(
              "group flex flex-1 items-center gap-3 rounded-2xl border p-3.5 text-start backdrop-blur-sm transition-all duration-base ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 motion-reduce:transition-none",
              showLowStockOnly
                ? "border-warning/70 bg-warning/20 ring-2 ring-warning/50"
                : hasLowStock
                  ? "border-warning/40 bg-warning/10 hover:bg-warning/15"
                  : "border-white/15 bg-white/10 hover:bg-white/15",
            )}
          >
            <span
              className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors",
                showLowStockOnly || hasLowStock
                  ? "bg-warning/90 text-zinc-950"
                  : "bg-white/15 text-white",
              )}
            >
              <AlertTriangle size={18} strokeWidth={2.2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-2xl font-black leading-none tabular-nums">
                {formatCount(lowStock, 0)}
              </span>
              <span className="mt-1 block text-label-sm font-black uppercase tracking-[0.16em] text-white/70">
                {t("inventory.needsSupplyInResults")}
              </span>
            </span>
            <span
              aria-hidden
              className={cn(
                "flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[8px] font-black uppercase tracking-wide transition-colors",
                showLowStockOnly
                  ? "border-white/40 bg-white/20 text-white"
                  : "border-white/25 bg-black/20 text-white/85 group-hover:border-white/40",
              )}
            >
              {showLowStockOnly ? (
                <X size={9} strokeWidth={3} />
              ) : (
                <Filter size={9} strokeWidth={3} />
              )}
              {showLowStockOnly
                ? t("inventory.showAllProducts")
                : t("inventory.showLowStockOnly")}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}

function HeroStat({
  icon,
  label,
  value,
  loading = false,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  loading?: boolean;
}) {
  return (
    <div className="flex flex-1 items-center gap-3 rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        {loading ? (
          <div aria-hidden className="h-6 w-20 animate-pulse rounded-lg bg-white/15" />
        ) : (
          <span className="block font-display text-2xl font-black leading-none tabular-nums">
            {value}
          </span>
        )}
        <span className="mt-1 block text-label-sm font-black uppercase tracking-[0.16em] text-white/60">
          {label}
        </span>
      </span>
    </div>
  );
}

export default InventoryHero;
