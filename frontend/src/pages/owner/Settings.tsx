import { useAuth } from "@/context/AuthContext";
import { useRef, useState, useEffect, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  Store,
  Users,
  Lock,
  ChevronRight,
  ShieldCheck,
  CheckCircle2,
  Circle,
  Copy,
  Printer,
  Trophy,
  Settings as SettingsIcon,
  Globe,
  GitMerge,
  Activity,
  Clock,
  Scissors,
  Phone,
  Image as ImageIcon,
  Upload,
  MessageCircle,
  MapPin,
  Receipt,
  Coins,
  ExternalLink,
  Percent,
  Target,
  Search,
} from "lucide-react";
import api, { staticURL } from "@/services/api";
import { setCachedBusinessSettings } from "@/services/businessSettingsService";
import { useSeedBusinessSettingsCache } from "@/features/business-settings/hooks/useBusinessSettingsQuery";
import { adaptObject } from "@/services/apiAdapter";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency, formatDateTime } from "@/lib/core/utils";
import {
  errorHeadline,
  isConflict,
  toErrorLines,
  type ApiErrorLine,
} from "@/lib/core/apiErrors";
import { motion, useReducedMotion } from "framer-motion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PageHeader,
  PremiumCard,
  ContentPanel,
  SkeletonCard,
} from "@/components/shared/PremiumUI";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import ConflictBanner from "@/components/shared/ConflictBanner";
import SecondarySwitcher from "@/components/shared/SecondarySwitcher";
import { Switch } from "@/components/ui/switch";

// New Panel Components
import WorkingHoursPanel from "@/pages/owner/WorkingHoursPanel";
import ServicesManagement from "@/pages/owner/ServicesManagement";
import SecurityAccess from "@/pages/owner/SecurityAccess";
import BusinessSettingsPage from "@/pages/owner/BusinessSettingsPage";
import UsersPanel from "@/pages/owner/UsersPanel";
import LoyaltySettingsPanel from "@/pages/owner/LoyaltySettingsPanel";

import { validateImageSize } from "@/lib/media/upload";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AnimatePresence } from "framer-motion";

 
const normalizeShopSettings = (data: Record<string, any> = {}, fallback: Record<string, any> = {}) => ({
  salon_name: data.salon_name ?? data.salonName ?? fallback.salon_name ?? "",
  legal_name: data.legal_name ?? data.legalName ?? fallback.legal_name ?? "",
  tax_id: data.tax_id ?? data.taxId ?? fallback.tax_id ?? "",
  business_email: data.business_email ?? data.businessEmail ?? data.email ?? fallback.business_email ?? "",
  shop_phone: data.shop_phone ?? data.shopPhone ?? fallback.shop_phone ?? "",
  shop_whatsapp:
    data.shop_whatsapp ?? data.shopWhatsApp ?? fallback.shop_whatsapp ?? "",
  address: data.address ?? fallback.address ?? "",
  address_country: data.address_country ?? data.addressCountry ?? fallback.address_country ?? "",
  address_city: data.address_city ?? data.addressCity ?? fallback.address_city ?? "",
  address_area: data.address_area ?? data.addressArea ?? fallback.address_area ?? "",
  address_street: data.address_street ?? data.addressStreet ?? fallback.address_street ?? "",
  address_building: data.address_building ?? data.addressBuilding ?? fallback.address_building ?? "",
  address_details: data.address_details ?? data.addressDetails ?? fallback.address_details ?? "",
  logo_url: data.logo_url ?? data.logoUrl ?? fallback.logo_url ?? "",
  logoUrl: data.logoUrl ?? data.logo_url ?? fallback.logoUrl ?? "",
  google_maps_url:
    data.google_maps_url ?? data.googleMapsUrl ?? fallback.google_maps_url ?? "",
  googleMapsUrl:
    data.googleMapsUrl ?? data.google_maps_url ?? fallback.googleMapsUrl ?? "",
  receipt_footer:
    data.receipt_footer ?? data.receiptFooter ?? fallback.receipt_footer ?? "",
  currency: data.currency ?? fallback.currency ?? "EGP",
  // VAT percentage (0–100). Normalized to a string so the number input and
  // the dirty-check both compare consistently; 0 means no tax line.
  tax_rate: String(
    data.tax_rate ?? data.taxRate ?? fallback.tax_rate ?? "0",
  ),
  // Cashier discount limit (read-only here; editable only by the owner's
  // back-office flow). Kept as strings for consistent dirty-check display.
  cashier_discount_limit_type:
    data.cashier_discount_limit_type ??
    data.cashierDiscountLimitType ??
    fallback.cashier_discount_limit_type ??
    "percent",
  cashier_discount_limit_value: String(
    data.cashier_discount_limit_value ??
      data.cashierDiscountLimitValue ??
      fallback.cashier_discount_limit_value ??
      "0",
  ),
  // Monthly sales target (reference only, read-only in this view).
  monthly_revenue_target: String(
    data.monthly_revenue_target ??
      data.monthlyRevenueTarget ??
      fallback.monthly_revenue_target ??
      "0",
  ),
});

type ShopField =
  | "salon_name"
  | "legal_name"
  | "tax_id"
  | "business_email"
  | "shop_phone"
  | "shop_whatsapp"
  | "address"
  | "address_country"
  | "address_city"
  | "address_area"
  | "address_street"
  | "address_building"
  | "address_details"
  | "google_maps_url"
  | "receipt_footer"
  | "tax_rate"
  | "currency"
  | "logo_url";

type ShopFieldErrors = Partial<Record<ShopField, string>>;
type ShopSaveState = "idle" | "saving" | "saved" | "error";

const SHOP_FIELD_KEYS: ShopField[] = [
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
  "tax_rate",
  "currency",
  "logo_url",
];

/**
 * Shop fields that participate in the server-side safe merge. Keys are the
 * persisted (snake_case) names used by the backend merge contract.
 */
const SHOP_MERGE_BASE_FIELDS: ShopField[] = [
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
  "logo_url",
  "google_maps_url",
  "receipt_footer",
  "currency",
  "tax_rate",
];

type PrintSettings = {
  paperWidth: 58 | 80;
  showLogo: boolean;
  showTax: boolean;
  autoPrint: boolean;
};

const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paperWidth: 80,
  showLogo: true,
  showTax: true,
  autoPrint: false,
};

const normalizePrintSettings = (value: unknown): PrintSettings => {
  const raw = (value ?? {}) as Record<string, unknown>;
  return {
    paperWidth: Number(raw.paper_width ?? raw.paperWidth) === 58 ? 58 : 80,
    showLogo: raw.show_logo ?? raw.showLogo ?? DEFAULT_PRINT_SETTINGS.showLogo,
    showTax: raw.show_tax ?? raw.showTax ?? DEFAULT_PRINT_SETTINGS.showTax,
    autoPrint: raw.auto_print ?? raw.autoPrint ?? DEFAULT_PRINT_SETTINGS.autoPrint,
  } as PrintSettings;
};

/** Mirrors the backend `compose_address` so the preview is what will be saved. */
const composeAddress = (parts: Record<string, string>): string => {
  const street = (parts.address_street || "").trim();
  const building = (parts.address_building || "").trim();
  const first = [street, building].filter(Boolean).join(" ");
  return [first, parts.address_area, parts.address_city, parts.address_country, parts.address_details]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .join("، ");
};

type SettingsAuditEntry = {
  id: number;
  action: string;
  description: string;
  created_at?: string | null;
  userName?: string | null;
  fields: string[];
  version: number | null;
};

type SettingsRevisionEntry = {
  id: number;
  version: number;
  actorName?: string | null;
  created_at?: string | null;
  fields: string[];
};

const SHOP_DRAFT_STORAGE_KEY = "salonpro:shop-draft:v1";

export type SettingsTabGroupId = "business" | "experience" | "team";

export const SETTINGS_TAB_GROUPS: Array<{ id: SettingsTabGroupId; labelKey: string }> = [
  { id: "business", labelKey: "settings.groupBusiness" },
  { id: "experience", labelKey: "settings.groupExperience" },
  { id: "team", labelKey: "settings.groupTeam" },
];

const SETTINGS_TABS = [
  { id: "shop", key: "settings.tabShop", icon: Store, group: "business" as const },
  { id: "hours", key: "settings.tabHours", icon: Clock, group: "business" as const },
  { id: "services", key: "settings.tabServices", icon: Scissors, group: "experience" as const },
  { id: "website", key: "settings.tabWebsite", icon: Globe, group: "business" as const },
  { id: "loyalty", key: "settings.tabLoyalty", icon: Trophy, group: "experience" as const },
  { id: "users", key: "settings.tabUsers", icon: Users, group: "team" as const },
  { id: "security", key: "settings.tabSecurity", icon: Lock, group: "team" as const },
];

