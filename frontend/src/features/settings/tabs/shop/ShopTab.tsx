import { useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Coins,
  ExternalLink,
  GitMerge,
  Globe,
  Image as ImageIcon,
  MapPin,
  MessageCircle,
  Percent,
  Phone,
  Receipt,
  ShieldCheck,
  Store,
  Target,
  Upload,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PremiumCard,
  SkeletonCard,
} from "@/components/shared/PremiumUI";
import ConflictBanner from "@/components/shared/ConflictBanner";
import { cn, formatCurrency } from "@/lib/core/utils";
import { validateImageSize } from "@/lib/media/upload";
import { getAddressSuggestions } from "@/features/settings/addressSuggestions";
import type { ApiErrorLine } from "@/lib/core/apiErrors";
import {
  ADDRESS_FIELD_PARTS,
  ErrorSummary,
  PrintSettingsCard,
  ReceiptPreviewCard,
  SaveBar,
  SettingsField,
  SettingsSection,
  LogoCropDialog,
  ShopAuditTrail,
  SHOP_DRAFT_STORAGE_KEY,
  composeAddress,
  shopFieldDomId,
  type ErrorSummaryItem,
  type PrintSettings,
  type SettingsAuditEntry,
  type SettingsRevisionEntry,
  type ShopField,
  type ShopFieldErrors,
  type ShopSaveState,
  type ShopSettingsState,
} from "@/features/settings";

