import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import { useForm, useWatch, type FieldErrors, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import api, { staticURL } from "@/services/api";
import { setCachedBusinessSettings } from "@/services/businessSettingsService";
import { useSeedBusinessSettingsCache } from "@/features/business-settings/hooks/useBusinessSettingsQuery";
import { adaptObject } from "@/services/apiAdapter";
import { toast } from "react-hot-toast";
import { buildShopSettingsSchema } from "@/features/settings/schemas/shopSettings";
import { validateImageSize } from "@/lib/media/upload";
import {
  errorHeadline,
  isConflict,
  toErrorLines,
  type ApiErrorLine,
} from "@/lib/core/apiErrors";

import {
  DEFAULT_PRINT_SETTINGS,
  SHOP_DRAFT_STORAGE_KEY,
  SHOP_FIELD_KEYS,
  SHOP_FIELD_LABEL_KEYS,
  SHOP_MERGE_BASE_FIELDS,
  shopFieldDomId,
} from "@/features/settings/constants";
import {
  composeAddress,
  normalizePrintSettings,
  normalizeServerField,
  normalizeShopSettings,
} from "@/features/settings/utils";
import type { ErrorSummaryItem } from "@/features/settings/components/ErrorSummary";
import type {
  PrintSettings,
  SettingsAuditEntry,
  SettingsRevisionEntry,
  ShopField,
  ShopFieldErrors,
  ShopSaveState,
  ShopSettingsState,
} from "@/features/settings/types";
import type { ShopTabProps } from "@/features/settings/tabs/shop/ShopTab";

export type UseShopSettingsFormOptions = {
  activeTab: string;
  isOwnerLike: boolean;
  settingsVersion: number | undefined;
  onSettingsVersionChange: (version: number | undefined) => void;
};

const INITIAL_SHOP_SETTINGS: ShopSettingsState = {
  salon_name: "",
  legal_name: "",
  tax_id: "",
  business_email: "",
  shop_phone: "",
  shop_whatsapp: "",
  address: "",
  address_country: "",
  address_city: "",
  address_area: "",
  address_street: "",
  address_building: "",
  address_details: "",
  logo_url: "",
  logoUrl: "",
  google_maps_url: "",
  googleMapsUrl: "",
  receipt_footer: "",
  currency: "EGP",
  tax_rate: "0",
  cashier_discount_limit_type: "percent",
  cashier_discount_limit_value: "0",
  monthly_revenue_target: "0",
};

/**
 * Owns everything the "shop" settings tab needs: the identity form state,
 * logo upload/remove, print settings, draft recovery, validation, the
 * optimistic-locking save with conflict handling, publishing and the change
 * timeline. The settings shell (tab navigation, dirty guards, search) only
 * consumes `isDirty`, `focusShopField` and `discardLocalEdits` from here and
 * renders `tabProps` through `ShopTab`.
 */
export function useShopSettingsForm({
  activeTab,
  isOwnerLike,
  settingsVersion,
  onSettingsVersionChange: setSettingsVersion,
}: UseShopSettingsFormOptions) {
  const { t } = useTranslation("pos");
  const { t: ot, i18n } = useTranslation("owner");
  const isArabic = (i18n.resolvedLanguage || i18n.language || "ar").startsWith(
    "ar",
  );
  const seedSettingsCache = useSeedBusinessSettingsCache();

  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settingsReady, setSettingsReady] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [shopInitial, setShopInitial] = useState<Record<string, string> | null>(
    null,
  );

  const [logoRemoveOpen, setLogoRemoveOpen] = useState(false);
  const [shopFetchStarted, setShopFetchStarted] = useState(false);

  const [publicSiteStale, setPublicSiteStale] = useState(false);
  const [shopStaleFields, setShopStaleFields] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [shopSaveErrors, setShopSaveErrors] = useState<ApiErrorLine[]>([]);
  const [shopConflict, setShopConflict] = useState<string | null>(null);
  const [shopFieldErrors, setShopFieldErrors] = useState<ShopFieldErrors>({});
  const [shopSaveState, setShopSaveState] = useState<ShopSaveState>("idle");
  // Bumped on every failed submit so the error summary can move focus to
  // itself exactly once per attempt instead of on every re-render.
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const [receiptPreviewMode, setReceiptPreviewMode] = useState<
    "digital" | "thermal"
  >("digital");
  const [thermalWidth, setThermalWidth] = useState<58 | 80>(80);
  const [printSettings, setPrintSettings] = useState<PrintSettings>({
    ...DEFAULT_PRINT_SETTINGS,
  });
  const [printSettingsInitial, setPrintSettingsInitial] =
    useState<PrintSettings>({ ...DEFAULT_PRINT_SETTINGS });
  const [shopConflictServer, setShopConflictServer] = useState<Record<
    string,
    string
  > | null>(null);
  const [shopConflictVersion, setShopConflictVersion] = useState<
    number | undefined
  >(undefined);
  const [conflictDismissedMessage, setConflictDismissedMessage] = useState<
    string | null
  >(null);
  const [conflictMeta, setConflictMeta] = useState<string | null>(null);
  const [shopConflictFields, setShopConflictFields] = useState<
    Array<{ field: string; base: unknown; server: unknown; incoming: unknown }>
  >([]);
  const [useServerOpen, setUseServerOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [auditEntries, setAuditEntries] = useState<SettingsAuditEntry[]>([]);
  const [revisions, setRevisions] = useState<SettingsRevisionEntry[]>([]);
  const [draftAvailable, setDraftAvailable] = useState<{
    shop: Record<string, string>;
    print: PrintSettings;
  } | null>(null);
  const [restoreTarget, setRestoreTarget] =
    useState<SettingsRevisionEntry | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditRefreshKey, setAuditRefreshKey] = useState(0);
  const [sharedSettings, setSharedSettings] = useState<unknown>(null);
  const shopFormRef = useRef<HTMLFormElement>(null);

  // React Hook Form owns the field values + Zod validation; the hook keeps
  // exposing the same `shopSettings`/`setShopSettings` pair the tab renders
  // against (controlled via useWatch), so conflict/draft/audit flows that
  // replace the whole form object keep working through `form.reset`.
  const shopResolver = useMemo(
    () =>
      zodResolver(buildShopSettingsSchema(t, ot)) as unknown as Resolver<
        ShopSettingsState,
        ShopSettingsState,
        ShopSettingsState
      >,
    [t, ot, i18n.language],
  );
  const form = useForm<ShopSettingsState>({
    defaultValues: INITIAL_SHOP_SETTINGS,
    resolver: shopResolver,
    mode: "onSubmit",
    reValidateMode: "onSubmit",
  });
  const watchedSettings = useWatch({ control: form.control });
  const shopSettings: ShopSettingsState = {
    ...INITIAL_SHOP_SETTINGS,
    ...(watchedSettings ?? {}),
  };
  const setShopSettings = useCallback<Dispatch<SetStateAction<ShopSettingsState>>>(
    (action) => {
      const current = form.getValues();
      const next =
        typeof action === "function"
          ? (action as (prev: ShopSettingsState) => ShopSettingsState)(current)
          : action;
      form.reset({ ...INITIAL_SHOP_SETTINGS, ...next });
    },
    [form],
  );

  const getLogoPreviewUrl = () => {
    const logoPath = shopSettings.logo_url || shopSettings.logoUrl;
    if (!logoPath) return null;
    if (String(logoPath).startsWith("http")) return logoPath;
    return `${staticURL}${logoPath}`;
  };

  const uploadLogoFile = useCallback(
    async (file: File) => {
      if (!file || !validateImageSize(file)) return;
      const ext = file.name.split(".").pop()?.toLowerCase() || "";
      if (!["jpg", "jpeg", "png", "webp"].includes(ext)) {
        toast.error(ot("settings.logoFormat"));
        return;
      }
      setLogoUploading(true);
      const fd = new FormData();
      fd.append("file", file);
      if (settingsVersion)
        fd.append("expectedVersion", String(settingsVersion));
      try {
        const res = await api.post("/business-settings/logo", fd, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        const updated = adaptObject(res, {}) || {};
        setCachedBusinessSettings(updated);
        seedSettingsCache(updated);
        const normalized = normalizeShopSettings(updated, {}) as Record<
          string,
          string
        >;
        const nextLogo = normalized.logo_url || normalized.logoUrl || "";
        // Only merge logo fields; never overwrite unsaved shop edits.
        setShopSettings((prev) => ({
          ...prev,
          logo_url: nextLogo,
          logoUrl: nextLogo,
        }));
        setShopInitial((prev) =>
          prev ? { ...prev, logo_url: nextLogo, logoUrl: nextLogo } : prev,
        );
        setSettingsVersion(
          Number((updated as Record<string, unknown>).version) ||
            settingsVersion,
        );
        toast.success(ot("settings.logoUploaded"));
      } catch {
        toast.error(ot("settings.logoUploadFailed"));
      } finally {
        setLogoUploading(false);
      }
    },
    [settingsVersion],
  );

  const handleLogoUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    await uploadLogoFile(file as File);
    event.target.value = "";
  };

  const fetchData = useCallback(async () => {
    setInitialLoading(true);
    setLoadError(null);
    try {
      const res = await api.get("/business-settings");
      const settingsData = (adaptObject(res, {}) || {}) as Record<
        string,
        unknown
      >;
      if (settingsData && Object.keys(settingsData).length) {
        setCachedBusinessSettings(settingsData);
        seedSettingsCache(settingsData);
        const normalized = normalizeShopSettings(settingsData, {});
        setSharedSettings(settingsData);
        setShopSettings((prev) => ({ ...prev, ...normalized }));
        setShopInitial({ ...normalized } as Record<string, string>);
        const loadedPrint = normalizePrintSettings(
          settingsData.printSettings ?? settingsData.print_settings,
        );
        setPrintSettings(loadedPrint);
        setPrintSettingsInitial({ ...loadedPrint });
        setThermalWidth(loadedPrint.paperWidth);
        setSettingsVersion(Number(settingsData.version) || undefined);
        setPublicSiteStale(Boolean(settingsData.publicSiteStale));
        setShopStaleFields(
          Array.isArray(settingsData.staleFields)
            ? (settingsData.staleFields as string[])
            : [],
        );
        setShopConflict(null);
        setShopConflictServer(null);
        setShopSaveState("idle");
        setSettingsReady(true);
        // Draft recovery: a previous session may have been closed with
        // unsaved shop edits. Offer them back instead of auto-applying —
        // server state stays canonical until the user chooses.
        try {
          const rawDraft = window.localStorage.getItem(SHOP_DRAFT_STORAGE_KEY);
          if (rawDraft) {
            const parsed = JSON.parse(rawDraft) as {
              shop?: Record<string, string>;
              print?: PrintSettings;
            };
            const draftShop = parsed.shop ?? {};
            const differs =
              Object.keys(normalized).some(
                (key) =>
                  String(draftShop[key] ?? "") !==
                  String((normalized as Record<string, string>)[key] ?? ""),
              ) ||
              (parsed.print
                ? JSON.stringify(parsed.print) !== JSON.stringify(loadedPrint)
                : false);
            if (differs) {
              setDraftAvailable({
                shop: {
                  ...(normalized as Record<string, string>),
                  ...draftShop,
                },
                print: parsed.print ?? loadedPrint,
              });
            } else {
              window.localStorage.removeItem(SHOP_DRAFT_STORAGE_KEY);
            }
          }
        } catch {
          // Corrupt draft: ignore it (the write effect will overwrite).
        }
      } else {
        setLoadError(ot("settings.loadShopFailed"));
      }
    } catch {
      setLoadError(ot("settings.loadSettingsFailed"));
      toast.error(ot("settings.loadShopToast"));
    } finally {
      setInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    if (
      (activeTab !== "shop" && activeTab !== "website") ||
      settingsReady ||
      shopFetchStarted
    )
      return;
    setShopFetchStarted(true);
    void fetchData();
  }, [activeTab, settingsReady, shopFetchStarted, fetchData]);

  const shopIsDirty = useMemo(() => {
    if (!shopInitial) return false;
    const keys: Array<keyof typeof shopSettings> = [
      "salon_name",
      "legal_name",
      "tax_id",
      "business_email",
      "shop_phone",
      "shop_whatsapp",
      "address",
      "address_country",
      "address_city",
      "address_area",
      "address_street",
      "address_building",
      "address_details",
      "google_maps_url",
      "receipt_footer",
      "currency",
      "tax_rate",
      "logo_url",
      "logoUrl",
      "googleMapsUrl",
    ];
    return (
      keys.some(
        (k) => String(shopSettings[k] ?? "") !== String(shopInitial[k] ?? ""),
      ) ||
      JSON.stringify(printSettings) !== JSON.stringify(printSettingsInitial)
    );
  }, [shopSettings, shopInitial, printSettings, printSettingsInitial]);

  // Count of modified shop fields, shown in the save bar so the user sees the
  // size of what is about to be saved instead of a bare "unsaved changes".
  const shopChangedCount = useMemo(() => {
    if (!shopInitial) return 0;
    const fieldCount = SHOP_FIELD_KEYS.filter(
      (k) => String(shopSettings[k] ?? "") !== String(shopInitial[k] ?? ""),
    ).length;
    const printChanged =
      JSON.stringify(printSettings) !== JSON.stringify(printSettingsInitial);
    return fieldCount + (printChanged ? 1 : 0);
  }, [shopSettings, shopInitial, printSettings, printSettingsInitial]);

  // Autosave the shop draft locally while dirty (debounced), and clear it
  // once the form is clean again — unless a restoration offer is pending,
  // which owns the decision. The draft never leaves this browser.
  useEffect(() => {
    if (!settingsReady) return;
    if (!shopIsDirty) {
      if (!draftAvailable) {
        try {
          window.localStorage.removeItem(SHOP_DRAFT_STORAGE_KEY);
        } catch {
          /* storage unavailable */
        }
      }
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          SHOP_DRAFT_STORAGE_KEY,
          JSON.stringify({
            shop: shopSettings,
            print: printSettings,
            savedAt: Date.now(),
          }),
        );
      } catch {
        /* storage unavailable (quota/private mode) — draft is best-effort */
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [shopIsDirty, shopSettings, printSettings, settingsReady, draftAvailable]);

  const shopCompletenessChecks = useMemo(
    () => [
      {
        id: "name",
        label: ot("settings.tradeName"),
        done: Boolean(shopSettings.salon_name.trim()),
        field: "settings-salon-name",
      },
      {
        id: "logo",
        label: ot("settings.logoTitle"),
        done: Boolean(
          (shopSettings.logo_url || shopSettings.logoUrl || "").trim(),
        ),
        field: "settings-logo-dropzone",
      },
      {
        id: "contact",
        label: ot("settings.contactLabel"),
        done: Boolean(
          shopSettings.shop_phone.trim() || shopSettings.shop_whatsapp.trim(),
        ),
        field: "settings-shop-phone",
      },
      {
        id: "address",
        label: ot("settings.addressLabel"),
        done: Boolean(shopSettings.address.trim()),
        field: "settings-address",
      },
    ],
    [shopSettings, ot],
  );

  const shopCompleteness = useMemo(() => {
    const done = shopCompletenessChecks.filter((check) => check.done).length;
    return { done, total: shopCompletenessChecks.length };
  }, [shopCompletenessChecks]);

  // Settings change timeline. Fetched once per shop-tab visit and refreshed
  // explicitly after a save or publish, so applying server metadata to state
  // cannot trigger a redundant second request.
  useEffect(() => {
    if (!isOwnerLike || activeTab !== "shop") return;
    let cancelled = false;
    setAuditLoading(true);
    api
      .get("/business-settings/audit", { params: { limit: 6 } })
      .then((res) => {
        if (cancelled) return;
        const data = (res?.data ?? res) as { items?: SettingsAuditEntry[] };
        setAuditEntries(Array.isArray(data?.items) ? data.items : []);
        setAuditError(null);
      })
      .catch(() => {
        if (cancelled) return;
        setAuditEntries([]);
        setAuditError(ot("settings.auditLoadError"));
      })
      .finally(() => {
        if (!cancelled) setAuditLoading(false);
      });
    api
      .get("/business-settings/revisions", { params: { limit: 8 } })
      .then((res) => {
        if (cancelled) return;
        const data = (res?.data ?? res) as { items?: SettingsRevisionEntry[] };
        setRevisions(Array.isArray(data?.items) ? data.items : []);
      })
      .catch(() => {
        if (!cancelled) setRevisions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, isOwnerLike, auditRefreshKey, ot]);

  const revisionByVersion = useMemo(() => {
    const map = new Map<number, SettingsRevisionEntry>();
    for (const rev of revisions) map.set(rev.version, rev);
    return map;
  }, [revisions]);

  const handleRestoreRevision = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const res = await api.post(
        `/business-settings/revisions/${restoreTarget.id}/restore`,
        {
          ...(settingsVersion ? { expectedVersion: settingsVersion } : {}),
        },
      );
      setCachedBusinessSettings(adaptObject(res, {}));
      seedSettingsCache(adaptObject(res, {}));
      try {
        window.localStorage.removeItem(SHOP_DRAFT_STORAGE_KEY);
      } catch {
        /* storage unavailable */
      }
      setDraftAvailable(null);
      setRestoreTarget(null);
      toast.success(ot("settings.revisionRestored"));
      // Reload canonical state (restore replaces form values by design).
      setAuditRefreshKey((key) => key + 1);
      await fetchData();
    } catch {
      toast.error(ot("settings.revisionRestoreFailed"));
    } finally {
      setRestoring(false);
    }
  };

  // Zod (via the RHF resolver) owns field validation now; onInvalid maps the
  // resolver issues onto the same shopFieldErrors state the UI renders, in
  // SHOP_FIELD_KEYS order, so summary/focus/toast behavior is unchanged.
  const handleInvalidSubmit = (errors: FieldErrors<ShopSettingsState>) => {
    const fieldErrors: ShopFieldErrors = {};
    for (const field of SHOP_FIELD_KEYS) {
      const message = errors[field]?.message;
      if (typeof message === "string" && message) fieldErrors[field] = message;
    }
    setShopFieldErrors(fieldErrors);
    setShopSaveErrors([]);
    const firstInvalid = SHOP_FIELD_KEYS.find((key) => fieldErrors[key]);
    toast.error(
      (firstInvalid ? fieldErrors[firstInvalid] : undefined) ??
        ot("settings.saveFailedFallback"),
    );
    setSubmitAttempt((attempt) => attempt + 1);
    setShopSaveState("error");
  };

  const buildConflictBaseValues = (): Record<string, unknown> => {
    const base: Record<string, unknown> = {};
    const initial = (shopInitial ?? {}) as Record<string, string>;
    const numericFields: ShopField[] = ["tax_rate"];
    for (const field of SHOP_MERGE_BASE_FIELDS) {
      const value = initial[field];
      if (value === undefined || value === null) continue;
      base[field] = numericFields.includes(field) ? Number(value) || 0 : value;
    }
    return base;
  };

  const performSave = async (opts?: { merge?: boolean }) => {
    setShopFieldErrors({});
    setShopSaveErrors([]);
    setLoading(true);
    setShopSaveState("saving");
    setShopConflict(null);
    setShopConflictServer(null);
    setShopConflictFields([]);

    try {
      const payload: Record<string, unknown> = {
        salonName: shopSettings.salon_name.trim(),
        legalName: shopSettings.legal_name.trim() || null,
        taxId: shopSettings.tax_id.trim() || null,
        businessEmail: shopSettings.business_email.trim() || null,
        shopPhone: shopSettings.shop_phone.trim() || null,
        shopWhatsApp: shopSettings.shop_whatsapp.trim() || null,
        address:
          composeAddress(shopSettings as unknown as Record<string, string>) ||
          null,
        addressCountry: shopSettings.address_country.trim() || null,
        addressCity: shopSettings.address_city.trim() || null,
        addressArea: shopSettings.address_area.trim() || null,
        addressStreet: shopSettings.address_street.trim() || null,
        addressBuilding: shopSettings.address_building.trim() || null,
        addressDetails: shopSettings.address_details.trim() || null,
        logoUrl: shopSettings.logo_url || shopSettings.logoUrl || null,
        googleMapsUrl:
          shopSettings.google_maps_url.trim() ||
          shopSettings.googleMapsUrl.trim() ||
          null,
        receiptFooter: shopSettings.receipt_footer.trim() || null,
        currency: shopSettings.currency.trim() || "EGP",
        // 0 disables the tax line on invoices entirely.
        taxRate: Number(shopSettings.tax_rate || 0),
        printSettings: {
          paperWidth: printSettings.paperWidth,
          showLogo: printSettings.showLogo,
          showTax: printSettings.showTax,
          autoPrint: printSettings.autoPrint,
        },
      };
      if (settingsVersion) payload.expectedVersion = settingsVersion;

      if (opts?.merge) {
        // Server-side safe merge: send the current draft together with the
        // last-known baseline so the backend can tell "we changed it" apart
        // from "we changed it AND someone else did too".
        payload.merge = true;
        payload.baseValues = buildConflictBaseValues();
      }

      const res = await api.patch("/business-settings/shop", payload);
      const updated = (adaptObject(res, {}) || {}) as Record<string, unknown>;
      setCachedBusinessSettings(updated);
      seedSettingsCache(updated);
      const normalized = normalizeShopSettings(updated, shopSettings) as Record<
        string,
        string
      >;
      setShopSettings((prev) => ({ ...prev, ...normalized }));
      setShopInitial({ ...normalized });
      const savedPrint = normalizePrintSettings(
        updated.printSettings ?? updated.print_settings,
      );
      setPrintSettings(savedPrint);
      setPrintSettingsInitial({ ...savedPrint });
      setThermalWidth(savedPrint.paperWidth);
      setSettingsVersion(Number(updated.version) || settingsVersion);
      setPublicSiteStale(Boolean(updated.publicSiteStale));
      setShopStaleFields(
        Array.isArray((updated as Record<string, unknown>).staleFields)
          ? ((updated as Record<string, unknown>).staleFields as string[])
          : [],
      );
      setShopFieldErrors({});
      setShopSaveState("saved");
      setConflictDismissedMessage(null);
      setConflictMeta(null);
      setAuditRefreshKey((key) => key + 1);
      try {
        window.localStorage.removeItem(SHOP_DRAFT_STORAGE_KEY);
      } catch {
        /* storage unavailable */
      }
      setDraftAvailable(null);

      toast.success(ot("settings.saved"));
    } catch (err: unknown) {
      if (isConflict(err)) {
        const data = (
          err as {
            response?: {
              data?: {
                detail?: unknown;
                conflicts?: unknown;
                last_editor?: {
                  name?: string | null;
                  at?: string | null;
                } | null;
              };
            };
          }
        )?.response?.data;
        const conflicts = Array.isArray(data?.conflicts)
          ? (data.conflicts as Array<{
              field: string;
              base: unknown;
              server: unknown;
              incoming: unknown;
            }>)
          : [];
        const [line] = toErrorLines(err, ot("settings.conflictFallback"));
        setShopConflict(line?.message ?? ot("settings.conflictFallback"));
        setConflictMeta(formatConflictMeta(data?.last_editor));
        setShopConflictFields(conflicts);
        // Preserve the user's local draft. Never overwrite it with server state on conflict.
        setShopSaveState("error");
        toast.error(ot("settings.conflictToast"));
        return;
      }
      const lines = toErrorLines(err, ot("settings.saveFailedFallback"));
      setShopSaveErrors(lines);
      setShopSaveState("error");
      setSubmitAttempt((attempt) => attempt + 1);
      toast.error(errorHeadline(lines, ot("settings.saveFailedFallback")));
    } finally {
      setLoading(false);
    }
  };

  // Form entry point (also used for the merge-confirmed retry): guards the
  // not-loaded state first (historical toast order), then runs the RHF/Zod
  // validation pipeline before performSave touches the network.
  const handleShopSubmit = async (
    e?: React.FormEvent,
    opts?: { merge?: boolean },
  ) => {
    if (e) e.preventDefault();
    if (!settingsReady) {
      toast.error(ot("settings.notLoaded"));
      return;
    }
    const submit = form.handleSubmit(
      () => performSave(opts),
      handleInvalidSubmit,
    );
    await submit(e as React.BaseSyntheticEvent | undefined);
  };

  const formatConflictMeta = (
    editor: { name?: string | null; at?: string | null } | null | undefined,
  ): string | null => {
    if (!editor) return null;
    const when = editor.at
      ? new Date(editor.at).toLocaleString(isArabic ? "ar-EG" : "en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "—";
    return ot("settings.conflictEditedBy", { name: editor.name || "—", when });
  };

  const shopFieldLabel = useCallback(
    (field: ShopField): string => {
      if (field === "tax_rate") return t("pos:settings_tax.label");
      const key = SHOP_FIELD_LABEL_KEYS[field];
      return key ? ot(key) : ot("settings.tabShop");
    },
    [t, ot],
  );

  const conflictFieldLabel = (field: string): string => {
    const shopField = normalizeServerField(field);
    return shopField ? shopFieldLabel(shopField) : ot("settings.tabShop");
  };

  const getShopFieldError = (field: ShopField): string | null => {
    const local = shopFieldErrors[field];
    if (local) return local;
    const server = shopSaveErrors.find(
      (line) => normalizeServerField(line.field) === field,
    )?.message;
    return server ?? null;
  };

  // Focusable summary for client-side validation errors, with every entry
  // linking to its field. Server errors keep their own detailed alert block
  // so the same message is never shown twice.
  const errorSummaryItems = useMemo<ErrorSummaryItem[]>(
    () =>
      SHOP_FIELD_KEYS.filter((field) => Boolean(shopFieldErrors[field])).map(
        (field) => ({
          id: shopFieldDomId(field),
          label: shopFieldLabel(field),
          message: shopFieldErrors[field] as string,
        }),
      ),
    [shopFieldErrors, shopFieldLabel],
  );

  const shopSaveStatusText = conflictDismissedMessage
    ? ot("settings.conflictUnresolved")
    : loading || shopSaveState === "saving"
      ? ot("settings.loadingSubtitle")
      : shopSaveState === "error"
        ? ot("settings.saveFailedFallback")
        : shopIsDirty
          ? ot("settings.unsavedChanges")
          : ot("settings.savedState");

  const copyText = async (value: string) => {
    const text = value.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(ot("settings.copySuccess"));
    } catch {
      toast.error(ot("settings.copyFailed"));
    }
  };

  const focusShopField = (fieldId: string) => {
    const scope = shopFormRef.current ?? document;
    const target =
      scope.querySelector<HTMLElement>(`#${fieldId}`) ??
      scope.querySelector<HTMLElement>(`#${fieldId} input`);
    target?.focus();
  };

  useEffect(() => {
    if (activeTab !== "shop") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (settingsReady && !loading && !logoUploading) {
          shopFormRef.current?.requestSubmit();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, settingsReady, loading, logoUploading]);

  const handleConflictFetchLatest = async () => {
    try {
      const res = await api.get("/business-settings");
      const settingsData = (adaptObject(res, {}) || {}) as Record<
        string,
        unknown
      >;
      const normalized = normalizeShopSettings(settingsData, {}) as Record<
        string,
        string
      >;
      // Inspection only: keep the stale expectedVersion so a plain save re-conflicts.
      setShopConflictServer({ ...normalized });
      setShopConflictVersion(Number(settingsData.version) || undefined);
      const changedKeys = SHOP_FIELD_KEYS.filter(
        (key) =>
          String(
            (shopInitial as Record<string, unknown> | null)?.[key] ?? "",
          ) !== String(normalized[key] ?? ""),
      );
      setShopConflictFields(
        changedKeys.map((field) => ({
          field,
          base: shopInitial?.[field as keyof typeof shopInitial] ?? "",
          server: normalized[field],
          incoming: shopSettings[field as keyof ShopSettingsState] ?? "",
        })),
      );
      setPublicSiteStale(Boolean(settingsData.publicSiteStale));
    } catch {
      toast.error(ot("settings.loadShopToast"));
    }
  };

  const keepConflictDraft = () => {
    setConflictDismissedMessage(shopConflict);
    setConflictMeta(null);
    setShopConflict(null);
    setShopConflictServer(null);
    setShopConflictVersion(undefined);
    setShopConflictFields([]);
    setShopSaveState(shopIsDirty ? "error" : "saved");
  };

  const useConflictServerVersion = () => {
    setUseServerOpen(false);
    if (!shopConflictServer) return;
    const normalized = shopConflictServer;
    setShopSettings((prev) => ({ ...prev, ...normalized }));
    setShopInitial({ ...normalized });
    setSettingsVersion(shopConflictVersion);
    setShopConflict(null);
    setShopConflictServer(null);
    setShopConflictVersion(undefined);
    setShopConflictFields([]);
    setConflictDismissedMessage(null);
    setConflictMeta(null);
    setShopSaveErrors([]);
    setShopFieldErrors({});
    setShopSaveState("saved");
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const res = await api.post("/business-settings/publish-site", {
        ...(settingsVersion ? { expectedVersion: settingsVersion } : {}),
      });
      const updated = (adaptObject(res, {}) || {}) as Record<string, unknown>;
      setCachedBusinessSettings(updated);
      seedSettingsCache(updated);
      setPublicSiteStale(Boolean(updated.publicSiteStale));
      setShopStaleFields(
        Array.isArray((updated as Record<string, unknown>).staleFields)
          ? ((updated as Record<string, unknown>).staleFields as string[])
          : [],
      );
      setSettingsVersion(Number(updated.version) || settingsVersion);
      setAuditRefreshKey((key) => key + 1);
      toast.success(ot("settings.published"));
    } catch {
      toast.error(ot("settings.publishFailed"));
    } finally {
      setPublishing(false);
    }
  };

  const handleLogoRemove = async () => {
    setLogoRemoveOpen(false);
    if (!settingsReady || loading || logoUploading) return;
    setLoading(true);
    try {
      const res = await api.patch("/business-settings/shop", {
        logoUrl: "",
        ...(settingsVersion ? { expectedVersion: settingsVersion } : {}),
      });
      setCachedBusinessSettings(adaptObject(res, {}));
      seedSettingsCache(adaptObject(res, {}));
      // Only clear logo; preserve all unsaved shop edits and other initial fields.
      setShopSettings((prev) => ({ ...prev, logo_url: "", logoUrl: "" }));
      setShopInitial((prev) =>
        prev ? { ...prev, logo_url: "", logoUrl: "" } : prev,
      );
      toast.success(ot("settings.logoRemoved"));
    } catch {
      toast.error(ot("settings.logoRemoveFailed"));
    } finally {
      setLoading(false);
    }
  };

  // Discarding from the unsaved-changes dialog resets the form to the last
  // saved server values instead of merely hiding the warning.
  const discardLocalEdits = useCallback(() => {
    setShopSettings((prev) =>
      shopInitial ? { ...prev, ...shopInitial } : prev,
    );
    setPrintSettings({ ...printSettingsInitial });
  }, [shopInitial, printSettingsInitial]);

  const tabProps: Omit<ShopTabProps, "requestTab"> = {
    initialLoading,
    loadError,
    fetchData,
    loading,
    draftAvailable,
    setDraftAvailable,
    shopSettings,
    setShopSettings,
    printSettings,
    setPrintSettings,
    receiptPreviewMode,
    setReceiptPreviewMode,
    thermalWidth,
    setThermalWidth,
    getLogoPreviewUrl,
    uploadLogoFile,
    handleLogoUpload,
    logoUploading,
    setLogoRemoveOpen,
    settingsReady,
    shopFormRef,
    handleShopSubmit,
    shopSaveState,
    shopIsDirty,
    shopConflict,
    conflictMeta,
    shopConflictFields,
    shopConflictServer,
    conflictFieldLabel,
    handleConflictFetchLatest,
    setMergeOpen,
    keepConflictDraft,
    setUseServerOpen,
    shopSaveErrors,
    shopCompletenessChecks,
    shopCompleteness,
    focusShopField,
    getShopFieldError,
    errorSummaryItems,
    submitAttempt,
    copyText,
    auditEntries,
    auditLoading,
    auditError,
    revisionByVersion,
    settingsVersion,
    setRestoreTarget,
    shopChangedCount,
    shopSaveStatusText,
    conflictDismissedMessage,
    setShopConflict,
    setConflictDismissedMessage,
    shopInitial,
    setShopFieldErrors,
    setShopSaveState,
  };

  return {
    isDirty: shopIsDirty,
    focusShopField,
    discardLocalEdits,
    publicSiteStale,
    shopStaleFields,
    publishing,
    handlePublish,
    sharedSettings,
    logoRemoveOpen,
    setLogoRemoveOpen,
    mergeOpen,
    setMergeOpen,
    useServerOpen,
    setUseServerOpen,
    useConflictServerVersion,
    handleShopSubmit,
    handleLogoRemove,
    restoreTarget,
    setRestoreTarget,
    restoring,
    handleRestoreRevision,
    tabProps,
  };
}
