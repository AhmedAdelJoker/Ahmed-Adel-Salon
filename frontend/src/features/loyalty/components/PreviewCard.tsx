import { useMemo, useState } from "react";
import { Calculator, Coins, Crown, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/ui/input";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { cn, formatCurrency, formatNumber } from "@/lib/core/utils";
import type { LoyaltySettings } from "@/types/loyalty";
import {
  LOYALTY_PREVIEW,
  pointsForAmount,
  tierForVisits,
  valueForPoints,
} from "@/features/loyalty/utils/loyaltyHelpers";

function trimNum(n: number): string {
  return Number.isInteger(n) ? formatNumber(n) : String(Number(n.toFixed(1)));
}

interface PreviewCardProps {
  settings: LoyaltySettings;
}

export function PreviewCard({ settings }: PreviewCardProps) {
  const { t } = useTranslation("owner");
  const [amount, setAmount] = useState<number>(LOYALTY_PREVIEW.amount);
  const [visits, setVisits] = useState<number>(LOYALTY_PREVIEW.visits);

  const points = useMemo(() => pointsForAmount(settings, Math.max(0, amount || 0)), [settings, amount]);
  const value = useMemo(() => valueForPoints(settings, points), [settings, points]);
  const tier = useMemo(() => tierForVisits(settings, Math.max(0, Math.floor(visits || 0))), [settings, visits]);
  const ladder = useMemo(() => [...settings.tiers].sort((a, b) => a.min_visits - b.min_visits), [settings.tiers]);

  return (
    <PremiumCard hoverable={false} className="space-y-5">
      <div>
        <div className="flex items-center gap-2 text-sm font-black text-content">
          <Calculator size={16} className="text-accent" />
          {t("loyalty.previewTitle")}
        </div>
        <p className="mt-1 text-[11px] font-medium text-content-secondary">{t("loyalty.previewSubtitle")}</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1.5">
          <span className="text-[11px] font-bold text-content-secondary">{t("loyalty.previewInvoice")}</span>
          <Input
            type="number"
            min={0}
            step={10}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            className="h-10 rounded-xl font-bold tabular-nums"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-[11px] font-bold text-content-secondary">{t("loyalty.previewVisits")}</span>
          <Input
            type="number"
            min={0}
            step={1}
            value={visits}
            onChange={(e) => setVisits(Number(e.target.value))}
            className="h-10 rounded-xl font-bold tabular-nums"
          />
        </label>
      </div>

      <div className="grid gap-2">
        <div className="flex items-center justify-between rounded-xl bg-sunken/60 px-3 py-2.5">
          <span className="flex items-center gap-2 text-[11px] font-bold text-content-secondary">
            <Sparkles size={14} className="text-accent" /> {t("loyalty.previewPointsEarned")}
          </span>
          <span className="text-sm font-black tabular-nums text-content">{trimNum(points)}</span>
        </div>
        <div className="flex items-center justify-between rounded-xl bg-sunken/60 px-3 py-2.5">
          <span className="flex items-center gap-2 text-[11px] font-bold text-content-secondary">
            <Coins size={14} className="text-success" /> {t("loyalty.previewRedeemValue")}
          </span>
          <span className="text-sm font-black tabular-nums text-content">{formatCurrency(value)}</span>
        </div>
        <div className="flex items-center justify-between rounded-xl bg-sunken/60 px-3 py-2.5">
          <span className="flex items-center gap-2 text-[11px] font-bold text-content-secondary">
            <Crown size={14} className="text-warning" /> {t("loyalty.previewTier")}
          </span>
          <span className={cn("text-sm font-black", tier ? "text-content" : "text-content-secondary")}>
            {tier ? `${tier.name} • ${trimNum(tier.discount_percent)}%` : t("loyalty.previewNoTier")}
          </span>
        </div>
      </div>

      <p className="text-[11px] font-medium leading-relaxed text-content-secondary">
        {settings.points_expiry_months > 0
          ? t("loyalty.previewExpiryNote", { count: settings.points_expiry_months })
          : t("loyalty.previewNoExpiryNote")}
      </p>

      <div className="space-y-2 border-t border-line/60 pt-4">
        <div className="text-[10px] font-bold uppercase tracking-wider text-content-tertiary">{t("loyalty.ladderTitle")}</div>
        <div className="flex flex-wrap gap-1.5">
          {ladder.map((item) => (
            <span
              key={`${item.name}-${item.min_visits}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-1 text-[10px] font-bold tabular-nums text-content-secondary"
            >
              <span className={cn("h-2 w-2 rounded-full", item.color || "bg-accent")} aria-hidden="true" />
              {item.min_visits}+ {item.name}
              {item.discount_percent > 0 ? ` • ${item.discount_percent}%` : ""}
            </span>
          ))}
        </div>
      </div>
    </PremiumCard>
  );
}