export type ShopTabProps = {
  initialLoading: boolean;
  loadError: string | null;
  fetchData: () => Promise<void>;
  loading: boolean;
  draftAvailable: { shop: Record<string, string>; print: PrintSettings } | null;
  setDraftAvailable: Dispatch<
    SetStateAction<{
      shop: Record<string, string>;
      print: PrintSettings;
    } | null>
  >;
  shopSettings: ShopSettingsState;
  setShopSettings: Dispatch<SetStateAction<ShopSettingsState>>;
  printSettings: PrintSettings;
  setPrintSettings: Dispatch<SetStateAction<PrintSettings>>;
  receiptPreviewMode: "digital" | "thermal";
  setReceiptPreviewMode: Dispatch<SetStateAction<"digital" | "thermal">>;
  thermalWidth: 58 | 80;
  setThermalWidth: Dispatch<SetStateAction<58 | 80>>;
  getLogoPreviewUrl: () => string | null;
  uploadLogoFile: (file: File) => Promise<void>;
  handleLogoUpload: (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => Promise<void>;
  logoUploading: boolean;
  setLogoRemoveOpen: Dispatch<SetStateAction<boolean>>;
  settingsReady: boolean;
  shopFormRef: RefObject<HTMLFormElement>;
  handleShopSubmit: (
    e?: React.FormEvent,
    opts?: { merge?: boolean },
  ) => Promise<void>;
  shopSaveState: ShopSaveState;
  shopIsDirty: boolean;
  shopConflict: string | null;
  conflictMeta: string | null;
  shopConflictFields: Array<{
    field: string;
    base: unknown;
    server: unknown;
    incoming: unknown;
  }>;
  shopConflictServer: Record<string, string> | null;
  conflictFieldLabel: (field: string) => string;
  handleConflictFetchLatest: () => Promise<void>;
  setMergeOpen: Dispatch<SetStateAction<boolean>>;
  keepConflictDraft: () => void;
  setUseServerOpen: Dispatch<SetStateAction<boolean>>;
  shopSaveErrors: ApiErrorLine[];
  shopCompletenessChecks: Array<{
    id: string;
    label: string;
    done: boolean;
    field: string;
  }>;
  shopCompleteness: { done: number; total: number };
  focusShopField: (fieldId: string) => void;
  getShopFieldError: (field: ShopField) => string | null;
  errorSummaryItems: ErrorSummaryItem[];
  submitAttempt: number;
  copyText: (value: string) => Promise<void>;
  auditEntries: SettingsAuditEntry[];
  auditLoading: boolean;
  auditError: string | null;
  revisionByVersion: Map<number, SettingsRevisionEntry>;
  settingsVersion: number | undefined;
  setRestoreTarget: Dispatch<SetStateAction<SettingsRevisionEntry | null>>;
  shopChangedCount: number;
  shopSaveStatusText: string;
  conflictDismissedMessage: string | null;
  setShopConflict: Dispatch<SetStateAction<string | null>>;
  setConflictDismissedMessage: Dispatch<SetStateAction<string | null>>;
  shopInitial: Record<string, string> | null;
  setShopFieldErrors: Dispatch<SetStateAction<ShopFieldErrors>>;
  setShopSaveState: Dispatch<SetStateAction<ShopSaveState>>;
  requestTab: (tab: string) => boolean;
};

/**
 * The "shop" tab: identity, logo, receipt preview and print preferences,
 * plus the help shortcuts and the change timeline. All state and handlers
 * live in the settings shell and arrive as props; this component only
 * renders, which keeps the monolith page focused on navigation and guards.
 */
export function ShopTab({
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
  requestTab,
}: ShopTabProps) {
  const { t } = useTranslation("pos");
  const { t: ot, i18n } = useTranslation("owner");
  const navigate = useNavigate();

  // Picked logos go through the crop dialog first; the confirmed crop then
  // enters the exact same upload path as before.
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const queueLogoFile = (file: File | undefined) => {
    if (!file || !validateImageSize(file)) return;
    setPendingLogoFile(file);
  };
  const addressSuggestions = getAddressSuggestions(i18n.language);

  return (
    <>
      {initialLoading && (
        <div
          className="space-y-4"
          role="status"
          aria-busy="true"
          aria-label={ot("settings.loadingSubtitle")}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SkeletonCard variant="stats" />
            <SkeletonCard variant="stats" />
          </div>
          <SkeletonCard variant="content" />
        </div>
      )}

      {!initialLoading && loadError && (
        <PremiumCard className="border-dashed">
          <div
            className="flex flex-col items-center gap-4 py-10 text-center"
            role="alert"
          >
            <p className="text-lg font-semibold text-content">
              {ot("settings.loadErrorTitle")}
            </p>
            <p className="max-w-md text-sm text-content-secondary">
              {loadError}
            </p>
            <Button onClick={fetchData} loading={initialLoading || loading}>
              <Activity size={16} className="ms-1" /> {ot("settings.retry")}
            </Button>
          </div>
        </PremiumCard>
      )}

      {!initialLoading && !loadError && (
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
                    setShopSettings((prev) => ({
                      ...prev,
                      ...draftAvailable.shop,
                    }));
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
            <ErrorSummary
              title={ot("settings.errorSummaryTitle")}
              items={errorSummaryItems}
              focusKey={submitAttempt}
            />
            {/* Conflict banner and server errors sit above the sections so
                they stay visible whichever section is being edited. */}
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
                      note: mineChanged
                        ? ot("settings.conflictBoth")
                        : ot("settings.conflictServerOnly"),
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
                      : ot("settings.saveFailedMany", {
                          count: shopSaveErrors.length,
                        })}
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

              <section
                aria-labelledby="settings-completion"
                className="rounded-2xl border border-line bg-raised p-5 shadow-elev1"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3
                      id="settings-completion"
                      className="font-display text-[15px] font-bold leading-snug text-content"
                    >
                      {ot("settings.complete", {
                        done: shopCompleteness.done,
                        total: shopCompleteness.total,
                      })}
                    </h3>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-content-secondary">
                      {ot("settings.completenessHint")}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "rounded-full px-3 py-1 text-sm font-black tabular-nums",
                      shopCompleteness.done === shopCompleteness.total
                        ? "bg-success-bg text-success-content"
                        : "bg-accent/10 text-accent",
                    )}
                  >
                    {shopCompleteness.done}/{shopCompleteness.total}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-labelledby="settings-completion"
                  aria-valuemin={0}
                  aria-valuemax={shopCompleteness.total}
                  aria-valuenow={shopCompleteness.done}
                  className="mt-4 h-2 overflow-hidden rounded-full bg-sunken"
                >
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-slow",
                      shopCompleteness.done === shopCompleteness.total
                        ? "bg-success"
                        : "bg-accent",
                    )}
                    style={{
                      width: `${
                        shopCompleteness.total
                          ? (shopCompleteness.done / shopCompleteness.total) * 100
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {shopCompletenessChecks.map((check) => (
                    <li key={check.id}>
                      <button
                        type="button"
                        onClick={() => focusShopField(check.field)}
                        className={cn(
                          "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-start text-[13px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                          check.done
                            ? "border-success-line bg-success-bg text-success-content"
                            : "border-line bg-sunken/60 text-content-secondary hover:border-accent/50 hover:bg-accent/5 hover:text-accent",
                        )}
                      >
                        <span className="min-w-0 truncate">{check.label}</span>
                        {check.done ? (
                          <CheckCircle2
                            size={16}
                            className="shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <Circle
                            size={16}
                            className="shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>

              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[330px_minmax(0,1fr)]">
                {/* Logo + receipt preview */}
                <div className="space-y-4">
                  <div
                    id="settings-logo-dropzone"
                    tabIndex={-1}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.currentTarget.classList.add(
                        "border-accent",
                        "bg-accent-soft",
                      );
                    }}
                    onDragLeave={(e) => {
                      e.currentTarget.classList.remove(
                        "border-accent",
                        "bg-accent-soft",
                      );
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.currentTarget.classList.remove(
                        "border-accent",
                        "bg-accent-soft",
                      );
                      const f = e.dataTransfer.files?.[0];
                      if (f) queueLogoFile(f);
                    }}
                    className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-line bg-raised p-5 text-center shadow-elev1 transition-colors print:hidden"
                  >
                    <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-3xl border border-line bg-sunken shadow-elev1">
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
                      <p className="text-sm font-semibold text-content">
                        {ot("settings.logoTitle")}
                      </p>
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
                        {logoUploading
                          ? ot("settings.uploading")
                          : ot("settings.uploadLogo")}
                        <input
                          id="settings-logo-upload"
                          type="file"
                          name="logo_url"
                          className="hidden"
                          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            queueLogoFile(e.target.files?.[0]);
                            e.target.value = "";
                          }}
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
                  <ReceiptPreviewCard
                    mode={receiptPreviewMode}
                    thermalWidth={thermalWidth}
                    printSettings={printSettings}
                    shopSettings={shopSettings}
                    logoPreviewUrl={getLogoPreviewUrl()}
                    onModeChange={(mode, width) => {
                      setReceiptPreviewMode(mode);
                      setThermalWidth(width);
                    }}
                    onPaperWidthChange={(width) =>
                      setPrintSettings((prev) => ({
                        ...prev,
                        paperWidth: width,
                      }))
                    }
                    onCopyContact={() =>
                      void copyText(
                        [
                          shopSettings.shop_phone.trim(),
                          shopSettings.shop_whatsapp.trim(),
                        ]
                          .filter(Boolean)
                          .join(" "),
                      )
                    }
                  />
                  <PrintSettingsCard
                    printSettings={printSettings}
                    onChange={setPrintSettings}
                  />
                </div>

                {/* Form sections */}
                <div className="min-w-0 space-y-6">
                  <SettingsSection
                    id="settings-section-identity"
                    icon={Store}
                    title={ot("settings.identityTitle")}
                    subtitle={ot("settings.identitySubtitle")}
                    actions={
                      shopIsDirty ? (
                        <Badge
                          variant="warning"
                          className="rounded-full px-3 py-1 text-label-sm font-semibold"
                        >
                          {ot("settings.unsavedBadge")}
                        </Badge>
                      ) : undefined
                    }
                  >
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <SettingsField
                      id="settings-salon-name"
                      label={ot("settings.tradeName")}
                      required
                      icon={<Store size={13} />}
                      error={getShopFieldError("salon_name")}
                      hint={`${shopSettings.salon_name.length}/255`}
                      hintClassName="tabular-nums"
                    >
                      {({ invalid, describedBy, errorId }) => (
                        <Input
                          id="settings-salon-name"
                          name="salon_name"
                          value={shopSettings.salon_name}
                          onChange={(e) =>
                            setShopSettings({
                              ...shopSettings,
                              salon_name: e.target.value,
                            })
                          }
                          maxLength={255}
                          placeholder={ot("settings.salonNamePlaceholder")}
                          required
                          aria-required="true"
                          aria-invalid={invalid}
                          aria-describedby={describedBy}
                          aria-errormessage={
                            getShopFieldError("salon_name")
                              ? errorId
                              : undefined
                          }
                          className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                        />
                      )}
                    </SettingsField>
                    <SettingsField
                      id="settings-legal-name"
                      label={ot("settings.legalName")}
                      error={getShopFieldError("legal_name")}
                    >
                      {({ invalid, describedBy, errorId }) => (
                        <Input
                          id="settings-legal-name"
                          name="legal_name"
                          value={shopSettings.legal_name}
                          onChange={(e) =>
                            setShopSettings({
                              ...shopSettings,
                              legal_name: e.target.value,
                            })
                          }
                          maxLength={255}
                          aria-invalid={invalid}
                          aria-describedby={describedBy}
                          aria-errormessage={
                            getShopFieldError("legal_name")
                              ? errorId
                              : undefined
                          }
                          className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                        />
                      )}
                    </SettingsField>
                    <SettingsField
                      id="settings-tax-id"
                      label={ot("settings.taxId")}
                      error={getShopFieldError("tax_id")}
                    >
                      {({ invalid, describedBy, errorId }) => (
                        <Input
                          id="settings-tax-id"
                          name="tax_id"
                          value={shopSettings.tax_id}
                          onChange={(e) =>
                            setShopSettings({
                              ...shopSettings,
                              tax_id: e.target.value,
                            })
                          }
                          maxLength={100}
                          aria-invalid={invalid}
                          aria-describedby={describedBy}
                          aria-errormessage={
                            getShopFieldError("tax_id") ? errorId : undefined
                          }
                          className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                        />
                      )}
                    </SettingsField>
                    <SettingsField
                      id="settings-business-email"
                      label={ot("settings.businessEmail")}
                      error={getShopFieldError("business_email")}
                    >
                      {({ invalid, describedBy, errorId }) => (
                        <Input
                          id="settings-business-email"
                          name="business_email"
                          type="email"
                          value={shopSettings.business_email}
                          onChange={(e) =>
                            setShopSettings({
                              ...shopSettings,
                              business_email: e.target.value,
                            })
                          }
                          maxLength={255}
                          dir="ltr"
                          aria-invalid={invalid}
                          aria-describedby={describedBy}
                          aria-errormessage={
                            getShopFieldError("business_email")
                              ? errorId
                              : undefined
                          }
                          className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                        />
                      )}
                    </SettingsField>
                    </div>
                  </SettingsSection>

                  <SettingsSection
                    id="settings-section-contact"
                    icon={Phone}
                    title={ot("settings.contactSectionTitle")}
                    subtitle={ot("settings.contactSectionDesc")}
                  >
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <SettingsField
                      id="settings-shop-phone"
                      label={ot("settings.contactLabel")}
                      icon={<Phone size={13} />}
                      error={getShopFieldError("shop_phone")}
                      hint={ot("settings.thermalHint")}
                    >
                      {({ invalid, describedBy, errorId }) => (
                        <Input
                          id="settings-shop-phone"
                          name="shop_phone"
                          value={shopSettings.shop_phone}
                          onChange={(e) =>
                            setShopSettings({
                              ...shopSettings,
                              shop_phone: e.target.value,
                            })
                          }
                          maxLength={30}
                          inputMode="tel"
                          placeholder={ot("settings.phonePlaceholder")}
                          aria-invalid={invalid}
                          aria-describedby={describedBy}
                          aria-errormessage={
                            getShopFieldError("shop_phone")
                              ? errorId
                              : undefined
                          }
                          className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                          dir="ltr"
                        />
                      )}
                    </SettingsField>
                    <SettingsField
                      id="settings-shop-whatsapp"
                      label={ot("settings.whatsappLabel")}
                      icon={<MessageCircle size={13} />}
                      error={getShopFieldError("shop_whatsapp")}
                      hint={ot("settings.bookingHint")}
                    >
                      {({ invalid, describedBy, errorId }) => (
                        <Input
                          id="settings-shop-whatsapp"
                          name="shop_whatsapp"
                          value={shopSettings.shop_whatsapp}
                          onChange={(e) =>
                            setShopSettings({
                              ...shopSettings,
                              shop_whatsapp: e.target.value,
                            })
                          }
                          maxLength={30}
                          inputMode="tel"
                          placeholder={ot("settings.whatsappPlaceholder")}
                          aria-invalid={invalid}
                          aria-describedby={describedBy}
                          aria-errormessage={
                            getShopFieldError("shop_whatsapp")
                              ? errorId
                              : undefined
                          }
                          className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                          dir="ltr"
                        />
                      )}
                    </SettingsField>
                    </div>
                  </SettingsSection>

                  <SettingsSection
                    id="settings-section-financial"
                    icon={Coins}
                    title={ot("settings.financialSectionTitle")}
                    subtitle={ot("settings.financialSectionDesc")}
                  >
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <SettingsField
                      id="settings-currency"
                      label={ot("settings.currencyLabel")}
                      icon={<Coins size={13} />}
                      error={getShopFieldError("currency")}
                      hint={ot("settings.invoicesReportsHint")}
                    >
                      {({ invalid, describedBy, errorId }) => (
                        <Select
                          value={shopSettings.currency || "EGP"}
                          onValueChange={(v) =>
                            setShopSettings({ ...shopSettings, currency: v })
                          }
                        >
                          <SelectTrigger
                            id="settings-currency"
                            name="currency"
                            aria-invalid={invalid}
                            aria-describedby={describedBy}
                            aria-errormessage={
                              getShopFieldError("currency")
                                ? errorId
                                : undefined
                            }
                            className="h-11 rounded-xl bg-sunken border-line/60 font-medium"
                          >
                            <SelectValue
                              placeholder={ot("settings.currencyPlaceholder")}
                            />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="EGP">
                              {ot("settings.curEGP")}
                            </SelectItem>
                            <SelectItem value="SAR">
                              {ot("settings.curSAR")}
                            </SelectItem>
                            <SelectItem value="USD">
                              {ot("settings.curUSD")}
                            </SelectItem>
                            <SelectItem value="AED">
                              {ot("settings.curAED")}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    </SettingsField>
                    <SettingsField
                      id="settings-tax-rate"
                      label={t("pos:settings_tax.label")}
                      icon={<Percent size={13} />}
                      error={getShopFieldError("tax_rate")}
                      hint={t("pos:settings_tax.help")}
                    >
                      {({ invalid, describedBy, errorId }) => (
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
                            onChange={(e) =>
                              setShopSettings({
                                ...shopSettings,
                                tax_rate: e.target.value,
                              })
                            }
                            placeholder="0"
                            aria-invalid={invalid}
                            aria-describedby={describedBy}
                            aria-errormessage={
                              getShopFieldError("tax_rate")
                                ? errorId
                                : undefined
                            }
                            className="h-11 rounded-xl bg-sunken border-line/60 font-medium ps-4 pe-9 focus:bg-raised"
                            dir="ltr"
                          />
                          <span
                            className="absolute end-3 top-1/2 -translate-y-1/2 text-label-sm text-content-secondary"
                            aria-hidden="true"
                          >
                            %
                          </span>
                        </div>
                      )}
                    </SettingsField>
                    {/* Cashier discount limit — read-only; edit in Financial rules. */}
                    <div className="space-y-1.5">
                      <span className="text-label-sm font-semibold text-content-secondary me-1 flex items-center gap-1.5">
                        <Percent size={13} />
                        {t("pos:settings_tax.cashier_discount_limit")}
                      </span>
                      <div
                        id="settings-cashier-discount-limit"
                        role="group"
                        aria-readonly="true"
                        aria-label={t(
                          "pos:settings_tax.cashier_discount_limit",
                        )}
                        className="flex items-center gap-2 bg-sunken border border-line/60 rounded-lg h-11 px-3 font-medium text-content-secondary"
                      >
                        {t("pos:logic.discount_limit_percent", {
                          value: shopSettings.cashier_discount_limit_value,
                        })}
                      </div>
                      <p className="text-label-sm font-bold text-content-secondary me-1">
                        {t("pos:settings_tax.cashier_discount_limit_help")}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-label-sm text-content-secondary">
                          {ot("settings.readOnlyHint")}
                        </span>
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
                        <Target size={13} />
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
                        <span className="text-label-sm text-content-secondary">
                          {ot("settings.readOnlyHint")}
                        </span>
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
                    </div>
                  </SettingsSection>

                  <SettingsSection
                    id="settings-section-address"
                    icon={MapPin}
                    title={ot("settings.addressLabel")}
                    subtitle={ot("settings.addressSectionDesc")}
                  >
                    <div className="space-y-4">
                      <datalist id="settings-countries-suggestions">
                        {addressSuggestions.countries.map((country) => (
                          <option key={country} value={country} />
                        ))}
                      </datalist>
                      <datalist id="settings-cities-suggestions">
                        {addressSuggestions.cities.map((city) => (
                          <option key={city} value={city} />
                        ))}
                      </datalist>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {ADDRESS_FIELD_PARTS.map(([field, labelKey, max]) => {
                          const error = getShopFieldError(field);
                          const fieldId = shopFieldDomId(field);
                          return (
                            <SettingsField
                              key={field}
                              id={fieldId}
                              label={ot(labelKey)}
                              error={error}
                            >
                              {({ invalid, describedBy, errorId }) => (
                                <Input
                                  id={fieldId}
                                  name={field}
                                  list={
                                    field === "address_country"
                                      ? "settings-countries-suggestions"
                                      : field === "address_city"
                                        ? "settings-cities-suggestions"
                                        : undefined
                                  }
                                  value={shopSettings[field]}
                                  onChange={(e) =>
                                    setShopSettings({
                                      ...shopSettings,
                                      [field]: e.target.value,
                                    })
                                  }
                                  maxLength={max}
                                  aria-invalid={invalid}
                                  aria-describedby={describedBy}
                                  aria-errormessage={
                                    error ? errorId : undefined
                                  }
                                  className="h-11 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                                />
                              )}
                            </SettingsField>
                          );
                        })}
                      </div>
                      <div className="rounded-xl border border-line bg-raised px-3 py-2">
                        <p className="text-label-sm font-semibold text-content-secondary">
                          {ot("settings.addressPreview")}
                        </p>
                        <p className="text-label-sm font-medium text-content break-words">
                          {composeAddress(
                            shopSettings as unknown as Record<string, string>,
                          ) || ot("settings.contactFallback")}
                        </p>
                      </div>
                      {getShopFieldError("address") && (
                        <p
                          role="alert"
                          className="text-label-sm font-semibold text-danger-content"
                        >
                          {getShopFieldError("address")}
                        </p>
                      )}
                    </div>
                    <SettingsField
                      id="settings-maps-url"
                      label={ot("settings.mapsLabel")}
                      icon={<Globe size={13} />}
                      error={getShopFieldError("google_maps_url")}
                      hint={ot("settings.mapButtonHint")}
                      className="md:col-span-2"
                    >
                      {({ invalid, describedBy, errorId }) => (
                        <div className="flex gap-2">
                          <Input
                            id="settings-maps-url"
                            name="google_maps_url"
                            type="url"
                            value={shopSettings.google_maps_url}
                            onChange={(e) =>
                              setShopSettings({
                                ...shopSettings,
                                google_maps_url: e.target.value,
                                googleMapsUrl: e.target.value,
                              })
                            }
                            maxLength={1000}
                            placeholder={ot("settings.mapsPlaceholder")}
                            aria-invalid={invalid}
                            aria-describedby={describedBy}
                            aria-errormessage={
                              getShopFieldError("google_maps_url")
                                ? errorId
                                : undefined
                            }
                            className="h-11 flex-1 rounded-xl bg-sunken border-line/60 font-medium px-4 focus:bg-raised"
                            dir="ltr"
                          />
                          {shopSettings.google_maps_url.trim() && (
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-11 w-11 rounded-xl shrink-0 active:scale-100"
                              onClick={() =>
                                window.open(
                                  shopSettings.google_maps_url.trim(),
                                  "_blank",
                                  "noopener,noreferrer",
                                )
                              }
                              title={ot("settings.openMapTitle")}
                              aria-label={ot("settings.openMapAria")}
                            >
                              <ExternalLink size={16} />
                            </Button>
                          )}
                        </div>
                      )}
                    </SettingsField>
                  </SettingsSection>

                  <SettingsSection
                    id="settings-section-receipt-footer"
                    icon={Receipt}
                    title={ot("settings.footerLabel")}
                  >
                    <SettingsField
                      id="settings-receipt-footer"
                      label={ot("settings.footerLabel")}
                      icon={<Receipt size={13} />}
                      error={getShopFieldError("receipt_footer")}
                      hint={ot("settings.footerCounter", {
                        count: shopSettings.receipt_footer.length,
                      })}
                      hintClassName="tabular-nums"
                      className="md:col-span-2"
                    >
                      {({ invalid, describedBy, errorId }) => (
                        <Textarea
                          id="settings-receipt-footer"
                          name="receipt_footer"
                          value={shopSettings.receipt_footer}
                          onChange={(e) =>
                            setShopSettings({
                              ...shopSettings,
                              receipt_footer: e.target.value,
                            })
                          }
                          maxLength={500}
                          rows={3}
                          placeholder={ot("settings.footerPlaceholder")}
                          aria-invalid={invalid}
                          aria-describedby={describedBy}
                          aria-errormessage={
                            getShopFieldError("receipt_footer")
                              ? errorId
                              : undefined
                          }
                          className="rounded-xl bg-sunken border-line/60 font-medium"
                        />
                      )}
                    </SettingsField>
                  </SettingsSection>

                  <div className="flex gap-3 rounded-2xl border border-accent/15 bg-accent/5 p-4 print:hidden">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent shadow-glow"
                      aria-hidden="true"
                    >
                      <Store size={14} />
                    </span>
                    <p className="text-[13px] font-medium leading-relaxed text-content-secondary">
                      {ot("settings.autoApplyText")}
                    </p>
                  </div>
                </div>
              </div>

            <section aria-labelledby="settings-help" className="space-y-3 print:hidden">
              <div>
                <h3
                  id="settings-help"
                  className="font-display text-[15px] font-bold leading-snug text-content"
                >
                  {ot("settings.helpTitle")}
                </h3>
                <p className="mt-0.5 text-[13px] leading-relaxed text-content-secondary">
                  {ot("settings.helpDesc")}
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => requestTab("hours")}
                  className="group flex items-center gap-3 rounded-2xl border border-line bg-raised p-4 text-start shadow-elev1 transition-all duration-base hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-elev2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent transition-colors group-hover:bg-accent group-hover:text-on-accent"
                    aria-hidden="true"
                  >
                    <Clock size={17} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-content">
                    {ot("settings.helpHours")}
                  </span>
                  <ChevronRight
                    size={15}
                    strokeWidth={3}
                    className="shrink-0 text-content-tertiary transition-transform group-hover:translate-x-0 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/owner/financial-rules")}
                  className="group flex items-center gap-3 rounded-2xl border border-line bg-raised p-4 text-start shadow-elev1 transition-all duration-base hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-elev2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent transition-colors group-hover:bg-accent group-hover:text-on-accent"
                    aria-hidden="true"
                  >
                    <Coins size={17} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-content">
                    {ot("settings.helpFinancial")}
                  </span>
                  <ChevronRight
                    size={15}
                    strokeWidth={3}
                    className="shrink-0 text-content-tertiary transition-transform group-hover:translate-x-0 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => requestTab("website")}
                  className="group flex items-center gap-3 rounded-2xl border border-line bg-raised p-4 text-start shadow-elev1 transition-all duration-base hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-elev2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent transition-colors group-hover:bg-accent group-hover:text-on-accent"
                    aria-hidden="true"
                  >
                    <Globe size={17} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-content">
                    {ot("settings.helpWebsite")}
                  </span>
                  <ChevronRight
                    size={15}
                    strokeWidth={3}
                    className="shrink-0 text-content-tertiary transition-transform group-hover:translate-x-0 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </section>

            <ShopAuditTrail
              entries={auditEntries}
              revisionsByVersion={revisionByVersion}
              currentVersion={settingsVersion}
              loading={auditLoading}
              error={auditError}
              onViewAll={() => navigate("/activity-logs")}
              onRestore={setRestoreTarget}
            />

            <SaveBar
              statusText={shopSaveStatusText}
              hintText={ot("settings.saveShopHint")}
              dirtyCount={shopChangedCount}
              conflictMessage={conflictDismissedMessage}
              onReviewConflict={() => {
                setShopConflict(conflictDismissedMessage);
                setConflictDismissedMessage(null);
              }}
              canSave={settingsReady && !logoUploading}
              canRevert={shopIsDirty && !loading && !logoUploading}
              saving={loading}
              onRevert={() => {
                if (shopInitial)
                  setShopSettings((prev) => ({
                    ...prev,
                    ...(shopInitial as any),
                  }));
                setShopFieldErrors({});
                setShopSaveState("idle");
              }}
            />
          </form>
        </div>
      )}

      <LogoCropDialog
        open={pendingLogoFile !== null}
        file={pendingLogoFile}
        onCancel={() => setPendingLogoFile(null)}
        onConfirm={(cropped) => {
          setPendingLogoFile(null);
          void uploadLogoFile(cropped);
        }}
      />
    </>
  );
}
