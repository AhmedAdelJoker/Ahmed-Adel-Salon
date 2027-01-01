import { useEffect, useMemo, useState, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Copy,
  Eye,
  ExternalLink,
  Globe,
  Monitor,
  RefreshCw,
  Smartphone,
  Share2,
  Download,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { businessSettingsService } from "@/services/businessSettingsService";
import {
  buildPublicBookingPath,
  buildPublicSalonPath,
  resolvePublicSlug,
} from "@/lib/site/publicSite";
import { writePublicSitePreviewDraft } from "@/lib/site/preview";
import WebsiteSettingsPanel from "@/pages/owner/WebsiteSettingsPanel";
import QRCode from "qrcode";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { PremiumCard, PageHeader } from "@/components/shared/PremiumUI";
import { Badge } from "@/components/ui/badge";
import SecondarySwitcher from "@/components/shared/SecondarySwitcher";
import { AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";

export default function BusinessSettingsPage({ hideHeader = false, businessSettings, onDirtyChange }: { hideHeader?: boolean; businessSettings?: unknown; onDirtyChange?: (dirty: boolean) => void }) {
  const { t, i18n } = useTranslation("owner");
  const [form, setForm] = useState({
    salon_name: "",
    shop_phone: "",
    shop_whatsapp: "",
    address: "",
    logo_url: "",
    google_maps_url: "",
    receipt_footer: "",
    currency: "EGP",
    public_slug: "",
  });

  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [publicSiteQr, setPublicSiteQr] = useState("");
  const [publicBookingQr, setPublicBookingQr] = useState("");
  const [previewDevice, setPreviewDevice] = useState("desktop");
  const [previewTarget, setPreviewTarget] = useState("site");
  const [previewVersion, setPreviewVersion] = useState(0);
  const [contentDraft, setContentDraft] = useState({});
  const [publication, setPublication] = useState({
    snapshot: null,
    publishedAt: null,
    hasDraftChanges: false,
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionFromUrl = searchParams.get("section");
  const [activeMainTab, setActiveMainTab] = useState(() =>
    sectionFromUrl === "share" || sectionFromUrl === "preview"
      ? sectionFromUrl
      : "website",
  );

  // The settings shell deep-links here (?tab=website&section=share), and the
  // browser back/forward buttons change the param while this page is mounted.
  useEffect(() => {
    if (
      (sectionFromUrl === "share" || sectionFromUrl === "preview" || sectionFromUrl === "website") &&
      sectionFromUrl !== activeMainTab
    ) {
      setActiveMainTab(sectionFromUrl);
    }
  }, [sectionFromUrl, activeMainTab]);

  const handleMainTabChange = (id: string) => {
    setActiveMainTab(id);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id === "website") next.delete("section");
        else next.set("section", id);
        return next;
      },
      { replace: true },
    );
  };
  const [publicSiteBaseUrl, setPublicSiteBaseUrl] = useState(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("public_site_base_url");
      if (stored) return stored;
      if (
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1"
      ) {
        return `${window.location.protocol}//${window.location.hostname}:3000`;
      }
      return window.location.origin;
    }
    return "";
  });

  const cleanBaseUrl = publicSiteBaseUrl.replace(/\/+$/, "");
  const draftPublicSiteUrl = `${cleanBaseUrl}${buildPublicSalonPath(form)}`;
  const draftPublicBookingUrl = `${cleanBaseUrl}${buildPublicBookingPath(form)}`;

  const sharedPublicSiteUrl = publication.publishedAt
    ? `${cleanBaseUrl}${buildPublicSalonPath(publication.snapshot || form)}`
    : draftPublicSiteUrl;

  const sharedPublicBookingUrl = publication.publishedAt
    ? `${cleanBaseUrl}${buildPublicBookingPath(publication.snapshot || form)}`
    : draftPublicBookingUrl;

  const [customPublicSiteUrl] = useState(() => {
    return (
      (typeof window !== "undefined" &&
        localStorage.getItem("custom_public_site_url")) ||
      ""
    );
  });

  const [customPublicBookingUrl] = useState(() => {
    return (
      (typeof window !== "undefined" &&
        localStorage.getItem("custom_public_booking_url")) ||
      ""
    );
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("custom_public_site_url", customPublicSiteUrl);
      localStorage.setItem("custom_public_booking_url", customPublicBookingUrl);
      localStorage.setItem("public_site_base_url", publicSiteBaseUrl);
    }
  }, [customPublicSiteUrl, customPublicBookingUrl, publicSiteBaseUrl]);

  const finalPublicSiteUrl = customPublicSiteUrl || sharedPublicSiteUrl;
  const finalPublicBookingUrl =
    customPublicBookingUrl || sharedPublicBookingUrl;

  const setupChecklist = useMemo(
    () => [
      {
        label: t("businessSettings.c1"),
        done: Boolean(form.salon_name && form.logo_url),
        hint: t("businessSettings.c1hint"),
      },
      {
        label: t("businessSettings.c2"),
        done: Boolean(form.public_slug),
        hint: t("businessSettings.c2hint"),
      },
      {
        label: t("businessSettings.c3"),
        done: Boolean(form.google_maps_url || form.address),
        hint: t("businessSettings.c3hint"),
      },
      {
        label: t("businessSettings.c4"),
        done: Object.keys(contentDraft).length > 0,
        hint: t("businessSettings.c4hint"),
      },
    ],
    [form, contentDraft, i18n.language],
  );

  const completedCount = setupChecklist.filter((item) => item.done).length;

  useEffect(() => {
    writePublicSitePreviewDraft({
      ...contentDraft,
      ...form,
      salonName: form.salon_name,
      logoUrl: form.logo_url,
    });
  }, [contentDraft, form]);

  useEffect(() => {
    let mounted = true;
    const generateQrs = async () => {
      try {
        const [siteQr, bookingQr] = await Promise.all([
          QRCode.toDataURL(finalPublicSiteUrl, {
            margin: 1,
            width: 220,
            color: { dark: "#0f172a", light: "#0000" },
          }),
          QRCode.toDataURL(finalPublicBookingUrl, {
            margin: 1,
            width: 220,
            color: { dark: "#0f172a", light: "#0000" },
          }),
        ]);
        if (mounted) {
          setPublicSiteQr(siteQr);
          setPublicBookingQr(bookingQr);
        }
      } catch (_err) {
        console.error(_err);
      }
    };
    generateQrs();
    return () => {
      mounted = false;
    };
  }, [finalPublicBookingUrl, finalPublicSiteUrl]);

  const syncSettingsState = useCallback((data) => {
    setForm({
      salon_name: data?.salon_name || data?.salonName || "",
      shop_phone: data?.shop_phone || data?.shopPhone || "",
      shop_whatsapp: data?.shop_whatsapp || data?.shopWhatsApp || "",
      address: data?.address || "",
      logo_url: data?.logo_url || data?.logoUrl || "",
      google_maps_url: data?.google_maps_url || data?.googleMapsUrl || "",
      receipt_footer: data?.receipt_footer || data?.receiptFooter || "",
      currency: data?.currency || "EGP",
      public_slug:
        data?.public_slug || data?.publicSlug || resolvePublicSlug(data),
    });
    setPublication({
      snapshot: data?.public_site_snapshot || data?.publicSiteSnapshot || null,
      publishedAt:
        data?.public_site_published_at || data?.publicSitePublishedAt || null,
      hasDraftChanges: Boolean(data?.publicSiteStale),
    });
  }, []);

  const loadSettings = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (businessSettings) {
        syncSettingsState(businessSettings);
        setLoading(false);
        return;
      }
      if (hideHeader && businessSettings == null) {
        setLoading(true);
        return;
      }
      if (!options.silent) setLoading(true);
      try {
        const data = await businessSettingsService.get();
        syncSettingsState(data);
      } catch (_err) {
        toast.error(t("businessSettings.loadFailed"));
      } finally {
        if (!options.silent) setLoading(false);
      }
    },
    [syncSettingsState, businessSettings],
  );

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const data = await businessSettingsService.publishSite();
      syncSettingsState(data);
      toast.success(t("businessSettings.publishSuccess"));
      setPreviewVersion((v) => v + 1);
    } catch (_err) {
      toast.error(t("businessSettings.publishFailed"));
    } finally {
      setPublishing(false);
    }
  };

  const MAIN_TABS = [
    { id: "website", key: "businessSettings.tabWebsite", icon: Globe },
    { id: "share", key: "businessSettings.tabShare", icon: Share2 },
    { id: "preview", key: "businessSettings.tabPreview", icon: Eye },
  ];

  // Shared by the standalone page header and the embedded settings intro so
  // publish state and the public-site link behave identically in both.
  const headerActions = (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={completedCount === 4 ? "success" : completedCount >= 2 ? "warning" : "secondary"} className="h-11 rounded-full px-4 font-black tabular-nums">
        {t("businessSettings.ready", { done: completedCount })}
      </Badge>
      <Button
        onClick={handlePublish}
        disabled={publishing || !publication.hasDraftChanges}
        variant={publication.hasDraftChanges ? "primary" : "outline"}
        className="h-11 rounded-xl px-6 text-[11px] font-black shadow-glow"
        loading={publishing}
      >
        {publishing ? t("businessSettings.publishing") : publication.hasDraftChanges ? t("businessSettings.publishChanges") : t("businessSettings.siteUpdated")}
      </Button>
      <Button
        variant="outline"
        onClick={() => window.open(finalPublicSiteUrl, "_blank", "noopener,noreferrer")}
        className="h-11 rounded-xl px-5 text-[11px] font-black"
      >
        <ExternalLink size={14} className="ms-2" /> {t("businessSettings.viewSite")}
      </Button>
    </div>
  );

  if (loading)
    return (
      <div className="flex h-64 items-center justify-center">
        <RefreshCw className="h-8 w-8 animate-spin text-accent" />
      </div>
    );

  return (
    <div className={hideHeader ? "space-y-6" : "erp-page space-y-6 pb-10"}>
      {!hideHeader && (
        <PageHeader
          title={t("businessSettings.title")}
          subtitle={t("businessSettings.subtitle")}
          badge={t("businessSettings.badge")}
          icon={Globe}
          actions={headerActions}
        />
      )}
      {hideHeader && (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-4 shadow-elev1 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-accent"
              aria-hidden="true"
            >
              <Globe size={18} />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-[15px] font-bold leading-snug text-content">
                {t("businessSettings.title")}
              </h3>
              <p className="mt-0.5 text-[13px] leading-relaxed text-content-secondary">
                {t("businessSettings.subtitle")}
              </p>
            </div>
          </div>
          {headerActions}
        </div>
      )}

      <SecondarySwitcher
        tabs={MAIN_TABS.map((tab) => ({ id: tab.id, label: t(tab.key), icon: tab.icon }))}
        value={activeMainTab}
        onChange={handleMainTabChange}
        label={t("businessSettings.title")}
        className="w-fit"
      />

      <AnimatePresence>
        {activeMainTab === "website" && (
          <motion.div
            key="website"
            id="website-main-panel-website"
            tabIndex={-1}
            className="focus-visible:outline-none"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <WebsiteSettingsPanel
              embedded
              onSaved={() => setPreviewVersion((v) => v + 1)}
              onChangeDraft={setContentDraft}
              onDirtyChange={onDirtyChange}
            />
          </motion.div>
        )}

        {activeMainTab === "share" && (
          <motion.div
            key="share"
            id="website-main-panel-share"
            tabIndex={-1}
            className="grid gap-6 md:grid-cols-2 focus-visible:outline-none"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <PublicLinkCard
              title={t("businessSettings.siteLinkTitle")}
              url={finalPublicSiteUrl}
              qrCode={publicSiteQr}
              onCopy={() => {
                void navigator.clipboard
                  .writeText(finalPublicSiteUrl)
                  .then(() => toast.success(t("businessSettings.copied")))
                  .catch(() => toast.error(t("settings.copyFailed")));
              }}
            />
            <PublicLinkCard
              title={t("businessSettings.bookingLinkTitle")}
              url={finalPublicBookingUrl}
              qrCode={publicBookingQr}
              onCopy={() => {
                void navigator.clipboard
                  .writeText(finalPublicBookingUrl)
                  .then(() => toast.success(t("businessSettings.copied")))
                  .catch(() => toast.error(t("settings.copyFailed")));
              }}
            />

            <PremiumCard wrapperClassName="md:col-span-2 min-w-0">
              <h4 className="text-xs font-black mb-4">
                {t("businessSettings.domainTitle")}
              </h4>
              <div className="flex flex-col md:flex-row gap-4 items-center">
                <input
                  type="text"
                  name="public_site_base_url"
                  value={publicSiteBaseUrl}
                  onChange={(e) => setPublicSiteBaseUrl(e.target.value)}
                  aria-label={t("businessSettings.domainTitle")}
                  className="flex-1 h-12 rounded-xl bg-sunken border border-line px-4 font-mono text-xs outline-none focus:border-accent"
                  dir="ltr"
                />
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setPublicSiteBaseUrl("http://localhost:3000")
                    }
                  >
                    {t("businessSettings.port3000")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPublicSiteBaseUrl(window.location.origin)}
                  >
                    {t("businessSettings.currentServer")}
                  </Button>
                </div>
              </div>
            </PremiumCard>
          </motion.div>
        )}

        {activeMainTab === "preview" && (
          <motion.div
            key="preview"
            id="website-main-panel-preview"
            tabIndex={-1}
            className="space-y-4 focus-visible:outline-none"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <div className="flex justify-between items-center bg-raised p-4 rounded-2xl border border-line">
              <SecondarySwitcher
                tabs={[
                  { id: "site", label: t("businessSettings.site") },
                  { id: "booking", label: t("businessSettings.booking") },
                ]}
                value={previewTarget}
                onChange={setPreviewTarget}
                label={t("businessSettings.tabPreview")}
                className="border-none bg-transparent p-0"
              />
              <SecondarySwitcher
                tabs={[
                  { id: "desktop", label: t("businessSettings.desktop"), icon: Monitor },
                  { id: "mobile", label: t("businessSettings.mobile"), icon: Smartphone },
                ]}
                value={previewDevice}
                onChange={setPreviewDevice}
                label={t("businessSettings.title")}
                className="border-none bg-transparent p-0"
              />
            </div>
            <div className="rounded-[2.5rem] border border-line bg-slate-950 p-4 min-h-[600px] flex justify-center overflow-hidden">
              <iframe
                key={`${previewVersion}-${previewTarget}`}
                src={`${previewTarget === "site" ? finalPublicSiteUrl : finalPublicBookingUrl}?livePreview=1&v=${previewVersion}`}
                className={
                  previewDevice === "mobile"
                    ? "w-[375px] h-[667px] rounded-3xl border-8 border-slate-900"
                    : "w-full h-[700px] rounded-xl border-none"
                }
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function PublicLinkCard({ title, url, qrCode, onCopy }: { title: string; url: string; qrCode: string; onCopy: () => void }) {
  const { t } = useTranslation("owner");
  return (
    <PremiumCard className="flex flex-col gap-6">
      <div className="flex justify-between items-start">
        <div className="space-y-1">
          <h3 className="text-lg font-black text-content">{title}</h3>
          <p
            className="text-[11px] font-bold text-content-secondary tabular-nums"
            dir="ltr"
          >
            {url}
          </p>
        </div>
        <div className="p-2 bg-accent/10 text-accent rounded-xl">
          <Globe size={20} />
        </div>
      </div>

      <div className="flex items-center gap-4 bg-sunken p-4 rounded-2xl border border-line">
        <div className="h-24 w-24 bg-white p-1 rounded-xl shrink-0">
          <img src={qrCode} alt={t("businessSettings.qrAlt")} className="w-full h-full" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-bold text-content-secondary leading-relaxed">
            {t("businessSettings.qrHint")}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="h-9 px-4 text-[11px]"
            onClick={() => {
              const a = document.createElement("a");
              a.href = qrCode;
              a.download = "qr.png";
              a.click();
            }}
          >
            <Download size={12} className="ms-1" /> {t("businessSettings.downloadQr")}
          </Button>
        </div>
      </div>

      <div className="flex gap-2">
        <Button onClick={onCopy} className="flex-1 h-12 rounded-xl text-xs">
          <Copy size={14} className="ms-2" /> {t("businessSettings.copyLink")}
        </Button>
        <Button
          variant="outline"
          onClick={() => window.open(url, "_blank")}
          className="h-12 w-12 rounded-xl p-0"
        >
          <ExternalLink size={16} />
        </Button>
      </div>
    </PremiumCard>
  );
}
