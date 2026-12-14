import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Clock3,
  Coins,
  Gift,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trophy,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { PageHeader, PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import { SaveBar, SettingsSection } from "@/features/settings";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import type { LoyaltyImpactPreview } from "@/features/loyalty/hooks/useLoyaltySettings";
import { PreviewCard, TierRow, LoyaltyLedgerCard, LOYALTY_LIMITS, useLoyaltySettings } from "@/features/loyalty";
import { cn } from "@/lib/core/utils";

const labelCls = "text-[11px] font-bold text-content-secondary";
const hintCls = "text-[11px] font-medium leading-relaxed text-content-secondary";

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  tone = "default",
}: {
  icon: typeof Trophy;
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "success" | "warning";
}) {
  return (
    <PremiumCard hoverable={false} className="p-4">
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
            tone === "success" && "border-success/20 bg-success/10 text-success",
            tone === "warning" && "border-warning/20 bg-warning/10 text-warning",
            tone === "default" && "border-line bg-sunken text-content-secondary",
          )}
        >
          <Icon size={18} />
        </div>
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-content-secondary">{label}</div>
          <div className="mt-1 text-lg font-black tabular-nums text-content">{value}</div>
          {hint ? <div className="mt-0.5 text-[11px] font-medium text-content-tertiary">{hint}</div> : null}
        </div>
      </div>
    </PremiumCard>
  );
}