const Settings = () => {
  // The POS-domain fields (VAT, read-only money references) use the `pos`
  // namespace; every other user-facing string comes from `owner` via t().
  const { t, i18n } = useTranslation("pos");
  const { t: ot } = useTranslation("owner");
  const isArabic = (i18n.resolvedLanguage || i18n.language || "ar").startsWith("ar");
  const isRtl = isArabic || document.documentElement.dir === "rtl";
  const listSeparator = isArabic ? "، " : ", ";
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const seedSettingsCache = useSeedBusinessSettingsCache();
  const isOwnerLike = useMemo(() => {
    const role = String(user?.role || "").toUpperCase();
    return ["OWNER", "ADMIN"].includes(role);
  }, [user?.role]);

  const [settingsSearch, setSettingsSearch] = useState("");
  const [settingsSearchOpen, setSettingsSearchOpen] = useState(false);

  const visibleTabs = useMemo(
    () => (isOwnerLike ? SETTINGS_TABS : SETTINGS_TABS.filter((t) => t.id === "hours")),
    [isOwnerLike],
  );

  const groupedTabs = useMemo(
    () =>
      SETTINGS_TAB_GROUPS.map((group) => ({
        ...group,
        tabs: visibleTabs.filter((tab) => tab.group === group.id),
      })).filter((group) => group.tabs.length > 0),
    [visibleTabs],
  );

  const orderedTabIds = useMemo(
    () => groupedTabs.flatMap((group) => group.tabs.map((tab) => tab.id)),
    [groupedTabs],
  );

  // Settings search destinations: every visible tab plus the shop form's
  // key fields (focusable by id via focusShopField below). Labels reuse the
  // existing translation keys, so search speaks the active language.
  const searchDestinations = useMemo(() => {
    const tabs = visibleTabs.map((tab) => ({
      id: `tab-${tab.id}`,
      label: ot(tab.key),
      tab: tab.id,
      fieldId: null as string | null,
    }));
    if (!isOwnerLike) return tabs;
    const shopFields: Array<{ id: string; label: string; tab: string; fieldId: string | null }> = [
      { id: "shop-name", label: ot("settings.tradeName"), tab: "shop", fieldId: "settings-salon-name" },
      { id: "shop-legal", label: ot("settings.legalName"), tab: "shop", fieldId: "settings-legal-name" },
      { id: "shop-taxid", label: ot("settings.taxId"), tab: "shop", fieldId: "settings-tax-id" },
      { id: "shop-email", label: ot("settings.businessEmail"), tab: "shop", fieldId: "settings-business-email" },
      { id: "shop-phone", label: ot("settings.contactLabel"), tab: "shop", fieldId: "settings-shop-phone" },
      { id: "shop-whatsapp", label: ot("settings.whatsappLabel"), tab: "shop", fieldId: "settings-shop-whatsapp" },
      { id: "shop-currency", label: ot("settings.currencyLabel"), tab: "shop", fieldId: "settings-currency" },
      { id: "shop-taxrate", label: t("pos:settings_tax.label"), tab: "shop", fieldId: "settings-tax-rate" },
      { id: "shop-address", label: ot("settings.addressLabel"), tab: "shop", fieldId: "settings-address" },
    ];
    return [...tabs, ...shopFields];
    // ot/t identities change with the active language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwnerLike, visibleTabs, i18n.language]);

  const filteredDestinations = useMemo(() => {
    const q = settingsSearch.trim().toLowerCase();
    if (!q) return [];
    return searchDestinations.filter((d) => d.label.toLowerCase().includes(q));
  }, [searchDestinations, settingsSearch]);

  const requestedTab = searchParams.get("tab");
  const isLegacyAccountTab = requestedTab === "profile" || requestedTab === "preferences";
  const activeTab = isLegacyAccountTab
    ? (requestedTab as string)
    : visibleTabs.some((tab) => tab.id === requestedTab)
      ? (requestedTab as string)
      : isOwnerLike
        ? "shop"
        : "hours";

  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settingsReady, setSettingsReady] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [shopInitial, setShopInitial] = useState<Record<string, string> | null>(null);
  const [hoursDirty, setHoursDirty] = useState(false);
  const [extraDirty, setExtraDirty] = useState<Partial<Record<string, boolean>>>({});
  const [logoRemoveOpen, setLogoRemoveOpen] = useState(false);
  const [shopFetchStarted, setShopFetchStarted] = useState(false);
  const [pendingTab, setPendingTab] = useState<string | null>(null);
  const [settingsVersion, setSettingsVersion] = useState<number | undefined>(undefined);
  const [publicSiteStale, setPublicSiteStale] = useState(false);
  const [shopStaleFields, setShopStaleFields] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [shopSaveErrors, setShopSaveErrors] = useState<ApiErrorLine[]>([]);
  const [shopConflict, setShopConflict] = useState<string | null>(null);
  const [shopFieldErrors, setShopFieldErrors] = useState<ShopFieldErrors>({});
  const [shopSaveState, setShopSaveState] = useState<ShopSaveState>("idle");
  const [receiptPreviewMode, setReceiptPreviewMode] = useState<"digital" | "thermal">("digital");
  const [thermalWidth, setThermalWidth] = useState<58 | 80>(80);
  const [printSettings, setPrintSettings] = useState<PrintSettings>({ ...DEFAULT_PRINT_SETTINGS });
  const [printSettingsInitial, setPrintSettingsInitial] = useState<PrintSettings>({ ...DEFAULT_PRINT_SETTINGS });
  const [shopConflictServer, setShopConflictServer] = useState<Record<string, string> | null>(null);
  const [shopConflictVersion, setShopConflictVersion] = useState<number | undefined>(undefined);
  const [conflictDismissedMessage, setConflictDismissedMessage] = useState<string | null>(null);
  const [conflictMeta, setConflictMeta] = useState<string | null>(null);
  const [shopConflictFields, setShopConflictFields] = useState<Array<{ field: string; base: unknown; server: unknown; incoming: unknown }>>([]);
  const [useServerOpen, setUseServerOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [auditEntries, setAuditEntries] = useState<SettingsAuditEntry[]>([]);
  const [revisions, setRevisions] = useState<SettingsRevisionEntry[]>([]);
  const [draftAvailable, setDraftAvailable] = useState<{
    shop: Record<string, string>;
    print: PrintSettings;
  } | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<SettingsRevisionEntry | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditRefreshKey, setAuditRefreshKey] = useState(0);
  const [sharedSettings, setSharedSettings] = useState<unknown>(null);
  const shopFormRef = useRef<HTMLFormElement>(null);
  const reducedMotion = useReducedMotion();
  const tabListRef = useRef<HTMLDivElement>(null);

  const [shopSettings, setShopSettings] = useState({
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
  });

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
      if (settingsVersion) fd.append("expectedVersion", String(settingsVersion));
      try {
        const res = await api.post("/business-settings/logo", fd, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        const updated = adaptObject(res, {}) || {};
        setCachedBusinessSettings(updated);
      seedSettingsCache(updated);
        const normalized = normalizeShopSettings(updated, {}) as Record<string, string>;
        const nextLogo = normalized.logo_url || normalized.logoUrl || "";
        // Only merge logo fields; never overwrite unsaved shop edits.
        setShopSettings((prev) => ({ ...prev, logo_url: nextLogo, logoUrl: nextLogo }));
        setShopInitial((prev) => (prev ? { ...prev, logo_url: nextLogo, logoUrl: nextLogo } : prev));
        setSettingsVersion(Number((updated as Record<string, unknown>).version) || settingsVersion);
        toast.success(ot("settings.logoUploaded"));
      } catch {
        toast.error(ot("settings.logoUploadFailed"));
      } finally {
        setLogoUploading(false);
      }
    },
    [settingsVersion],
  );

  const handleLogoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    await uploadLogoFile(file as File);
    event.target.value = "";
  };

  const fetchData = useCallback(async () => {
    setInitialLoading(true);
    setLoadError(null);
    try {
      const res = await api.get("/business-settings");
      const settingsData = (adaptObject(res, {}) || {}) as Record<string, unknown>;
      if (settingsData && Object.keys(settingsData).length) {
        setCachedBusinessSettings(settingsData);
        seedSettingsCache(settingsData);
        const normalized = normalizeShopSettings(settingsData, {});
        setSharedSettings(settingsData);
        setShopSettings((prev) => ({ ...prev, ...normalized }));
        setShopInitial({ ...normalized } as Record<string, string>);
        const loadedPrint = normalizePrintSettings(settingsData.printSettings ?? settingsData.print_settings);
        setPrintSettings(loadedPrint);
        setPrintSettingsInitial({ ...loadedPrint });
        setThermalWidth(loadedPrint.paperWidth);
        setSettingsVersion(Number(settingsData.version) || undefined);
        setPublicSiteStale(Boolean(settingsData.publicSiteStale));
        setShopStaleFields(Array.isArray(settingsData.staleFields) ? (settingsData.staleFields as string[]) : []);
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
                (key) => String(draftShop[key] ?? "") !== String((normalized as Record<string, string>)[key] ?? ""),
              ) ||
              (parsed.print ? JSON.stringify(parsed.print) !== JSON.stringify(loadedPrint) : false);
            if (differs) {
              setDraftAvailable({
                shop: { ...(normalized as Record<string, string>), ...draftShop },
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
    if ((activeTab !== "shop" && activeTab !== "website") || settingsReady || shopFetchStarted) return;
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
      keys.some((k) => String(shopSettings[k] ?? "") !== String(shopInitial[k] ?? "")) ||
      JSON.stringify(printSettings) !== JSON.stringify(printSettingsInitial)
    );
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
          JSON.stringify({ shop: shopSettings, print: printSettings, savedAt: Date.now() }),
        );
      } catch {
        /* storage unavailable (quota/private mode) — draft is best-effort */
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [shopIsDirty, shopSettings, printSettings, settingsReady, draftAvailable]);

  const shopCompletenessChecks = useMemo(() => [
    {
      id: "name",
      label: ot("settings.tradeName"),
      done: Boolean(shopSettings.salon_name.trim()),
      field: "settings-salon-name",
    },
    {
      id: "logo",
      label: ot("settings.logoTitle"),
      done: Boolean((shopSettings.logo_url || shopSettings.logoUrl || "").trim()),
      field: "settings-logo-dropzone",
    },
    {
      id: "contact",
      label: ot("settings.contactLabel"),
      done: Boolean(shopSettings.shop_phone.trim() || shopSettings.shop_whatsapp.trim()),
      field: "settings-shop-phone",
    },
    {
      id: "address",
      label: ot("settings.addressLabel"),
      done: Boolean(shopSettings.address.trim()),
      field: "settings-address",
    },
  ], [shopSettings, ot]);

  const shopCompleteness = useMemo(() => {
    const done = shopCompletenessChecks.filter((check) => check.done).length;
    return { done, total: shopCompletenessChecks.length };
  }, [shopCompletenessChecks]);

  const setTabDirty = useCallback((tab: string, dirty: boolean) => {
    setExtraDirty((prev) => (prev[tab] === dirty ? prev : { ...prev, [tab]: dirty }));
  }, []);

  const anyDirty = shopIsDirty || hoursDirty || Object.values(extraDirty).some(Boolean);
  const dirtyLabel = useMemo(() => {
    if (activeTab === "shop" && shopIsDirty) return ot("settings.dirtyShop");
    if (activeTab === "hours" && hoursDirty) return ot("settings.dirtyHours");
    if (anyDirty) return ot("settings.thisSection");
    return null;
  }, [activeTab, shopIsDirty, hoursDirty, anyDirty, ot]);

  const commitTab = useCallback(
    (tab: string) => {
      // Confirming the unsaved dialog discards pending edits, not merely hides the warning.
      setShopSettings((prev) => (shopInitial ? { ...prev, ...shopInitial } : prev));
      setPrintSettings({ ...printSettingsInitial });
      setHoursDirty(false);
      setExtraDirty({});
      setSearchParams({ tab });
      setPendingTab(null);
    },
    [setSearchParams, shopInitial, printSettingsInitial],
  );

  const requestTab = useCallback(
    (tab: string): boolean => {
      if (tab === activeTab) return true;
      if (anyDirty) {
        setPendingTab(tab);
        return false;
      }
      commitTab(tab);
      return true;
    },
    [activeTab, anyDirty, commitTab],
  );

  useEffect(() => {
    const handlePopState = () => {
      const requested = new URLSearchParams(window.location.search).get("tab");
      const target =
        requested && visibleTabs.some((t) => t.id === requested)
          ? requested
          : isOwnerLike
            ? "shop"
            : "hours";
      if (target === activeTab) return;

      if (anyDirty) {
        // Browser already changed the URL; revert and confirm with the same in-app dialog.
        window.history.pushState(null, "", `${window.location.pathname}?tab=${activeTab}`);
        setPendingTab(target);
        return;
      }
      setSearchParams({ tab: target }, { replace: true });
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [activeTab, anyDirty, isOwnerLike, setSearchParams, visibleTabs]);

  useEffect(() => {
    if (!anyDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [anyDirty]);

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
      const res = await api.post(`/business-settings/revisions/${restoreTarget.id}/restore`, {
        ...(settingsVersion ? { expectedVersion: settingsVersion } : {}),
      });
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

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const index = orderedTabIds.indexOf(activeTab);
    let nextIndex = index;
    const forward =
      event.key === "ArrowDown" ||
      (isRtl ? event.key === "ArrowLeft" : event.key === "ArrowRight");
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = orderedTabIds.length - 1;
    else if (forward) {
      nextIndex = (index + 1) % orderedTabIds.length;
    } else {
      nextIndex = (index - 1 + orderedTabIds.length) % orderedTabIds.length;
    }
    const nextTab = SETTINGS_TABS.find((tab) => tab.id === orderedTabIds[nextIndex]);
    if (!nextTab) return;
    const moved = requestTab(nextTab.id);
    const focusTab = moved ? nextTab.id : activeTab;
    const node = tabListRef.current?.querySelector<HTMLButtonElement>(
      `#settings-tab-${focusTab}`,
    );
    node?.focus();
  };

  const validateShopFields = useCallback((): ShopFieldErrors => {
    const errors: ShopFieldErrors = {};
    const salonName = shopSettings.salon_name.trim();
    if (!salonName) errors.salon_name = ot("settings.vNameRequired");
    else if (salonName.length > 255) errors.salon_name = ot("settings.vNameTooLong");
    if (shopSettings.shop_phone && shopSettings.shop_phone.trim().length > 30) errors.shop_phone = ot("settings.vPhoneTooLong");
    if (shopSettings.shop_whatsapp && shopSettings.shop_whatsapp.trim().length > 30) errors.shop_whatsapp = ot("settings.vWhatsappTooLong");
    if (shopSettings.address.trim().length > 500) errors.address = ot("settings.vAddressTooLong");
    const addressParts: Array<[ShopField, number]> = [
      ["address_country", 100],
      ["address_city", 100],
      ["address_area", 100],
      ["address_street", 200],
      ["address_building", 50],
      ["address_details", 500],
    ];
    for (const [field, max] of addressParts) {
      if (shopSettings[field].trim().length > max) errors[field] = ot("settings.vFieldTooLong", { field: ot(`settings.addressPart.${field.replace("address_", "")}`), max });
    }
    if (composeAddress(shopSettings as unknown as Record<string, string>).length > 500) errors.address_details = ot("settings.vAddressTooLong");
    const email = shopSettings.business_email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.business_email = ot("settings.vEmail");
    if (shopSettings.google_maps_url) {
      const v = shopSettings.google_maps_url.trim();
      if (v && !/^https?:\/\//i.test(v)) errors.google_maps_url = ot("settings.vMapUrl");
      else if (v.length > 1000) errors.google_maps_url = ot("settings.vMapTooLong");
    }
    if (shopSettings.receipt_footer && shopSettings.receipt_footer.length > 500) errors.receipt_footer = ot("settings.vFooterTooLong");
    const tax = Number(shopSettings.tax_rate);
    if (
      shopSettings.tax_rate.trim() !== "" &&
      (!Number.isFinite(tax) || tax < 0 || tax > 100)
    )
      errors.tax_rate = t("pos:settings_tax.invalid");
    return errors;
  }, [shopSettings, t, ot]);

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

  const handleShopSubmit = async (e?: React.FormEvent, opts?: { merge?: boolean }) => {
    if (e) e.preventDefault();
    if (!settingsReady) {
      toast.error(ot("settings.notLoaded"));
      return;
    }
    const fieldErrors = validateShopFields();
    setShopFieldErrors(fieldErrors);
    setShopSaveErrors([]);
    const firstInvalid = SHOP_FIELD_KEYS.find((key) => fieldErrors[key]);
    if (firstInvalid) {
      toast.error(fieldErrors[firstInvalid] ?? ot("settings.saveFailedFallback"));
      window.setTimeout(() => {
        shopFormRef.current?.querySelector<HTMLElement>(`[name="${firstInvalid}"], #settings-${firstInvalid.replace(/_/g, "-")}`)?.focus();
      }, 0);
      setShopSaveState("error");
      return;
    }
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
        address: composeAddress(shopSettings as unknown as Record<string, string>) || null,
        addressCountry: shopSettings.address_country.trim() || null,
        addressCity: shopSettings.address_city.trim() || null,
        addressArea: shopSettings.address_area.trim() || null,
        addressStreet: shopSettings.address_street.trim() || null,
        addressBuilding: shopSettings.address_building.trim() || null,
        addressDetails: shopSettings.address_details.trim() || null,
        logoUrl: shopSettings.logo_url || shopSettings.logoUrl || null,
        googleMapsUrl: shopSettings.google_maps_url.trim() || shopSettings.googleMapsUrl.trim() || null,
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

      const res = await api.put("/business-settings", payload);
      const updated = (adaptObject(res, {}) || {}) as Record<string, unknown>;
      setCachedBusinessSettings(updated);
      seedSettingsCache(updated);
      const normalized = normalizeShopSettings(updated, shopSettings) as Record<string, string>;
      setShopSettings((prev) => ({ ...prev, ...normalized }));
      setShopInitial({ ...normalized });
      const savedPrint = normalizePrintSettings(updated.printSettings ?? updated.print_settings);
      setPrintSettings(savedPrint);
      setPrintSettingsInitial({ ...savedPrint });
      setThermalWidth(savedPrint.paperWidth);
      setSettingsVersion(Number(updated.version) || settingsVersion);
      setPublicSiteStale(Boolean(updated.publicSiteStale));
      setShopStaleFields(Array.isArray((updated as Record<string, unknown>).staleFields) ? ((updated as Record<string, unknown>).staleFields as string[]) : []);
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
        const data = (err as { response?: { data?: { detail?: unknown; conflicts?: unknown; last_editor?: { name?: string | null; at?: string | null } | null } } })?.response?.data;
        const conflicts = Array.isArray(data?.conflicts)
          ? (data.conflicts as Array<{ field: string; base: unknown; server: unknown; incoming: unknown }>)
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
      toast.error(errorHeadline(lines, ot("settings.saveFailedFallback")));
    } finally {
      setLoading(false);
    }
  };

  const normalizeServerField = (field: string | undefined): ShopField | null => {
    if (!field) return null;
    const compact = field.toLowerCase().replace(/[^a-z]/g, "");
    const map: Record<string, ShopField> = {
      salonname: "salon_name",
      legalname: "legal_name",
      taxid: "tax_id",
      businessemail: "business_email",
      shopphone: "shop_phone",
      shopwhatsapp: "shop_whatsapp",
      address: "address",
      addresscountry: "address_country",
      addresscity: "address_city",
      addressarea: "address_area",
      addressstreet: "address_street",
      addressbuilding: "address_building",
      addressdetails: "address_details",
      logourl: "logo_url",
      googlemapsurl: "google_maps_url",
      receiptfooter: "receipt_footer",
      currency: "currency",
      taxrate: "tax_rate",
    };
    return map[compact] ?? null;
  };

  const formatConflictMeta = (editor: { name?: string | null; at?: string | null } | null | undefined): string | null => {
    if (!editor) return null;
    const when = editor.at
      ? new Date(editor.at).toLocaleString(isArabic ? "ar-EG" : "en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "—";
    return ot("settings.conflictEditedBy", { name: editor.name || "—", when });
  };

  const conflictFieldLabel = (field: string): string => {
    const shopField = normalizeServerField(field);
    if (shopField === "tax_rate") return t("pos:settings_tax.label");
    const labels: Partial<Record<ShopField, string>> = {
      salon_name: "settings.tradeName",
      legal_name: "settings.legalName",
      tax_id: "settings.taxId",
      business_email: "settings.businessEmail",
      shop_phone: "settings.contactLabel",
      shop_whatsapp: "settings.whatsappLabel",
      address: "settings.addressLabel",
      address_country: "settings.addressPart.country",
      address_city: "settings.addressPart.city",
      address_area: "settings.addressPart.area",
      address_street: "settings.addressPart.street",
      address_building: "settings.addressPart.building",
      address_details: "settings.addressPart.details",
      logo_url: "settings.logoTitle",
      google_maps_url: "settings.mapsLabel",
      receipt_footer: "settings.footerLabel",
      currency: "settings.currencyLabel",
    };
    return shopField && labels[shopField] ? ot(labels[shopField] as string) : ot("settings.tabShop");
  };

  const auditActionLabel = (action: string): string => {
    if (action === "PUBLISH_PUBLIC_SITE") return ot("settings.auditActionPublish");
    if (action === "UPDATE_WORKING_HOURS") return ot("settings.auditActionHours");
    if (action === "UPDATE_BUSINESS_SETTINGS") return ot("settings.auditActionUpdate");
    return String(action).replace(/_/g, " ").toLowerCase();
  };

  const getShopFieldError = (field: ShopField): string | null => {
    const local = shopFieldErrors[field];
    if (local) return local;
    const server = shopSaveErrors.find((line) => normalizeServerField(line.field) === field)?.message;
    return server ?? null;
  };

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
    const target = scope.querySelector<HTMLElement>(`#${fieldId}`) ?? scope.querySelector<HTMLElement>(`#${fieldId} input`);
    target?.focus();
  };

  const goToSettingsDestination = (dest: { tab: string; fieldId: string | null }) => {
    setSettingsSearchOpen(false);
    setSettingsSearch("");
    if (dest.tab !== activeTab) requestTab(dest.tab);
    if (dest.fieldId) {
      const fieldId = dest.fieldId;
      // The shop form mounts after its fetch/skeleton; retry once mounted.
      window.setTimeout(() => focusShopField(fieldId), 450);
      window.setTimeout(() => focusShopField(fieldId), 1100);
    }
  };

  // Keep the active tab visible in the horizontal strip on narrow screens:
  // arriving via a deep link (?tab=loyalty) used to land with the selected
  // pill scrolled out of view.
  useEffect(() => {
    const strip = tabListRef.current;
    const selected = strip?.querySelector<HTMLElement>(`#settings-tab-${activeTab}`);
    if (!strip || !selected) return;
    const left = Math.max(0, selected.offsetLeft - strip.clientWidth / 2 + selected.clientWidth / 2);
    if (typeof strip.scrollTo === "function") {
      strip.scrollTo({ left, behavior: reducedMotion ? "auto" : "smooth" });
    } else {
      strip.scrollLeft = left;
    }
  }, [activeTab, reducedMotion]);

  const getFieldDescribedBy = (field: ShopField, hintId?: string): string | undefined => {
    const errorId = field === "google_maps_url" ? "settings-maps-url-error" : `settings-${field.replace(/_/g, "-")}-error`;
    const ids = [hintId, getShopFieldError(field) ? errorId : null].filter(Boolean);
    return ids.length ? ids.join(" ") : undefined;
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
      const settingsData = (adaptObject(res, {}) || {}) as Record<string, unknown>;
      const normalized = normalizeShopSettings(settingsData, {}) as Record<string, string>;
      // Inspection only: keep the stale expectedVersion so a plain save re-conflicts.
      setShopConflictServer({ ...normalized });
      setShopConflictVersion(Number(settingsData.version) || undefined);
      const changedKeys = SHOP_FIELD_KEYS.filter(
        (key) =>
          String((shopInitial as Record<string, unknown> | null)?.[key] ?? "") !== String(normalized[key] ?? ""),
      );
      setShopConflictFields(
        changedKeys.map((field) => ({
          field,
          base: shopInitial?.[field as keyof typeof shopInitial] ?? "",
          server: normalized[field],
          incoming: (shopSettings as Record<string, unknown>)[field] ?? "",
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
      setShopStaleFields(Array.isArray((updated as Record<string, unknown>).staleFields) ? ((updated as Record<string, unknown>).staleFields as string[]) : []);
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
      const res = await api.put("/business-settings", {
        logoUrl: "",
        ...(settingsVersion ? { expectedVersion: settingsVersion } : {}),
      });
      setCachedBusinessSettings(adaptObject(res, {}));
      seedSettingsCache(adaptObject(res, {}));
      // Only clear logo; preserve all unsaved shop edits and other initial fields.
      setShopSettings((prev) => ({ ...prev, logo_url: "", logoUrl: "" }));
      setShopInitial((prev) => (prev ? { ...prev, logo_url: "", logoUrl: "" } : prev));
      toast.success(ot("settings.logoRemoved"));
    } catch {
      toast.error(ot("settings.logoRemoveFailed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="erp-page-container space-y-10 pb-24">
      <PageHeader
        title={isOwnerLike ? ot("settings.settingsTitle") : ot("settings.tabHours")}
        subtitle={
          isOwnerLike
            ? ot("settings.settingsSubtitle")
            : ot("settings.managerSubtitle")
        }
        icon={SettingsIcon}
        className={undefined}
        actions={
          <Badge
            variant="primary"
            className="h-10 rounded-xl px-5 text-label-sm font-semibold bg-accent/10 text-accent border-none shadow-sm"
          >
            <ShieldCheck size={16} className="ms-2" strokeWidth={2.5} />{" "}
            {isOwnerLike ? ot("settings.ownerAccess") : ot("settings.managerAccess")}
          </Badge>
        }
      />
      {!isOwnerLike && (
        <div className="rounded-2xl border border-warning-line bg-warning-bg px-4 py-3 flex items-center gap-3 text-label-sm font-semibold text-warning-content">
          <Clock size={16} className="shrink-0" />
          {ot("settings.managerOnlyNote")}
        </div>
      )}

      {isOwnerLike && publicSiteStale && (
        <div
          role="status"
          className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-info-line bg-info-bg px-4 py-3"
        >
          <Globe size={16} className="shrink-0 text-info" />
          <div className="flex-1 space-y-1">
            <p className="text-label-sm font-semibold leading-relaxed text-info-content">
              {ot("settings.staleNote")}
            </p>
            <p className="text-label-sm text-info-content/80">{ot("settings.publishHint")}</p>
            {shopStaleFields.length > 0 && (
              <p className="text-label-sm text-info-content/80">
                {ot("settings.staleFieldsLabel")}: {shopStaleFields.join(listSeparator)}
              </p>
            )}
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={handlePublish}
            loading={publishing}
            className="h-8 shrink-0 rounded-xl px-4 text-label-sm font-semibold"
          >
            <Upload size={13} className="ms-1" /> {ot("settings.publishNow")}
          </Button>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-10">
        {/* Advanced Settings Navigation Sidebar */}
        <aside className="w-full lg:w-[320px] shrink-0">
          <div className="relative mb-3">
            <Search size={15} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-content-secondary" aria-hidden="true" />
            <Input
              value={settingsSearch}
              onChange={(e) => {
                setSettingsSearch(e.target.value);
                setSettingsSearchOpen(true);
              }}
              onFocus={() => setSettingsSearchOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSettingsSearchOpen(false);
                if (e.key === "Enter" && filteredDestinations[0]) {
                  e.preventDefault();
                  goToSettingsDestination(filteredDestinations[0]);
                }
              }}
              placeholder={ot("settings.searchPlaceholder")}
              aria-label={ot("settings.searchPlaceholder")}
              className="h-11 ps-10 rounded-xl bg-raised border-line/60 font-medium"
            />
            {settingsSearchOpen && settingsSearch.trim() && (
              <div
                role="listbox"
                className="absolute inset-x-0 top-full z-30 mt-2 max-h-72 overflow-y-auto rounded-2xl border border-line bg-raised p-1.5 shadow-premium"
              >
                {filteredDestinations.length === 0 ? (
                  <p className="px-3 py-2 text-label-sm font-semibold text-content-secondary">
                    {ot("settings.searchNoResults")}
                  </p>
                ) : (
                  filteredDestinations.map((dest) => (
                    <button
                      key={dest.id}
                      type="button"
                      role="option"
                      aria-selected="false"
                      onClick={() => goToSettingsDestination(dest)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-start text-label-sm font-semibold text-content transition-colors hover:bg-sunken"
                    >
                      <span className="min-w-0 truncate">{dest.label}</span>
                      <span className="shrink-0 text-[10px] font-bold text-content-secondary">
                        {ot("settings.searchIn", {
                          tab: ot(SETTINGS_TABS.find((tab) => tab.id === dest.tab)?.key ?? "settings.tabShop"),
                        })}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          <div
            ref={tabListRef}
            role="tablist"
            aria-label={ot("settings.tabsAria")}
            aria-orientation="vertical"
            className="sticky top-24 flex lg:flex-col gap-2 overflow-x-auto pb-4 lg:pb-2 no-scrollbar snap-x snap-mandatory bg-raised/60 lg:bg-raised/60 p-2 rounded-2xl border border-line lg:p-3 [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)] lg:[mask-image:none]"
          >
            {groupedTabs.map((group) => (
              <div
                key={group.id}
                role="group"
                aria-labelledby={`settings-group-${group.id}`}
                className="contents lg:flex lg:flex-col lg:gap-1.5"
              >
                <span
                  id={`settings-group-${group.id}`}
                  className="hidden lg:block px-2 pt-2 pb-1 text-[10px] font-black tracking-widest uppercase text-content-tertiary"
                >
                  {ot(group.labelKey)}
                </span>
                {group.tabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      id={`settings-tab-${tab.id}`}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      aria-controls={isActive ? `settings-panel-${tab.id}` : undefined}
                      tabIndex={isActive ? 0 : -1}
                      onKeyDown={handleTabKeyDown}
                      onClick={() => requestTab(tab.id)}
                      className={cn(
                        "relative flex items-center justify-between min-w-[205px] lg:min-w-full px-4 py-3 rounded-xl transition-colors duration-base group snap-start border",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                        isActive
                          ? "bg-accent/10 text-accent border-accent/25 z-10"
                          : "bg-transparent text-content-secondary hover:bg-sunken hover:text-accent border-transparent",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors",
                            isActive
                              ? "bg-accent/15 text-accent"
                              : "bg-sunken text-content-secondary group-hover:bg-accent/10 group-hover:text-accent",
                          )}
                        >
                          <Icon size={18} strokeWidth={isActive ? 2.5 : 2} />
                        </div>
                        <span className="whitespace-nowrap text-label-sm font-semibold">
                          {ot(tab.key)}
                        </span>
                      </div>

                      <div
                        className={cn(
                          "h-6 w-6 shrink-0 rounded-lg flex items-center justify-center transition-colors",
                          isActive
                            ? cn("bg-accent/15 text-accent", isRtl && "rotate-180")
                            : "opacity-0",
                        )}
                      >
                        <ChevronRight size={14} strokeWidth={3} />
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

        </aside>

        {/* Dynamic Content Workspace */}
        <main
          role="tabpanel"
          id={`settings-panel-${activeTab}`}
          aria-labelledby={`settings-tab-${activeTab}`}
          tabIndex={-1}
          className="flex-1 min-w-0 focus-visible:outline-none"
        >
          <AnimatePresence>
            <motion.div
              key={activeTab}
              initial={reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
              transition={{ duration: reducedMotion ? 0.01 : 0.2, ease: "easeOut" }}
            >
              {activeTab === "shop" && initialLoading && (
                <div className="space-y-4" role="status" aria-busy="true" aria-label={ot("settings.loadingSubtitle")}>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <SkeletonCard variant="stats" />
                    <SkeletonCard variant="stats" />
                  </div>
                  <SkeletonCard variant="content" />
                </div>
              )}

              {activeTab === "shop" && !initialLoading && loadError && (
                <PremiumCard className="border-dashed">
                  <div className="flex flex-col items-center gap-4 py-10 text-center" role="alert">
                    <p className="text-lg font-semibold text-content">{ot("settings.loadErrorTitle")}</p>
                    <p className="max-w-md text-sm text-content-secondary">{loadError}</p>
                    <Button onClick={fetchData} loading={initialLoading || loading}>
                      <Activity size={16} className="ms-1" /> {ot("settings.retry")}
                    </Button>
                  </div>
                </PremiumCard>
              )}

              {activeTab === "shop" && !initialLoading && !loadError && (
                <div className="space-y-6">
                  {draftAvailable && (
                    <div
                      role="status"
                      className="flex flex-col gap-3 rounded-2xl border border-warning-line bg-warning-bg px-4 py-3 sm:flex-row sm:items-center"
                    >
                      <p className="flex-1 text-label-sm font-semibold text-warning">
                        {ot("settings.draftFound")}
                      </p>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setShopSettings((prev) => ({ ...prev, ...draftAvailable.shop }));
                            setPrintSettings(draftAvailable.print);
                            setDraftAvailable(null);
                          }}
                          className="h-9 rounded-xl px-4 text-label-sm font-semibold"
                        >
                          {ot("settings.draftRestore")}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            try {
                              window.localStorage.removeItem(SHOP_DRAFT_STORAGE_KEY);
                            } catch {
                              /* storage unavailable */
                            }
                            setDraftAvailable(null);
                          }}
                          className="h-9 rounded-xl px-4 text-label-sm font-semibold"
                        >
                          {ot("settings.draftDiscard")}
                        </Button>
                      </div>
                    </div>
                  )}
                  <form
                    ref={shopFormRef}
                    onSubmit={handleShopSubmit}
                    noValidate
                    aria-busy={loading || shopSaveState === "saving"}
                    className="space-y-6"
                  >
                  <ContentPanel
                    title={ot("settings.identityTitle")}
                    subtitle={ot("settings.identitySubtitle")}
                    actions={
                      <div className="flex items-center gap-2">
                        {shopIsDirty && (
                          <Badge variant="warning" className="rounded-full px-3 py-1 text-label-sm font-semibold">
                            {ot("settings.unsavedBadge")}
                          </Badge>
                        )}
                      </div>
                    }
                    className="overflow-hidden"
                  >
                    {shopConflict && (
                      <ConflictBanner
                        message={shopConflict}
                        meta={conflictMeta ?? undefined}
                        mineLabel={ot("settings.conflictColumnMine")}
                        serverLabel={ot("settings.conflictColumnServer")}
                        fieldLabel={ot("settings.conflictFieldColumn")}
                        caption={ot("settings.conflictDiffCaption")}
                        diff={shopConflictFields.map((line) => {
                          const base = String(line.base ?? "");
                          const mineChanged = String(line.incoming ?? "") !== base;
                          return {
                            label: conflictFieldLabel(line.field),
                            mine: String(line.incoming ?? ""),
                            server: String(line.server ?? ""),
                            note: mineChanged ? ot("settings.conflictBoth") : ot("settings.conflictServerOnly"),
                          };
                        })}
                        actions={[
                          {
                            id: "show-server",
                            label: ot("settings.conflictShowServer"),
                            icon: Activity,
                            onClick: () => void handleConflictFetchLatest(),
                          },
                          {
                            id: "merge",
                            label: ot("settings.conflictMergeMine"),
                            icon: GitMerge,
                            onClick: () => setMergeOpen(true),
                          },
                          {
                            id: "keep",
                            label: ot("settings.conflictKeepMine"),
                            onClick: keepConflictDraft,
                          },
                          ...(shopConflictServer
                            ? [
                                {
                                  id: "use-server",
                                  label: ot("settings.conflictUseServer"),
                                  onClick: () => setUseServerOpen(true),
                                  tone: "danger" as const,
                                },
                              ]
                            : []),
                        ]}
                      />
                    )}

                    {shopSaveErrors.length > 0 && (
                      <div
                        role="alert"
                        className="mb-4 rounded-xl border border-danger-line bg-danger-bg px-4 py-3"
                      >
                        <p className="flex items-center gap-2 text-label-sm font-semibold text-danger-content">
                          <ShieldCheck size={16} className="shrink-0" />
                          {shopSaveErrors.length === 1
                            ? ot("settings.saveFailedOne")
                            : ot("settings.saveFailedMany", { count: shopSaveErrors.length })}
                        </p>
                        <ul className="mt-2 space-y-1 pe-4">
                          {shopSaveErrors.map((line, index) => (
                            <li
                              key={`${line.field ?? "err"}-${index}`}
                              className="text-label-sm text-danger-content"
                            >
                              {line.field ? (
                                <span className="font-semibold">{line.field}: </span>
                              ) : null}
                              {line.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <section aria-labelledby="settings-completion" className="rounded-2xl border border-line bg-sunken p-4">
                      <h3 id="settings-completion" className="text-label-sm font-semibold text-content">{ot("settings.complete", { done: shopCompleteness.done, total: shopCompleteness.total })}</h3>
                      <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        {shopCompletenessChecks.map((check) => (
                          <li key={check.id}>
                            <button
                              type="button"
                              onClick={() => focusShopField(check.field)}
                              className={cn(
                                "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start text-label-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                                check.done ? "border-success-line bg-success-bg text-success-content" : "border-line bg-raised text-content-secondary hover:border-accent hover:text-accent",
                              )}
                            >
                              <span className="min-w-0 truncate">{check.label}</span>
                              {check.done ? <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" /> : <Circle size={16} className="shrink-0" aria-hidden="true" />}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>

                    <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6">
                      {/* Logo + receipt preview */}
                      <div className="space-y-4">
                        <div
                          id="settings-logo-dropzone"
                          tabIndex={-1}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.currentTarget.classList.add("border-accent", "bg-accent-soft");
                          }}
                          onDragLeave={(e) => {
                            e.currentTarget.classList.remove("border-accent", "bg-accent-soft");
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.currentTarget.classList.remove("border-accent", "bg-accent-soft");
                            const f = e.dataTransfer.files?.[0];
                            if (f) void uploadLogoFile(f);
                          }}
                          className="rounded-2xl border-2 border-dashed border-line bg-sunken/30 p-5 flex flex-col items-center gap-4 text-center transition-colors"
                        >
                          <div className="h-24 w-24 rounded-2xl bg-raised border border-line flex items-center justify-center overflow-hidden shadow-sm shrink-0">
                            {getLogoPreviewUrl() ? (
                              <img
                                src={getLogoPreviewUrl() ?? ""}
                                className="h-full w-full object-contain p-2"
                                alt={ot("settings.logoAlt")}
                              />
                            ) : (
                              <ImageIcon className="text-content-secondary/30 w-10 h-10" />
                            )}
                          </div>
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-content">{ot("settings.logoTitle")}</p>
                            <p className="text-label-sm font-bold leading-relaxed text-content-secondary">
                              {ot("settings.logoHint")}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                            <label
                              className={cn(
                                "h-9 px-5 rounded-xl bg-accent text-on-accent font-semibold text-xs flex items-center gap-2 cursor-pointer hover:shadow-md transition-colors active:scale-100",
                                logoUploading && "opacity-60 pointer-events-none",
                              )}
                            >
                              <Upload size={14} strokeWidth={2.5} />
                              {logoUploading ? ot("settings.uploading") : ot("settings.uploadLogo")}
                              <input
                                id="settings-logo-upload"
                                type="file"
                                name="logo_url"
                                className="hidden"
                                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                                onChange={handleLogoUpload}
                                disabled={logoUploading}
                                aria-label={ot("settings.uploadLogo")}
                              />
                            </label>
                            {getLogoPreviewUrl() && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setLogoRemoveOpen(true)}
                                loading={loading}
                                disabled={!settingsReady || logoUploading}
                                className="h-9 rounded-xl text-danger hover:bg-danger border-danger-line font-semibold text-xs dark:hover:bg-danger/40"
                              >
                                {ot("settings.remove")}
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* Receipt preview */}
                        <div id="settings-receipt-preview" className="rounded-2xl border border-line bg-raised overflow-hidden print:w-full print:border-none" style={{ maxWidth: receiptPreviewMode === "thermal" ? `${thermalWidth}px` : undefined }}>
                          <div className="px-4 py-3 border-b border-line/60 bg-sunken/40 flex items-center gap-2">
                            <Receipt size={14} className="text-content-secondary" />
                            <span className="text-label-sm font-semibold text-content-secondary">
                              {ot("settings.receiptPreview")}
                            </span>
                            <span className="me-auto text-label-sm font-bold text-content-secondary">{ot("settings.live")}</span>
                            <SecondarySwitcher
                              tabs={[
                                { id: "digital", label: ot("settings.receiptModeDigital") },
                                { id: "80mm", label: ot("settings.receiptMode80") },
                                { id: "58mm", label: ot("settings.receiptMode58") },
                              ]}
                              value={receiptPreviewMode === "digital" ? "digital" : `${thermalWidth}mm`}
                              onChange={(id) => {
                                if (id === "digital") setReceiptPreviewMode("digital");
                                else {
                                  setReceiptPreviewMode("thermal");
                                  setThermalWidth(id === "58mm" ? 58 : 80);
                                    setPrintSettings((prev) => ({ ...prev, paperWidth: id === "58mm" ? 58 : 80 }));
                                }
                              }}
                              label={ot("settings.receiptPreview")}
                              className="border-none bg-transparent p-0"
                            />
                            <button
                              type="button"
                              onClick={() => window.print()}
                              className="min-h-9 rounded-lg border border-line p-2 hover:border-accent hover:text-accent"
                              aria-label={ot("settings.printReceipt")}
                              title={ot("settings.printReceipt")}
                            >
                              <Printer size={14} aria-hidden="true" />
                            </button>
                          </div>
                          <div className="p-4 flex flex-col items-center gap-2 text-center">
                            {printSettings.showLogo && getLogoPreviewUrl() ? (
                              <img
                                src={getLogoPreviewUrl() ?? ""}
                                alt=""
                                className="h-10 w-10 object-contain rounded-lg border border-line bg-raised p-1"
                              />
                            ) : (
                              <div className="h-10 w-10 rounded-lg border border-dashed border-line bg-sunken flex items-center justify-center">
                                <Store size={16} className="text-content-secondary/40" />
                              </div>
                            )}
                            <p className="text-sm font-semibold text-content leading-tight truncate max-w-full">
                              {shopSettings.salon_name.trim() || ot("settings.shopNameFallback")}
                            </p>
                            {shopSettings.legal_name.trim() ? <p className="text-label-sm text-content-secondary truncate max-w-full">{shopSettings.legal_name.trim()}</p> : null}
                            {shopSettings.tax_id.trim() ? <p className="text-label-sm text-content-secondary tabular-nums">{ot("settings.taxId")}: {shopSettings.tax_id.trim()}</p> : null}
                            {shopSettings.business_email.trim() ? <a href={`mailto:${shopSettings.business_email.trim()}`} dir="ltr" className="text-label-sm text-accent hover:underline break-all">{shopSettings.business_email.trim()}</a> : null}
                            <div className="flex flex-wrap items-center justify-center gap-2 text-label-sm font-semibold text-content-secondary tabular-nums leading-relaxed">
                              {shopSettings.shop_phone.trim() ? (
                                <a href={`tel:${shopSettings.shop_phone.trim()}`} className="hover:text-accent hover:underline">{shopSettings.shop_phone.trim()}</a>
                              ) : null}
                              {shopSettings.shop_whatsapp.trim() ? (
                                <a href={`https://wa.me/${shopSettings.shop_whatsapp.trim().replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className="hover:text-accent hover:underline">WhatsApp</a>
                              ) : null}
                              {!shopSettings.shop_phone.trim() && !shopSettings.shop_whatsapp.trim() ? ot("settings.contactFallback") : null}
                              <button type="button" onClick={() => void copyText([shopSettings.shop_phone.trim(), shopSettings.shop_whatsapp.trim()].filter(Boolean).join(" "))} className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-sunken" aria-label={ot("settings.contactLabel")}>
                                <Copy size={13} aria-hidden="true" />
                              </button>
                            </div>
                            {composeAddress(shopSettings as unknown as Record<string, string>) ? (
                              <p className="text-label-sm font-medium text-content-secondary leading-relaxed max-w-full break-words">{composeAddress(shopSettings as unknown as Record<string, string>)}</p>
                            ) : null}
                            {shopSettings.google_maps_url.trim() && (
                              <a
                                href={shopSettings.google_maps_url.trim()}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-label-sm font-semibold text-accent hover:underline"
                              >
                                <MapPin size={12} /> {ot("settings.openMap")} <ExternalLink size={10} />
                              </a>
                            )}
                            <div className="w-full border-t border-dashed border-line my-1" />
                            <p className="text-label-sm font-bold leading-relaxed text-content-secondary whitespace-pre-wrap break-words max-w-full">
                              {shopSettings.receipt_footer.trim() || ot("settings.footerFallback")}
                            </p>
                            <p className="text-label-sm font-bold text-content-secondary/60">{ot("settings.currencyLine", { code: shopSettings.currency || "EGP" })}</p>
                            {printSettings.showTax && Number(shopSettings.tax_rate || 0) > 0 && (
                              <p className="text-label-sm font-bold text-content-secondary/60">
                                {t("pos:settings_tax.preview_tax", {
                                  rate: Number(shopSettings.tax_rate),
                                })}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Persisted print preferences */}
                        <div className="rounded-2xl border border-line bg-sunken/40 p-4 space-y-3 print:hidden">
                          <div>
                            <p className="text-label-sm font-semibold text-content">{ot("settings.printSettingsTitle")}</p>
                            <p className="text-label-sm text-content-secondary">{ot("settings.printSettingsSubtitle")}</p>
                          </div>
                          <div className="space-y-2.5">
                            <label htmlFor="settings-print-logo" className="flex items-center justify-between gap-3 rounded-xl border border-line bg-raised px-3 py-2 text-label-sm font-semibold text-content">
                              {ot("settings.printShowLogo")}
                              <Switch
                                id="settings-print-logo"
                                checked={printSettings.showLogo}
                                onCheckedChange={(checked) => setPrintSettings((prev) => ({ ...prev, showLogo: checked }))}
                              />
                            </label>
                            <label htmlFor="settings-print-tax" className="flex items-center justify-between gap-3 rounded-xl border border-line bg-raised px-3 py-2 text-label-sm font-semibold text-content">
                              {ot("settings.printShowTax")}
                              <Switch
                                id="settings-print-tax"
                                checked={printSettings.showTax}
                                onCheckedChange={(checked) => setPrintSettings((prev) => ({ ...prev, showTax: checked }))}
                              />
                            </label>
                            <label htmlFor="settings-print-auto" className="flex items-center justify-between gap-3 rounded-xl border border-line bg-raised px-3 py-2 text-label-sm font-semibold text-content">
                              {ot("settings.printAutoPrint")}
                              <Switch
                                id="settings-print-auto"
                                checked={printSettings.autoPrint}
                                onCheckedChange={(checked) => setPrintSettings((prev) => ({ ...prev, autoPrint: checked }))}
                              />
                            </label>
                          </div>
                        </div>
                      </div>

                      {/* Form */}
                      <div className="space-y-5 min-w-0">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label htmlFor="settings-salon-name" className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                              <Store size={11} /> {ot("settings.tradeName")} <span className="text-danger">*</span>
                            </label>
                            <Input
                              id="settings-salon-name"
                              name="salon_name"
                              value={shopSettings.salon_name}
                              onChange={(e) => setShopSettings({ ...shopSettings, salon_name: e.target.value })}
                              maxLength={255}
                              placeholder={ot("settings.salonNamePlaceholder")}
                              required
                              aria-required="true"
                              aria-invalid={Boolean(getShopFieldError("salon_name"))}
                              aria-describedby={getFieldDescribedBy("salon_name", "settings-salon-name-hint")}
                              aria-errormessage={getShopFieldError("salon_name") ? "settings-salon-name-error" : undefined}
                              className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                            />
                            <p id="settings-salon-name-hint" className="text-label-sm text-content-secondary tabular-nums">
                              {shopSettings.salon_name.length}/255
                            </p>
                            {getShopFieldError("salon_name") && (
                              <p id="settings-salon-name-error" role="alert" className="text-label-sm font-semibold text-danger-content">
                                {getShopFieldError("salon_name")}
                              </p>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            <label htmlFor="settings-legal-name" className="text-label-sm font-semibold text-content-secondary">{ot("settings.legalName")}</label>
                            <Input
                              id="settings-legal-name"
                              name="legal_name"
                              value={shopSettings.legal_name}
                              onChange={(e) => setShopSettings({ ...shopSettings, legal_name: e.target.value })}
                              maxLength={255}
                              aria-invalid={Boolean(getShopFieldError("legal_name"))}
                              aria-describedby={getShopFieldError("legal_name") ? "settings-legal-name-error" : undefined}
                              aria-errormessage={getShopFieldError("legal_name") ? "settings-legal-name-error" : undefined}
                              className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                            />
                            {getShopFieldError("legal_name") && <p id="settings-legal-name-error" role="alert" className="text-label-sm text-danger-content">{getShopFieldError("legal_name")}</p>}
                          </div>
                          <div className="space-y-1.5">
                            <label htmlFor="settings-tax-id" className="text-label-sm font-semibold text-content-secondary">{ot("settings.taxId")}</label>
                            <Input id="settings-tax-id" name="tax_id" value={shopSettings.tax_id} onChange={(e) => setShopSettings({ ...shopSettings, tax_id: e.target.value })} maxLength={100} className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised" />
                          </div>
                          <div className="space-y-1.5">
                            <label htmlFor="settings-business-email" className="text-label-sm font-semibold text-content-secondary">{ot("settings.businessEmail")}</label>
                            <Input id="settings-business-email" name="business_email" type="email" value={shopSettings.business_email} onChange={(e) => setShopSettings({ ...shopSettings, business_email: e.target.value })} maxLength={255} dir="ltr" aria-invalid={Boolean(getShopFieldError("business_email"))} aria-describedby={getShopFieldError("business_email") ? "settings-business-email-error" : undefined} aria-errormessage={getShopFieldError("business_email") ? "settings-business-email-error" : undefined} className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised" />
                            {getShopFieldError("business_email") && <p id="settings-business-email-error" role="alert" className="text-label-sm text-danger-content">{getShopFieldError("business_email")}</p>}
                          </div>
                          <div className="space-y-1.5">
                            <label htmlFor="settings-shop-phone" className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                              <Phone size={11} /> {ot("settings.contactLabel")}
                            </label>
                            <Input
                              id="settings-shop-phone"
                              name="shop_phone"
                              value={shopSettings.shop_phone}
                              onChange={(e) => setShopSettings({ ...shopSettings, shop_phone: e.target.value })}
                              maxLength={30}
                              inputMode="tel"
                              placeholder={ot("settings.phonePlaceholder")}
                              aria-invalid={Boolean(getShopFieldError("shop_phone"))}
                              aria-describedby={getFieldDescribedBy("shop_phone", "settings-shop-phone-hint")}
                              aria-errormessage={getShopFieldError("shop_phone") ? "settings-shop-phone-error" : undefined}
                              className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                              dir="ltr"
                            />
                            <p id="settings-shop-phone-hint" className="text-label-sm text-content-secondary">{ot("settings.thermalHint")}</p>
                            {getShopFieldError("shop_phone") && (
                              <p id="settings-shop-phone-error" role="alert" className="text-label-sm font-semibold text-danger-content">{getShopFieldError("shop_phone")}</p>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            <label htmlFor="settings-shop-whatsapp" className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                              <MessageCircle size={11} /> {ot("settings.whatsappLabel")}
                            </label>
                            <Input
                              id="settings-shop-whatsapp"
                              name="shop_whatsapp"
                              value={shopSettings.shop_whatsapp}
                              onChange={(e) => setShopSettings({ ...shopSettings, shop_whatsapp: e.target.value })}
                              maxLength={30}
                              inputMode="tel"
                              placeholder={ot("settings.whatsappPlaceholder")}
                              aria-invalid={Boolean(getShopFieldError("shop_whatsapp"))}
                              aria-describedby={getFieldDescribedBy("shop_whatsapp", "settings-shop-whatsapp-hint")}
                              aria-errormessage={getShopFieldError("shop_whatsapp") ? "settings-shop-whatsapp-error" : undefined}
                              className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                              dir="ltr"
                            />
                            <p id="settings-shop-whatsapp-hint" className="text-label-sm text-content-secondary">{ot("settings.bookingHint")}</p>
                            {getShopFieldError("shop_whatsapp") && (
                              <p id="settings-shop-whatsapp-error" role="alert" className="text-label-sm font-semibold text-danger-content">{getShopFieldError("shop_whatsapp")}</p>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            <label htmlFor="settings-currency" className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                              <Coins size={11} /> {ot("settings.currencyLabel")}
                            </label>
                            <Select
                              value={shopSettings.currency || "EGP"}
                              onValueChange={(v) => setShopSettings({ ...shopSettings, currency: v })}
                            >
                              <SelectTrigger id="settings-currency" name="currency" className="h-11 rounded-xl bg-sunken border-line/60 font-medium">
                                <SelectValue placeholder={ot("settings.currencyPlaceholder")} />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="EGP">{ot("settings.curEGP")}</SelectItem>
                                <SelectItem value="SAR">{ot("settings.curSAR")}</SelectItem>
                                <SelectItem value="USD">{ot("settings.curUSD")}</SelectItem>
                                <SelectItem value="AED">{ot("settings.curAED")}</SelectItem>
                                {/* The fifth entry used to be a currency
                                    symbol as its value, identical to the EGP
                                    entry above it, which no formatter understood.
                                    The codes above are the contract. */}
                              </SelectContent>
                            </Select>
                            <p className="text-label-sm font-bold text-content-secondary me-1">{ot("settings.invoicesReportsHint")}</p>
                          </div>
                          <div className="space-y-1.5">
                            <label htmlFor="settings-tax-rate" className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                              <Percent size={11} /> {t("pos:settings_tax.label")}
                            </label>
                            <div className="relative">
                              <Input
                                id="settings-tax-rate"
                                name="tax_rate"
                                type="number"
                                min={0}
                                max={100}
                                step="0.5"
                                inputMode="decimal"
                                value={shopSettings.tax_rate}
                                onChange={(e) => setShopSettings({ ...shopSettings, tax_rate: e.target.value })}
                                placeholder="0"
                                aria-invalid={Boolean(getShopFieldError("tax_rate"))}
                                aria-describedby={getFieldDescribedBy("tax_rate", "settings-tax-rate-hint")}
                                aria-errormessage={getShopFieldError("tax_rate") ? "settings-tax-rate-error" : undefined}
                                className="h-11 rounded-xl bg-sunken border-line/60 font-medium ps-4 pe-9 focus:bg-raised"
                                dir="ltr"
                              />
                              <span className="absolute end-3 top-1/2 -translate-y-1/2 text-label-sm text-content-secondary" aria-hidden="true">%</span>
                            </div>
                            <p id="settings-tax-rate-hint" className="text-label-sm text-content-secondary">
                              {t("pos:settings_tax.help")}
                            </p>
                            {getShopFieldError("tax_rate") && (
                              <p id="settings-tax-rate-error" role="alert" className="text-label-sm font-semibold text-danger-content">{getShopFieldError("tax_rate")}</p>
                            )}
                          </div>
                          {/* Cashier discount limit — read-only; edit in Financial rules. */}
                          <div className="space-y-1.5">
                            <span className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                              <Percent size={11} />
                              {t("pos:settings_tax.cashier_discount_limit")}
                            </span>
                            <div
                              id="settings-cashier-discount-limit"
                              role="group"
                              aria-readonly="true"
                              aria-label={t("pos:settings_tax.cashier_discount_limit")}
                              className="flex items-center gap-2 bg-sunken border border-line/60 rounded-lg h-11 px-3 font-medium text-content-secondary"
                            >
                              {shopSettings.cashier_discount_limit_type === "percent"
                                ? t("pos:logic.discount_limit_percent", {
                                    value: shopSettings.cashier_discount_limit_value,
                                  })
                                : formatCurrency(
                                    shopSettings.cashier_discount_limit_value,
                                    shopSettings.currency,
                                  )}
                            </div>
                            <p className="text-label-sm font-bold text-content-secondary me-1">
                              {t("pos:settings_tax.cashier_discount_limit_help")}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-label-sm text-content-secondary">{ot("settings.readOnlyHint")}</span>
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => navigate("/owner/financial-rules")}
                                className="h-auto p-0 text-label-sm font-semibold text-accent underline"
                              >
                                {ot("settings.editFinancialRules")}
                              </Button>
                            </div>
                          </div>
                          {/* Monthly sales target — read-only; edit in Financial rules. */}
                          <div className="space-y-1.5">
                            <span className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                              <Target size={11} />
                              {t("pos:settings_tax.monthly_sales_target")}
                            </span>
                            <div
                              id="settings-monthly-sales-target"
                              role="group"
                              aria-readonly="true"
                              aria-label={t("pos:settings_tax.monthly_sales_target")}
                              className="flex items-center gap-2 bg-sunken border border-line/60 rounded-lg h-11 px-3 font-medium text-content-secondary"
                            >
                              {Number(shopSettings.monthly_revenue_target || 0) > 0
                                ? formatCurrency(
                                    shopSettings.monthly_revenue_target,
                                    shopSettings.currency,
                                  )
                                : "—"}
                            </div>
                            <p className="text-label-sm font-bold text-content-secondary me-1">
                              {t("pos:settings_tax.monthly_sales_target_help")}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-label-sm text-content-secondary">{ot("settings.readOnlyHint")}</span>
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => navigate("/owner/financial-rules")}
                                className="h-auto p-0 text-label-sm font-semibold text-accent underline"
                              >
                                {ot("settings.editFinancialRules")}
                              </Button>
                            </div>
                          </div>
                          <div className="md:col-span-2 space-y-3 rounded-2xl border border-line bg-sunken/30 p-4">
                            <div className="flex items-center gap-2">
                              <MapPin size={13} className="text-accent" />
                              <p className="text-label-sm font-semibold text-content">{ot("settings.addressLabel")}</p>
                            </div>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              {([
                                ["address_country", "settings.addressPart.country", 100],
                                ["address_city", "settings.addressPart.city", 100],
                                ["address_area", "settings.addressPart.area", 100],
                                ["address_street", "settings.addressPart.street", 200],
                                ["address_building", "settings.addressPart.building", 50],
                                ["address_details", "settings.addressPart.details", 500],
                              ] as Array<[ShopField, string, number]>).map(([field, labelKey, max]) => {
                                const error = getShopFieldError(field);
                                const fieldId = `settings-${field.replace(/_/g, "-")}`;
                                return (
                                  <div key={field} className="space-y-1.5">
                                    <label htmlFor={fieldId} className="block text-label-sm font-semibold text-content-secondary">{ot(labelKey)}</label>
                                    <Input
                                      id={fieldId}
                                      name={field}
                                      value={shopSettings[field]}
                                      onChange={(e) => setShopSettings({ ...shopSettings, [field]: e.target.value })}
                                      maxLength={max}
                                      aria-invalid={Boolean(error)}
                                      aria-describedby={error ? `${fieldId}-error` : undefined}
                                      aria-errormessage={error ? `${fieldId}-error` : undefined}
                                      className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                                    />
                                    {error && (
                                      <p id={`${fieldId}-error`} role="alert" className="text-label-sm font-semibold text-danger-content">{error}</p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                            <div className="rounded-xl border border-line bg-raised px-3 py-2">
                              <p className="text-label-sm font-semibold text-content-secondary">{ot("settings.addressPreview")}</p>
                              <p className="text-label-sm font-medium text-content break-words">
                                {composeAddress(shopSettings as unknown as Record<string, string>) || ot("settings.contactFallback")}
                              </p>
                            </div>
                            {getShopFieldError("address") && (
                              <p role="alert" className="text-label-sm font-semibold text-danger-content">{getShopFieldError("address")}</p>
                            )}
                          </div>
                          <div className="md:col-span-2 space-y-1.5">
                            <label htmlFor="settings-maps-url" className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                              <Globe size={11} /> {ot("settings.mapsLabel")}
                            </label>
                            <div className="flex gap-2">
                              <Input
                                id="settings-maps-url"
                                name="google_maps_url"
                                type="url"
                                value={shopSettings.google_maps_url}
                                onChange={(e) => setShopSettings({ ...shopSettings, google_maps_url: e.target.value, googleMapsUrl: e.target.value })}
                                maxLength={1000}
                                placeholder={ot("settings.mapsPlaceholder")}
                                aria-invalid={Boolean(getShopFieldError("google_maps_url"))}
                                aria-describedby={getFieldDescribedBy("google_maps_url", "settings-maps-url-hint")}
                                aria-errormessage={getShopFieldError("google_maps_url") ? "settings-maps-url-error" : undefined}
                                className="h-11 flex-1 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                                dir="ltr"
                              />
                              {shopSettings.google_maps_url.trim() && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon"
                                  className="h-11 w-11 rounded-xl shrink-0 active:scale-100"
                                  onClick={() => window.open(shopSettings.google_maps_url.trim(), "_blank", "noopener,noreferrer")}
                                  title={ot("settings.openMapTitle")}
                                  aria-label={ot("settings.openMapAria")}
                                >
                                  <ExternalLink size={16} />
                                </Button>
                              )}
                            </div>
                            <p id="settings-maps-url-hint" className="text-label-sm text-content-secondary">{ot("settings.mapButtonHint")}</p>
                            {getShopFieldError("google_maps_url") && (
                              <p id="settings-maps-url-error" role="alert" className="text-label-sm font-semibold text-danger-content">{getShopFieldError("google_maps_url")}</p>
                            )}
                          </div>
                          <div className="md:col-span-2 space-y-1.5">
                            <label htmlFor="settings-receipt-footer" className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                              <Receipt size={11} /> {ot("settings.footerLabel")}
                            </label>
                            <Textarea
                              id="settings-receipt-footer"
                              name="receipt_footer"
                              value={shopSettings.receipt_footer}
                              onChange={(e) => setShopSettings({ ...shopSettings, receipt_footer: e.target.value })}
                              maxLength={500}
                              rows={3}
                              placeholder={ot("settings.footerPlaceholder")}
                              aria-invalid={Boolean(getShopFieldError("receipt_footer"))}
                              aria-describedby={getFieldDescribedBy("receipt_footer", "settings-receipt-footer-hint")}
                              aria-errormessage={getShopFieldError("receipt_footer") ? "settings-receipt-footer-error" : undefined}
                              className="rounded-xl bg-sunken border-line/60 font-medium"
                            />
                            <p id="settings-receipt-footer-hint" className="text-label-sm text-content-secondary tabular-nums">
                              {ot("settings.footerCounter", { count: shopSettings.receipt_footer.length })}
                            </p>
                            {getShopFieldError("receipt_footer") && (
                              <p id="settings-receipt-footer-error" role="alert" className="text-label-sm font-semibold text-danger-content">{getShopFieldError("receipt_footer")}</p>
                            )}
                          </div>
                        </div>

                        <div className="rounded-2xl border border-accent/10 bg-accent-soft/40 p-4 flex gap-3">
                          <div className="h-8 w-8 rounded-xl bg-accent text-on-accent flex items-center justify-center shrink-0">
                            <Store size={14} />
                          </div>
                          <p className="text-xs font-bold leading-relaxed text-content-secondary">
                            {ot("settings.autoApplyText")}
                          </p>
                        </div>
                      </div>
                    </div>
                  </ContentPanel>

                  <ContentPanel title={ot("settings.helpTitle")} subtitle={ot("settings.helpDesc")}>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <Button type="button" variant="outline" onClick={() => requestTab("hours")} className="h-11 justify-start rounded-xl px-4 text-label-sm font-semibold">
                        <Clock size={15} className="ms-2" /> {ot("settings.helpHours")}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => navigate("/owner/financial-rules")} className="h-11 justify-start rounded-xl px-4 text-label-sm font-semibold">
                        <Coins size={15} className="ms-2" /> {ot("settings.helpFinancial")}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => requestTab("website")} className="h-11 justify-start rounded-xl px-4 text-label-sm font-semibold">
                        <Globe size={15} className="ms-2" /> {ot("settings.helpWebsite")}
                      </Button>
                    </div>
                  </ContentPanel>

                  <ContentPanel
                    title={ot("settings.auditTitle")}
                    subtitle={ot("settings.auditSubtitle")}
                    actions={
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => navigate("/activity-logs")}
                        className="h-9 rounded-xl px-3 text-label-sm font-semibold print:hidden"
                      >
                        <ExternalLink size={13} className="ms-1" /> {ot("settings.auditViewAll")}
                      </Button>
                    }
                  >
                    {auditError ? (
                      <p role="alert" className="rounded-xl border border-danger-line bg-danger-bg px-4 py-3 text-label-sm font-semibold text-danger-content">
                        {auditError}
                      </p>
                    ) : auditLoading && auditEntries.length === 0 ? (
                      <div className="space-y-2" aria-busy="true">
                        {[0, 1, 2].map((i) => (
                          <div key={i} className="h-14 animate-pulse rounded-xl bg-sunken/70" />
                        ))}
                      </div>
                    ) : auditEntries.length === 0 ? (
                      <p className="rounded-xl border border-line bg-sunken/40 px-4 py-3 text-label-sm font-semibold text-content-secondary">
                        {ot("settings.auditEmpty")}
                      </p>
                    ) : (
                      <ol className="space-y-2" aria-label={ot("settings.auditTitle")}>
                        {auditEntries.map((entry) => (
                          <li
                            key={entry.id}
                            className="flex flex-col gap-2 rounded-xl border border-line bg-sunken/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                                <Activity size={14} />
                              </span>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span className="text-label-sm font-semibold text-content">{auditActionLabel(entry.action)}</span>
                                  {entry.version != null && (
                                    <Badge variant="secondary" className="rounded-full px-2 py-0.5 text-label-sm tabular-nums">
                                      {ot("settings.auditVersion", { version: entry.version })}
                                    </Badge>
                                  )}
                                </div>
                                <span className="block truncate text-label-sm text-content-secondary">
                                  {entry.userName || ot("settings.auditActorFallback")}
                                  {entry.created_at ? ` • ${formatDateTime(entry.created_at)}` : ""}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                              {entry.fields.length > 0 && entry.fields.map((field, index) => (
                                <span key={`${entry.id}-${index}`} className="rounded-full border border-line bg-raised px-2.5 py-1 text-label-sm font-medium text-content-secondary">
                                  {field}
                                </span>
                              ))}
                              {entry.version != null &&
                                entry.version !== settingsVersion &&
                                revisionByVersion.has(entry.version) && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      const rev = revisionByVersion.get(entry.version as number);
                                      if (rev) setRestoreTarget(rev);
                                    }}
                                    className="h-8 rounded-lg px-3 text-label-sm font-semibold"
                                  >
                                    {ot("settings.revisionRestore")}
                                  </Button>
                                )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </ContentPanel>

                  <div className="sticky bottom-2 z-10 flex flex-col-reverse items-stretch justify-between gap-3 rounded-2xl border border-line bg-raised/95 backdrop-blur-xl p-4 shadow-elev2 sm:flex-row sm:items-center" aria-live="polite">
                    <div className="space-y-1">
                      {conflictDismissedMessage && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="warning" className="rounded-full px-3 py-1 text-label-sm font-semibold">
                            {ot("settings.conflictUnresolved")}
                          </Badge>
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-auto p-0 text-label-sm font-semibold text-accent underline"
                            onClick={() => {
                              setShopConflict(conflictDismissedMessage);
                              setConflictDismissedMessage(null);
                            }}
                          >
                            {ot("settings.conflictReview")}
                          </Button>
                        </div>
                      )}
                      <span className="block text-xs font-semibold text-content-secondary" aria-busy={loading || shopSaveState === "saving"}>
                        {conflictDismissedMessage
                          ? ot("settings.conflictUnresolved")
                          : loading || shopSaveState === "saving"
                            ? ot("settings.loadingSubtitle")
                            : shopSaveState === "error"
                              ? ot("settings.saveFailedFallback")
                              : shopIsDirty
                                ? ot("settings.unsavedChanges")
                                : ot("settings.savedState")}
                      </span>
                      <p className="text-label-sm text-content-secondary">{ot("settings.saveShopHint")}</p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          if (shopInitial) setShopSettings((prev) => ({ ...prev, ...(shopInitial as any) }));
                          setShopFieldErrors({});
                          setShopSaveState("idle");
                        }}
                        disabled={!shopIsDirty || loading || logoUploading}
                        className="h-11 rounded-xl px-6 text-xs font-semibold active:scale-100"
                      >
                        {ot("settings.revert")}
                      </Button>
                      <Button
                        type="submit"
                        loading={loading}
                        disabled={!settingsReady || logoUploading}
                        className="h-11 rounded-xl px-8 text-xs font-semibold active:scale-100"
                      >
                        {ot("settings.saveShop")}
                      </Button>
                    </div>
                  </div>
                  </form>
                </div>
              )}

              {activeTab === "hours" && (
        <WorkingHoursPanel
          onDirtyChange={setHoursDirty}
          onVersionChange={setSettingsVersion}
        />
      )}
              {activeTab === "services" && <ServicesManagement hideHeader onDirtyChange={(dirty) => setTabDirty("services", dirty)} />}
              {activeTab === "website" && <BusinessSettingsPage hideHeader businessSettings={sharedSettings} onDirtyChange={(dirty) => setTabDirty("website", dirty)} />}
              {activeTab === "loyalty" && <LoyaltySettingsPanel embedded onDirtyChange={(dirty) => setTabDirty("loyalty", dirty)} />}
              {activeTab === "users" && <UsersPanel embedded onDirtyChange={(dirty) => setTabDirty("users", dirty)} />}
              {activeTab === "security" && <SecurityAccess embedded onDirtyChange={(dirty) => setTabDirty("security", dirty)} />}

              {(activeTab === "profile" || activeTab === "preferences") && (
                <ContentPanel
                  title={ot("settings.movedTitle")}
                  subtitle={ot("settings.movedSubtitle")}
                >
                  <div className="flex flex-col sm:flex-row items-center gap-4 p-2">
                    <p className="text-sm font-bold text-content-secondary flex-1">
                      {ot("settings.movedText")}{" "}
                      <span dir="ltr" className="font-mono text-xs bg-sunken border rounded px-2 py-1">
                        /settings
                      </span>{" "}
                    </p>
                    <Button
                      onClick={() =>
                        (window.location.href =
                          activeTab === "profile" ? "/settings?tab=profile" : "/settings?tab=preferences")
                      }
                      className="h-11 rounded-xl px-6 text-xs font-semibold shrink-0"
                    >
                      {ot("settings.openMyAccount")}
                    </Button>
                  </div>
                </ContentPanel>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <ConfirmDialog
        open={logoRemoveOpen}
        onOpenChange={(open) => setLogoRemoveOpen(open)}
        title={ot("settings.logoRemoveTitle")}
        description={ot("settings.logoRemoveDesc")}
        confirmText={ot("settings.remove")}
        cancelText={ot("settings.goBack")}
        variant="danger"
        onConfirm={handleLogoRemove}
      />

      <ConfirmDialog
        open={mergeOpen}
        onOpenChange={(open) => setMergeOpen(open)}
        title={ot("settings.conflictMergeTitle")}
        description={ot("settings.conflictMergeDesc")}
        confirmText={ot("settings.conflictMergeMine")}
        cancelText={ot("settings.goBack")}
        onConfirm={() => {
          setMergeOpen(false);
          void handleShopSubmit(undefined, { merge: true });
        }}
      />

      <ConfirmDialog
        open={useServerOpen}
        onOpenChange={(open) => setUseServerOpen(open)}
        title={ot("settings.conflictUseServerTitle")}
        description={ot("settings.conflictUseServerDesc")}
        confirmText={ot("settings.conflictUseServer")}
        cancelText={ot("settings.goBack")}
        variant="danger"
        onConfirm={useConflictServerVersion}
      />

      <ConfirmDialog
        open={Boolean(pendingTab)}
        onOpenChange={(open) => !open && setPendingTab(null)}
        title={ot("settings.unsavedTitle")}
        description={ot("settings.unsavedDesc", { label: dirtyLabel ?? ot("settings.thisSection") })}
        confirmText={ot("settings.continueWithoutSaving")}
        cancelText={ot("settings.goBack")}
        variant="danger"
        onConfirm={() => pendingTab && commitTab(pendingTab)}
      />

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(open) => !open && !restoring && setRestoreTarget(null)}
        title={ot("settings.revisionRestoreTitle")}
        description={ot("settings.revisionRestoreDesc", { version: restoreTarget?.version ?? "—" })}
        confirmText={ot("settings.revisionRestore")}
        cancelText={ot("settings.goBack")}
        loading={restoring}
        onConfirm={() => void handleRestoreRevision()}
      />
    </div>
  );
};

export default Settings;