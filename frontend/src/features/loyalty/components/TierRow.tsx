import { Percent, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/core/utils";
import type { LoyaltyTier } from "@/types/loyalty";
import { LOYALTY_LIMITS, LOYALTY_TIER_COLORS } from "@/features/loyalty/utils/loyaltyHelpers";
import type { LoyaltyTierField } from "@/features/loyalty/hooks/useLoyaltySettings";

interface TierRowProps {
  tier: LoyaltyTier;
  index: number;
  canRemove: boolean;
  onChange: (index: number, field: LoyaltyTierField, value: string | number) => void;
  onRemove: (index: number) => void;
}

const labelCls = "text-[11px] font-bold text-content-secondary";

export function TierRow({ tier, index, canRemove, onChange, onRemove }: TierRowProps) {
  const { t } = useTranslation("owner");

  return (
    <div className="group rounded-2xl border border-line bg-sunken/30 p-4 transition-colors hover:border-line-strong/60">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end">
        <div className="min-w-0 flex-1 space-y-1.5">
          <label className={labelCls} htmlFor={`loyalty-tier-name-${index}`}>
            {t("loyalty.tierName")}
          </label>
          <div className="flex items-center gap-2">
            <span
              className={cn("h-3 w-3 shrink-0 rounded-full ring-2 ring-white/70 dark:ring-white/10", tier.color || "bg-accent")}
              aria-hidden="true"
            />
            <Input
              id={`loyalty-tier-name-${index}`}
              value={tier.name}
              maxLength={LOYALTY_LIMITS.tierNameMax}
              onChange={(e) => onChange(index, "name", e.target.value)}
              className="h-11 rounded-xl bg-raised font-bold"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] xl:w-[420px]">
          <div className="space-y-1.5">
            <label className={labelCls} htmlFor={`loyalty-tier-visits-${index}`}>
              {t("loyalty.tierVisits")}
            </label>
            <Input
              id={`loyalty-tier-visits-${index}`}
              type="number"
              min={0}
              step={1}
              value={tier.min_visits}
              onChange={(e) => onChange(index, "min_visits", Number(e.target.value))}
              className="h-11 rounded-xl bg-raised font-bold tabular-nums"
            />
          </div>

          <div className="space-y-1.5">
            <label className={labelCls} htmlFor={`loyalty-tier-discount-${index}`}>
              {t("loyalty.tierDiscount")}
            </label>
            <div className="relative">
              <Percent className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary" size={14} />
              <Input
                id={`loyalty-tier-discount-${index}`}
                type="number"
                min={0}
                max={LOYALTY_LIMITS.discountMax}
                step={0.5}
                value={tier.discount_percent}
                onChange={(e) => onChange(index, "discount_percent", Number(e.target.value))}
                className="h-11 rounded-xl bg-raised ps-9 font-bold tabular-nums"
              />
            </div>
          </div>

          <div className="col-span-2 space-y-1.5 sm:col-span-1">
            <span className={labelCls}>{t("loyalty.tierColor")}</span>
            <div className="flex h-11 items-center gap-1.5 rounded-xl border border-line bg-raised px-2">
              {LOYALTY_TIER_COLORS.map((c) => {
                const active = tier.color === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    title={t(`loyalty.${c.key}`)}
                    aria-label={t(`loyalty.${c.key}`)}
                    aria-pressed={active}
                    onClick={() => onChange(index, "color", c.value)}
                    className={cn(
                      "h-6 w-6 rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                      c.value,
                      active ? "scale-110 ring-2 ring-accent ring-offset-2 ring-offset-raised" : "opacity-70 hover:opacity-100",
                    )}
                  />
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex justify-end xl:pb-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0 rounded-xl text-danger hover:bg-danger/10"
            onClick={() => onRemove(index)}
            disabled={!canRemove}
            aria-label={t("loyalty.removeTier")}
            title={canRemove ? t("loyalty.removeTier") : t("loyalty.tierDeleteBlocked")}
          >
            <Trash2 size={18} />
          </Button>
        </div>
      </div>
    </div>
  );
}