export default function LoyaltySettingsPanel({ embedded = false, onDirtyChange }: { embedded?: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const { t } = useTranslation("owner");
  const {
    settings,
    loading,
    saving,
    dirty,
    setEnabled,
    setRule,
    updateTier,
    addTier,
    removeTier,
    save,
    previewImpact,
    draftAvailable,
    restoreDraft,
    discardDraft,
    resetDefaults,
  } = useLoyaltySettings();

  const [impact, setImpact] = useState<LoyaltyImpactPreview | null>(null);

  // Show the balance impact before committing rate changes: existing
  // points are revalued immediately, and a shortened expiry can void
  // balances on the next sweep. No holders -> save directly.
  const handleSaveClick = async () => {
    const preview = await previewImpact();
    if (preview && preview.customersWithPoints > 0) {
      setImpact(preview);
      return;
    }
    void save();
  };

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const maxDiscount = useMemo(
    () => settings.tiers.reduce((max, tier) => Math.max(max, Number(tier.discount_percent) || 0), 0),
    [settings.tiers],
  );

  const alerts = useMemo(() => {
    const items: Array<{ tone: "info" | "warning"; title: string; desc: string; icon: typeof AlertTriangle }> = [];
    items.push({
      tone: "info",
      title: t("loyalty.redemptionNotLiveTitle"),
      desc: t("loyalty.redemptionNotLiveDesc"),
      icon: Coins,
    });
    if (maxDiscount >= 20) {
      items.push({
        tone: "warning",
        title: t("loyalty.highDiscountTitle"),
        desc: t("loyalty.highDiscountDesc", { max: maxDiscount }),
        icon: AlertTriangle,
      });
    }
    if (settings.points_expiry_months === 0) {
      items.push({
        tone: "warning",
        title: t("loyalty.expiryOffTitle"),
        desc: t("loyalty.expiryOffDesc"),
        icon: Clock3,
      });
    }
    return items;
  }, [maxDiscount, settings.points_expiry_months, t]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-20 animate-pulse rounded-2xl border border-line bg-sunken" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SkeletonCard variant="content" />
          <SkeletonCard variant="content" />
          <SkeletonCard variant="content" />
          <SkeletonCard variant="content" />
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <SkeletonCard variant="content" className="xl:col-span-8" />
          <div className="space-y-6 xl:col-span-4">
            <SkeletonCard variant="content" />
            <SkeletonCard variant="content" />
          </div>
        </div>
      </div>
    );
  }

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2">
        <span className="text-xs font-black text-content hidden sm:inline">{t("loyalty.systemStatus")}</span>
        <Switch checked={settings.enabled} onCheckedChange={setEnabled} aria-label={t("loyalty.systemStatus")} />
        <Badge variant={settings.enabled ? "success" : "secondary"} className="rounded-full text-[11px]">
          {settings.enabled ? t("loyalty.active") : t("loyalty.inactive")}
        </Badge>
      </div>
      <Button variant="outline" className="h-10 rounded-xl font-bold" onClick={resetDefaults} type="button">
        <RotateCcw size={15} /> {t("loyalty.resetDefaults")}
      </Button>
      <Button className="h-10 rounded-xl font-black" loading={saving} onClick={() => void handleSaveClick()} type="button">
        <Save size={15} /> {t("loyalty.saveChanges")}
      </Button>
    </div>
  );

  return (
    <div className={cn("space-y-6", !embedded && "animate-in fade-in slide-in-from-bottom-4")}>
      {!embedded ? (
        <PageHeader
          title={t("loyalty.title")}
          subtitle={t("loyalty.subtitle")}
          badge={t("loyalty.badge")}
          icon={Trophy}
          actions={headerActions}
        />
      ) : (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-4 shadow-elev1 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-accent"
              aria-hidden="true"
            >
              <Trophy size={18} />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-[15px] font-bold leading-snug text-content">
                {t("loyalty.title")}
              </h3>
              <p className="mt-0.5 text-[13px] leading-relaxed text-content-secondary">
                {t("loyalty.systemStatusDesc")}
              </p>
              {dirty ? (
                <p className="mt-1 text-xs font-bold text-warning-content">
                  <span className="me-1.5 inline-block h-2 w-2 rounded-full bg-warning align-middle" aria-hidden="true" />
                  {t("loyalty.dirtyHint")}
                </p>
              ) : null}
            </div>
          </div>
          {headerActions}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={ShieldCheck}
          label={t("loyalty.systemStatus")}
          value={settings.enabled ? t("loyalty.activeProgram") : t("loyalty.inactiveProgram")}
          hint={dirty ? t("loyalty.dirtyHint") : t("loyalty.allGood")}
          tone={settings.enabled ? "success" : "warning"}
        />
        <StatCard icon={Trophy} label={t("loyalty.tiersConfigured")} value={String(settings.tiers.length)} hint={t("loyalty.tiersCount", { count: settings.tiers.length })} />
        <StatCard icon={Sparkles} label={t("loyalty.earnRateShort")} value={String(settings.points_per_egp)} hint={t("loyalty.perEgp")} />
        <StatCard
          icon={Clock3}
          label={t("loyalty.expiryShort")}
          value={settings.points_expiry_months > 0 ? t("loyalty.monthsCount", { count: settings.points_expiry_months }) : t("loyalty.noExpiry")}
          hint={settings.points_expiry_months > 0 ? t("loyalty.expiryMonths") : t("loyalty.expiryOffTitle")}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <SettingsSection
          id="loyalty-section-tiers"
          icon={Trophy}
          className="xl:col-span-8"
          title={t("loyalty.tiersTitle")}
          subtitle={t("loyalty.tiersSubtitle")}
          actions={
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="rounded-xl tabular-nums">
                {t("loyalty.tiersCount", { count: settings.tiers.length })}
              </Badge>
            </div>
          }
        >
          <div className="space-y-3">
            {settings.tiers.map((tier, idx) => (
              <TierRow
                key={idx}
                tier={tier}
                index={idx}
                canRemove={idx > 0}
                onChange={updateTier}
                onRemove={removeTier}
              />
            ))}
            <Button
              variant="outline"
              className="h-12 w-full rounded-xl border-dashed font-black hover:border-accent hover:bg-accent/5 hover:text-accent"
              onClick={addTier}
              type="button"
            >
              <Plus size={16} /> {t("loyalty.addTier")}
            </Button>
          </div>
        </SettingsSection>

        <div className="space-y-6 xl:col-span-4">
          <SettingsSection
            id="loyalty-section-rules"
            icon={SlidersHorizontal}
            title={t("loyalty.rulesTitle")}
            subtitle={t("loyalty.rulesSubtitle")}
          >
            <div className="space-y-5">
              <p className={hintCls}>{t("loyalty.rulesHint")}</p>

              <div className="space-y-1.5">
                <label className={labelCls} htmlFor="loyalty-earn-rate">{t("loyalty.earnRate")}</label>
                <Input
                  id="loyalty-earn-rate"
                  type="number"
                  step="0.01"
                  min={LOYALTY_LIMITS.pointsPerEgpMin}
                  max={LOYALTY_LIMITS.pointsPerEgpMax}
                  value={settings.points_per_egp}
                  onChange={(e) => setRule("points_per_egp", Number(e.target.value))}
                  className="h-11 rounded-xl font-black tabular-nums"
                />
                <p className={hintCls}>{t("loyalty.earnRateHint")}</p>
              </div>

              <div className="space-y-1.5">
                <label className={labelCls} htmlFor="loyalty-redeem-rate">{t("loyalty.redeemValue")}</label>
                <Input
                  id="loyalty-redeem-rate"
                  type="number"
                  step="0.1"
                  min={LOYALTY_LIMITS.redemptionMin}
                  max={LOYALTY_LIMITS.redemptionMax}
                  value={settings.redemption_rate}
                  onChange={(e) => setRule("redemption_rate", Number(e.target.value))}
                  className="h-11 rounded-xl font-black tabular-nums"
                />
                <p className={hintCls}>{t("loyalty.redeemValueHint")}</p>
              </div>

              <div className="space-y-1.5">
                <label className={labelCls} htmlFor="loyalty-expiry">{t("loyalty.expiryMonths")}</label>
                <Input
                  id="loyalty-expiry"
                  type="number"
                  min={0}
                  max={LOYALTY_LIMITS.expiryMonthsMax}
                  step={1}
                  value={settings.points_expiry_months}
                  onChange={(e) => setRule("points_expiry_months", Number(e.target.value))}
                  className="h-11 rounded-xl font-black tabular-nums"
                />
                <p className={hintCls}>{t("loyalty.expiryHint")}</p>
              </div>

            </div>
          </SettingsSection>

          <PreviewCard settings={settings} />
        </div>
      </div>

      {draftAvailable && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border border-warning-line bg-warning-bg px-4 py-3 sm:flex-row sm:items-center"
        >
          <p className="flex-1 text-xs font-black text-warning">{t("loyalty.draftFound")}</p>
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={restoreDraft} className="h-9 rounded-xl px-4 text-xs font-black">
              {t("loyalty.draftRestore")}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={discardDraft} className="h-9 rounded-xl px-4 text-xs font-black">
              {t("loyalty.draftDiscard")}
            </Button>
          </div>
        </div>
      )}

      <SettingsSection
        id="loyalty-section-safety"
        icon={ShieldCheck}
        title={t("loyalty.safetyTitle")}
        subtitle={t("loyalty.safetySubtitle")}
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {alerts.map((alert) => {
            const Icon = alert.icon;
            const warning = alert.tone === "warning";
            return (
              <div
                key={alert.title}
                className={cn(
                  "rounded-2xl border px-4 py-3",
                  warning ? "border-warning/20 bg-warning/5" : "border-info/20 bg-info/5",
                )}
              >
                <div className="flex items-start gap-2.5">
                  <Icon size={16} className={cn("mt-0.5 shrink-0", warning ? "text-warning" : "text-info")} />
                  <div>
                    <div className="text-sm font-black text-content">{alert.title}</div>
                    <p className="mt-1 text-[11px] font-medium leading-relaxed text-content-secondary">{alert.desc}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line/60 pt-4 text-[11px] font-bold text-content-secondary">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck size={14} className="text-success" /> {t("loyalty.autoCalcNote")}</span>
          <span className="inline-flex items-center gap-1.5"><Gift size={14} className="text-accent" /> {t("loyalty.vipNote")}</span>
          <span className="inline-flex items-center gap-1.5"><Activity size={14} className="text-info" /> {t("loyalty.discountsNote")}</span>
        </div>
      </SettingsSection>

      <LoyaltyLedgerCard />

      {dirty && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSaveClick();
          }}
        >
          <SaveBar
            statusText={t("loyalty.dirtyHint")}
            dirtyCount={1}
            canSave={!saving}
            canRevert={false}
            saving={saving}
            onRevert={() => {}}
          />
        </form>
      )}

      <ConfirmDialog
        open={Boolean(impact)}
        onOpenChange={(open) => !open && setImpact(null)}
        title={t("loyalty.impactTitle")}
        description={t("loyalty.impactDesc")}
        confirmText={t("loyalty.saveChanges")}
        cancelText={t("loyalty.impactCancel")}
        loading={saving}
        onConfirm={async () => {
          const ok = await save();
          if (ok) setImpact(null);
        }}
      >
        {impact && (
          <ul className="mt-3 space-y-1.5 text-sm font-bold text-content-secondary">
            <li>{t("loyalty.impactCustomers", { count: impact.customersWithPoints })}</li>
            <li>{t("loyalty.impactNewValue", { value: impact.newValueEgp })}</li>
            <li>{t("loyalty.impactExpiring", { count: impact.pointsExpiringCustomers })}</li>
          </ul>
        )}
      </ConfirmDialog>
    </div>
  );
}
