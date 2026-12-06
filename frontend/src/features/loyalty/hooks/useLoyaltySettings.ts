import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";

import { businessSettingsService } from "@/services/businessSettingsService";
import { getApiErrorMessage } from "@/lib/core/utils";
import type { LoyaltySettings } from "@/types/loyalty";
import {
  DEFAULT_LOYALTY_SETTINGS,
  LOYALTY_LIMITS,
  normalizeLoyaltySettings,
  toLoyaltyPayload,
  validateLoyaltySettings,
} from "@/features/loyalty/utils/loyaltyHelpers";

export interface LoyaltyImpactPreview {
  customersWithPoints: number;
  totalPoints: string;
  currentRedemptionRate: string;
  newRedemptionRate: string;
  currentValueEgp: string;
  newValueEgp: string;
  valueDeltaEgp: string;
  pointsExpiringCustomers: number;
  [key: string]: unknown;
}

export type LoyaltyTierField = "name" | "min_visits" | "discount_percent" | "color";
export type LoyaltyRuleField = "points_per_egp" | "redemption_rate" | "points_expiry_months";

function cloneSettings(value: LoyaltySettings): LoyaltySettings {
  return JSON.parse(JSON.stringify(value)) as LoyaltySettings;
}

export function useLoyaltySettings() {
  const { t } = useTranslation("owner");
  const [settings, setSettings] = useState<LoyaltySettings>(DEFAULT_LOYALTY_SETTINGS);
  const [initial, setInitial] = useState<LoyaltySettings>(DEFAULT_LOYALTY_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const fetchSettings = useCallback(async () => {
    try {
      setLoading(true);
      const data = (await businessSettingsService.get()) as Record<string, unknown> | null;
      const raw = data?.loyalty_settings ?? data?.loyaltySettings;
      const normalized = raw ? normalizeLoyaltySettings(raw) : DEFAULT_LOYALTY_SETTINGS;
      const snapshot = cloneSettings(normalized);
      setSettings(snapshot);
      setInitial(cloneSettings(snapshot));
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("loyalty.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const dirty = useMemo(() => JSON.stringify(settings) !== JSON.stringify(initial), [settings, initial]);

  const save = useCallback(async () => {
    const error = validateLoyaltySettings(settings, t);
    if (error) {
      toast.error(error);
      return false;
    }
    try {
      setSaving(true);
      await businessSettingsService.update(toLoyaltyPayload(settings));
      setInitial(cloneSettings(settings));
      toast.success(t("loyalty.saved"));
      return true;
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("loyalty.saveFailed")));
      return false;
    } finally {
      setSaving(false);
    }
  }, [settings, t]);

  const previewImpact = useCallback(async (): Promise<LoyaltyImpactPreview | null> => {
    try {
      const data = (await businessSettingsService.previewLoyalty({
        points_per_egp: settings.points_per_egp,
        redemption_rate: settings.redemption_rate,
        points_expiry_months: settings.points_expiry_months,
      })) as LoyaltyImpactPreview | null;
      return data;
    } catch {
      return null;
    }
  }, [settings.points_per_egp, settings.redemption_rate, settings.points_expiry_months]);

  const setEnabled = useCallback((enabled: boolean) => {
    setSettings((s) => ({ ...s, enabled }));
  }, []);

  const setRule = useCallback((field: LoyaltyRuleField, value: number) => {
    setSettings((s) => ({ ...s, [field]: value }));
  }, []);

  const updateTier = useCallback((index: number, field: LoyaltyTierField, value: string | number) => {
    setSettings((s) => ({
      ...s,
      tiers: s.tiers.map((tier, i) => (i === index ? { ...tier, [field]: value } : tier)),
    }));
  }, []);

  const addTier = useCallback(() => {
    setSettings((s) => {
      if (s.tiers.length >= LOYALTY_LIMITS.tiersMax) {
        toast.error(t("loyalty.maxTiersReached"));
        return s;
      }
      const lastVisits = s.tiers.length ? Number(s.tiers[s.tiers.length - 1].min_visits) || 0 : 0;
      const palette = ["bg-indigo-500", "bg-emerald-500", "bg-rose-500", "bg-sky-500", "bg-violet-500", "bg-orange-600"];
      const color = palette[s.tiers.length % palette.length];
      return {
        ...s,
        tiers: [
          ...s.tiers,
          {
            name: t("loyalty.addTier"),
            min_visits: lastVisits + 10,
            discount_percent: Math.min(15, LOYALTY_LIMITS.discountMax),
            color,
          },
        ],
      };
    });
  }, [t]);

  const removeTier = useCallback((index: number) => {
    setSettings((s) => ({ ...s, tiers: s.tiers.filter((_, i) => i !== index) }));
  }, []);

  const resetDefaults = useCallback(() => {
    setSettings(cloneSettings(DEFAULT_LOYALTY_SETTINGS));
  }, []);

  return {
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
    reload: fetchSettings,
    resetDefaults,
  };
}
