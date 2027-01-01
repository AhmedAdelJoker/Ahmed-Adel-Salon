import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { useForm, useWatch, type FieldErrors, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { businessSettingsService } from "@/services/businessSettingsService";
import {
  useBusinessSettingsQuery,
  useInvalidateBusinessSettings,
} from "@/features/business-settings/hooks/useBusinessSettingsQuery";
import { getApiErrorMessage } from "@/lib/core/utils";
import type { LoyaltySettings } from "@/types/loyalty";
import {
  DEFAULT_LOYALTY_SETTINGS,
  LOYALTY_LIMITS,
  normalizeLoyaltySettings,
  toLoyaltyPayload,
} from "@/features/loyalty/utils/loyaltyHelpers";
import { buildLoyaltySettingsSchema } from "@/features/loyalty/schemas/loyaltySettings";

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

const LOYALTY_DRAFT_STORAGE_KEY = "salonpro:loyalty-draft:v1";

function cloneSettings(value: LoyaltySettings): LoyaltySettings {
  return JSON.parse(JSON.stringify(value)) as LoyaltySettings;
}

/** First resolver message in the legacy validator's order (tiers, then rates). */
function firstLoyaltyError(errors: FieldErrors<LoyaltySettings>): string | undefined {
  const asRecord = (value: unknown): Record<string, unknown> | undefined =>
    value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
  const messageOf = (value: unknown): string | undefined => {
    const msg = asRecord(value)?.message;
    return typeof msg === "string" && msg ? msg : undefined;
  };

  const tiersError = errors.tiers as unknown;
  const rootMessage =
    messageOf(asRecord(tiersError)?.root) ?? messageOf(tiersError);
  if (rootMessage && !Array.isArray(tiersError)) return rootMessage;
  if (Array.isArray(tiersError)) {
    for (const tierError of tiersError) {
      const record = asRecord(tierError);
      if (!record) continue;
      for (const field of ["name", "min_visits", "discount_percent", "color"]) {
        const message = messageOf(record[field]);
        if (message) return message;
      }
    }
    const arrayRoot = messageOf(asRecord(tiersError)?.root);
    if (arrayRoot) return arrayRoot;
  }
  return (
    messageOf(errors.points_per_egp) ??
    messageOf(errors.redemption_rate) ??
    messageOf(errors.points_expiry_months) ??
    messageOf(errors.enabled)
  );
}

export function useLoyaltySettings() {
  const { t, i18n } = useTranslation("owner");
  const [initial, setInitial] = useState<LoyaltySettings>(DEFAULT_LOYALTY_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draftAvailable, setDraftAvailable] = useState<LoyaltySettings | null>(null);

  // RHF owns the editable copy (controlled via useWatch); the hook keeps the
  // same `settings`/`setSettings` pair every consumer already uses, so the
  // tier/rule mutators below and the draft flow are unchanged.
  const loyaltyResolver = useMemo(
    () =>
      zodResolver(buildLoyaltySettingsSchema(t)) as unknown as Resolver<
        LoyaltySettings,
        LoyaltySettings,
        LoyaltySettings
      >,
    [t, i18n.language],
  );
  const form = useForm<LoyaltySettings>({
    defaultValues: DEFAULT_LOYALTY_SETTINGS,
    resolver: loyaltyResolver,
    mode: "onSubmit",
    reValidateMode: "onSubmit",
  });
  const watchedSettings = useWatch({ control: form.control });
  const settings = {
    ...cloneSettings(DEFAULT_LOYALTY_SETTINGS),
    ...(watchedSettings ?? {}),
  } as unknown as LoyaltySettings;
  const setSettings = useCallback<Dispatch<SetStateAction<LoyaltySettings>>>(
    (action) => {
      const current = form.getValues();
      const next =
        typeof action === "function"
          ? (action as (prev: LoyaltySettings) => LoyaltySettings)(current)
          : action;
      form.reset(cloneSettings(next));
    },
    [form],
  );

  const settingsQuery = useBusinessSettingsQuery();
  const invalidateSettings = useInvalidateBusinessSettings();
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!settingsQuery.data || loadedRef.current) return;
    loadedRef.current = true;
    const data = settingsQuery.data as Record<string, unknown>;
    const raw = data?.loyalty_settings ?? data?.loyaltySettings;
    const normalized = raw ? normalizeLoyaltySettings(raw) : DEFAULT_LOYALTY_SETTINGS;
    const snapshot = cloneSettings(normalized);
    setSettings(snapshot);
    setInitial(cloneSettings(snapshot));
    setLoading(false);
    try {
      const rawDraft = window.localStorage.getItem(LOYALTY_DRAFT_STORAGE_KEY);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft) as { settings?: unknown };
        const draftSettings = parsed.settings
          ? normalizeLoyaltySettings(parsed.settings)
          : null;
        if (draftSettings && JSON.stringify(draftSettings) !== JSON.stringify(snapshot)) {
          setDraftAvailable(cloneSettings(draftSettings));
        } else {
          window.localStorage.removeItem(LOYALTY_DRAFT_STORAGE_KEY);
        }
      }
    } catch {
      /* corrupt draft ignored */
    }
  }, [settingsQuery.data]);

  useEffect(() => {
    if (settingsQuery.isError && !loadedRef.current) {
      toast.error(getApiErrorMessage(settingsQuery.error, t("loyalty.loadFailed")));
      setLoading(false);
    }
  }, [settingsQuery.isError, settingsQuery.error, t]);

  const fetchSettings = useCallback(async () => {
    loadedRef.current = false;
    setLoading(true);
    await settingsQuery.refetch();
  }, [settingsQuery]);

  const dirty = useMemo(() => JSON.stringify(settings) !== JSON.stringify(initial), [settings, initial]);

  useEffect(() => {
    if (loading) return;
    if (!dirty) {
      if (!draftAvailable) {
        try {
          window.localStorage.removeItem(LOYALTY_DRAFT_STORAGE_KEY);
        } catch {
          /* storage unavailable */
        }
      }
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          LOYALTY_DRAFT_STORAGE_KEY,
          JSON.stringify({ settings, savedAt: Date.now() }),
        );
      } catch {
        /* best-effort draft */
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [dirty, settings, loading, draftAvailable]);

  const restoreDraft = useCallback(() => {
    if (!draftAvailable) return;
    setSettings(cloneSettings(draftAvailable));
    setDraftAvailable(null);
  }, [draftAvailable]);

  const discardDraft = useCallback(() => {
    try {
      window.localStorage.removeItem(LOYALTY_DRAFT_STORAGE_KEY);
    } catch {
      /* storage unavailable */
    }
    setDraftAvailable(null);
  }, []);

  const performSave = useCallback(
    async (values: LoyaltySettings): Promise<boolean> => {
      try {
        setSaving(true);
        await businessSettingsService.updateLoyalty(toLoyaltyPayload(values));
        invalidateSettings();
        try {
          window.localStorage.removeItem(LOYALTY_DRAFT_STORAGE_KEY);
        } catch {
          /* storage unavailable */
        }
        setDraftAvailable(null);
        setInitial(cloneSettings(values));
        toast.success(t("loyalty.saved"));
        return true;
      } catch (err) {
        toast.error(getApiErrorMessage(err, t("loyalty.saveFailed")));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [t, invalidateSettings],
  );

  const save = useCallback(async (): Promise<boolean> => {
    let saved = false;
    const submit = form.handleSubmit(
      async (values) => {
        saved = await performSave(values);
      },
      (errors) => {
        toast.error(firstLoyaltyError(errors) ?? t("loyalty.saveFailed"));
      },
    );
    await submit();
    return saved;
  }, [form, performSave, t]);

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
    draftAvailable,
    restoreDraft,
    discardDraft,
    reload: fetchSettings,
    resetDefaults,
  };
}
