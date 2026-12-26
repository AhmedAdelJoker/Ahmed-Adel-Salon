import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { CalendarCheck2, Menu, X } from "lucide-react";

import api from "../services/api";
import { useI18n } from "../context/I18nContext";
import { resolveTheme, applyThemeMode } from "../lib/theme";
import { useAppearance } from "../lib/useAppearance";
import {
  buildPublicBookingPath,
  buildPublicSalonPath,
  buildWhatsappUrl,
  resolvePublicSlug,
} from "../lib/publicSite";
import { buildLandingSiteContent } from "../lib/publicSiteContent";
import { readPublicSitePreviewDraft } from "../lib/publicSitePreview";
import {
  buildBreadcrumbSchema,
  buildFAQSchema,
  buildHairSalonSchema,
  buildServiceSchema,
  buildWebSiteSchema,
  useSEO,
} from "../hooks/useSEO";
import { resolveAssetUrl } from "../lib/imageOptimizer";
import { toCurrencyCode } from "../lib/utils";
import { BRAND, absoluteUrl } from "../lib/site";
import {
  WORKING_HOURS_DAYS,
  formatHoursRange,
  isOpenNow as isSalonOpenNow,
  salonClock,
} from "../lib/workingHours";

import LanguageSwitcher from "../components/landing/LanguageSwitcher";
import CurrencySwitcher from "../components/landing/CurrencySwitcher";
import MemberPortal from "../components/landing/MemberPortal";
import ThemeToggle from "../components/landing/ThemeToggle";
import { ServiceRowSkeleton } from "../components/landing/Skeleton";

/**
 * The salon landing page.
 *
 * ## Why this file was rewritten rather than restyled
 *
 * It carried its own `themes` object — a copy of `lib/theme.ts` with `isDark`
 * dropped — and painted every surface through inline `style={{}}`, so switching
 * a salon's palette meant editing JSX. It also hardcoded `#D4AF37` in ten
 * places and rendered two `blur-[120px]` decorative circles that cost a
 * repaint per frame and produced a grey haze between the header and the hero.
 *
 * The page now resolves one palette through `resolveTheme()` and hands it to
 * `applyThemeMode()`, which writes it onto <html> as CSS custom properties.
 * Everything below styles itself with palette utilities (`text-ink`,
 * `border-line`, `text-accent`), so no colour literal survives in this file.
 *
 * ## The layout
 *
 * An asymmetric 12-column grid rather than the previous stack of centred
 * three-card rows. The type block sits off-axis on seven columns with the
 * booking aside dropped below it on five, which is what stops the page reading
 * as a template. Sections are separated by hairlines and whitespace instead of
 * by a box, and a box is now reserved for things that can be acted on.
 */

/**
 * The FAQ questions, as translation keys.
 *
 * One list, read twice: once to build the `FAQPage` schema and once to render
 * the section. Keeping them as a shared constant is what stops the two from
 * drifting -- a question present in the structured data but absent from the page
 * describes content a visitor cannot reach, and one that is on the page but not
 * in the schema forfeits the rich result.
 */
const FAQ_KEYS = [
  { q: "faq.online", a: "faq.onlineAnswer" },
  { q: "faq.prices", a: "faq.pricesAnswer" },
  { q: "faq.contact", a: "faq.contactAnswer" },
] as const;

type Catalog = {
  business?: Record<string, any>;
  services?: any[];
  categories?: any[];
  barbers?: any[];
  offers?: any[];
};

/**
 * Verified public reviews.
 *
 * `GET /reviews/public` has been public, unauthenticated and rate-limited all
 * along and was never called. Owner-typed testimonials are marketing copy;
 * these carry `is_verified_visit`, which is the difference between "what the
 * salon says about itself" and "what a customer who actually came said".
 *
 * Fetched separately from the catalogue because a salon with no reviews is a
 * normal state, not an error — it must not delay or blank the page.
 */
export interface PublicReview {
  id: number;
  rating: number;
  comment: string;
  customer_name_snapshot: string;
  is_public: boolean;
  is_verified_visit: boolean;
  created_at: string;
}

export default function LandingPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { t, locale, price: formatPrice } = useI18n();
  const [appearance] = useAppearance();

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [heroSoundOn, setHeroSoundOn] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [quickService, setQuickService] = useState("");
  const [quickBarber, setQuickBarber] = useState("");
  const [quickSlot, setQuickSlot] = useState("");
  const [activeCategory, setActiveCategory] = useState("");

  /** `?livePreview=1` renders an unsaved draft from the admin settings panel. */
  const livePreview = useMemo(
    () => new URLSearchParams(location.search).get("livePreview") === "1",
    [location.search],
  );

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await api.get("/public/booking-catalog");
        if (active) setCatalog((response.data ?? response) as Catalog);
      } catch {
        // A failed catalogue leaves the page rendering its empty states rather
        // than blanking: the visitor still gets the name, hours and contact
        // details, which are the two things a salon must never hide.
        if (active) setCatalog({});
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [livePreview]);

  /**
   * Reviews load in parallel with the catalogue and are never awaited by it.
   * An empty review list is the normal case for a new salon, so a failure here
   * is silent by design — the testimonials section simply renders the owner's
   * own copy, or nothing.
   */
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await api.get("/reviews/public");
        const data = response.data ?? response;
        if (active && Array.isArray(data)) {
          setReviews(
            data.filter(
              (review: PublicReview) =>
                review.is_public && review.rating > 0 && review.comment,
            ),
          );
        }
      } catch {
        /* a salon with no reviews is not a broken page */
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  /**
   * Memoised because five `useMemo`s below depend on it. A fresh object literal
   * on every render would invalidate all of them on every render, which is the
   * same as not memoising at all.
   */
  const settings: Record<string, any> = useMemo(() => {
    const business = catalog?.business ?? {};
    const preview = livePreview ? readPublicSitePreviewDraft() : null;
    return { ...business, ...(preview ?? {}) };
  }, [catalog, livePreview]);

  const theme = useMemo(
    () => resolveTheme(settings, appearance),
    [settings, appearance],
  );

  /**
   * Paint the palette. This has to happen before the sections render, not in a
   * child effect: `applyThemeMode` writes `--c-*` onto <html>, and the
   * utilities in this file resolve against those. A `dark` page would otherwise
   * flash a bone-coloured hero for one frame.
   */
  useEffect(() => {
    applyThemeMode(theme);
  }, [theme]);

  const salonName =
    settings.salonName || settings.salon_name || BRAND.name;
  const salonSlug = resolvePublicSlug(settings);
  const currency = settings.currency || "ج.م";
  const content = useMemo(() => buildLandingSiteContent(settings), [settings]);


  /*
    No stock photograph.

    The previous fallback was a remote Unsplash URL, so a salon that had not
    uploaded a cover shipped someone else's barbershop as its shopfront — and
    the page made a third-party request in a build that otherwise self-hosts
    everything. A salon with no cover now gets a typographic panel instead.
  */
  const heroImage =
    resolveAssetUrl(
      settings.landingCoverImageUrl || settings.landing_cover_image_url,
    ) || null;
  /* The social card still needs an absolute image, so it falls back to the
     site's own OG asset rather than to a remote photo. */
  const seoImage = heroImage || absoluteUrl("/og-image.png");


  const bookingPath = buildPublicBookingPath(settings);
  const salonPath = buildPublicSalonPath(settings);

  const phone = settings.shopPhone || settings.shop_phone || "";
  const whatsappUrl = buildWhatsappUrl(
    settings.shopWhatsApp || settings.shop_whatsapp || phone,
  );
  const mapsUrl =
    settings.googleMapsUrl ||
    settings.google_maps_url ||
    (settings.address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(settings.address)}`
      : null);

  const address = settings.address || "";

  /* ── Hours ─────────────────────────────────────────────────────────── */

  const workingHours = useMemo(() => {
    const source =
      settings.workingHours || settings.working_hours || ({} as Record<string, any>);

    /*
      Which day is "today", at the salon.

      `WORKING_HOURS_DAYS` is in the Arabic week order (Saturday first) and
      `Date.getDay()` is in the JavaScript order (Sunday first), so indexing
      one with the other was off by one: the schedule highlighted the wrong
      day and the announcement strip named the wrong one. `salonClock` maps
      the day correctly *and* reads it in the salon's timezone, so a visitor
      in another timezone still sees the salon's today.
    */
    const todayKey = salonClock().dayKey;

    return WORKING_HOURS_DAYS.map((key) => {
      const entry = source[key];
      const isOpen = Boolean(entry?.is_open);
      return {
        dayLabel: t(`day.${key}`),
        // `formatHoursRange` marks a window that closes on the following day, so
        // "22:00 – 02:00" reads as one overnight shift rather than a typo.
        range: formatHoursRange(entry, t("common.closed")),
        isOpen,
        // Highlights this row as today in the hours list, the way a printed
        // schedule circles its current day.
        isToday: key === todayKey,
        // Carried through for the inline booking picker's suggested slots: the
        // list needs the actual window, not just the formatted label.
        openTime: entry?.open_time ?? undefined,
        closeTime: entry?.close_time ?? undefined,
      };
    });
  }, [settings, t]);

  const isOpenNow = useMemo(() => {
    const source =
      settings.workingHours || settings.working_hours || ({} as Record<string, any>);
    return isSalonOpenNow(source);
  }, [settings]);

  /**
   * One line for the announcement strip: today's window, or nothing.
   *
   * Derived rather than authored, because a strip that hard-codes "10:00–22:00"
   * goes stale the moment the owner edits their hours and there is no second
   * place to update. Today's row is picked by day name from the same source the
   * hours table reads, so the strip and the table cannot disagree.
   *
   * Null when the salon has published no hours at all — a salon that has not
   * filled the field in should not advertise "every day, all day".
   */
  const hoursSummary = useMemo(() => {
    const source =
      settings.workingHours || settings.working_hours || ({} as Record<string, any>);
    const anyConfigured = Object.values(source).some(
      (entry: any) => entry?.is_open && entry?.open_time && entry?.close_time,
    );
    if (!anyConfigured) return null;

    const todayKey = salonClock().dayKey;
    const today = source?.[todayKey];
    if (!today?.is_open || !today.open_time || !today.close_time) {
      return isOpenNow ? t("landing.openNow") : t("landing.closedNow");
    }
    const todayLabel = t(`day.${todayKey}`);
    const window = formatHoursRange(today, t("common.closed"));
    /*
      The short status word, not the long sentence.

      `landing.openNowBooking` ("الصالون مفتوح الآن — الحجز متاح اليوم") is
      the hero's booking line, and using it here made the strip two different
      lengths depending on the hour: a short "مغلق الآن · …" when the salon
      was shut and a full sentence when it was open. The strip's job is to
      answer "is it open, and until when", which is two words and a window.
    */
    return `${isOpenNow ? t("landing.openNow") : t("landing.closedNow")} · ${todayLabel} ${window}`;
  }, [settings, isOpenNow, t]);

  /* ── Collections, shaped for the components that render them ────────── */

  /**
   * Locale-aware content.
   *
   * The catalogue ships both languages where the owner has filled them in
   * (`name_ar`/`name_en`, `description_ar`/`description_en`). Reading only the
   * Arabic columns is why the English page still showed Arabic service names
   * and descriptions. The fallback chain tries the active locale first, then
   * the other one, then the base column — so a missing translation shows the
   * owner's actual content rather than an empty row.
   */
  const pickLocalized = useCallback(
    (ar: unknown, en: unknown, base?: unknown): string => {
      const a = typeof ar === "string" ? ar.trim() : "";
      const e = typeof en === "string" ? en.trim() : "";
      const b = typeof base === "string" ? base.trim() : "";
      return locale === "en" ? e || b || a : a || b || e;
    },
    [locale],
  );

  const serviceItems = useMemo(
    () =>
      (catalog?.services ?? []).slice(0, 24).map((service: any) => {
          const thumb = resolveAssetUrl(service.image_url);
          return {
            id: service.id,
            name:
              pickLocalized(service.name_ar, service.name_en, service.name) ||
              t("landing.serviceFallbackName"),
            /*
              No fallback sentence. If the owner has not written a description,
              the row shows its duration and category instead — invented copy
              on every row (the old "خدمة مصممة بعناية…") reached the page, the
              JSON-LD and the meta description.
            */
            description: pickLocalized(
              service.description_ar,
              service.description_en,
              service.description,
            ),
            // 480: the media band is roughly half of a full-width column, so 160
            // pixelisated; the middleware caches this width like any other.
            image: thumb ? `${thumb}${thumb.includes("?") ? "&" : "?"}w=480` : null,
          duration:
            service.duration_minutes || service.duration
              ? `${service.duration_minutes || service.duration} ${t("common.minutes")}`
              : undefined,
          price: Number(service.price || 0),
          featured: Boolean(service.is_featured),
          /*
            Carried through so the services section can filter without a
            second lookup. The category's own name is resolved from the
            category list, so a category the owner renamed still labels
            correctly instead of showing a stale id.
          */
          categoryId: service.category_id ?? service.categoryId ?? null,
        categoryName:
          service.category_name_ar ||
          service.category_name ||
          service.category?.name_ar ||
          service.category?.name ||
          null,
        };
      }),
    [catalog, pickLocalized, t],
  );

  /**
   * Filter categories, built from `catalog.categories` rather than from the
   * services.
   *
   * A service row carries `category_id` but not the category's name, so
   * deriving the chips from the services alone can only produce ids — and a chip
   * labelled "1" is worse than no chip. The catalogue endpoint returns the real
   * list, so that is the source.
   */
  const serviceCategories = useMemo(() => {
    const fromCatalog = Array.isArray(catalog?.categories)
      ? catalog.categories
          .map((entry: any) => ({
            id: String(entry?.id ?? ""),
            /*
              Categories carry `name` (the base column, usually English) and
              `name_ar`; there is no `name_en` column. Picking by locale is
              therefore a two-way choice, not a three-way one.
            */
            name: pickLocalized(entry?.name_ar, entry?.name, entry?.name),
          }))
          .filter((entry: { id: string; name: string }) => entry.id && entry.name)
      : [];

    if (fromCatalog.length > 0) return fromCatalog;

    // Fallback for a catalogue that omits the category list: label from the
    // denormalised name on the service, if the API sent one.
    const seen = new Map<string, string>();
    for (const service of serviceItems) {
      const id = service.categoryId ? String(service.categoryId) : "";
      if (id && service.categoryName && !seen.has(id)) seen.set(id, service.categoryName);
    }
    return Array.from(seen, ([id, name]) => ({ id, name }));
  }, [catalog, pickLocalized, serviceItems]);

  const offerItems = useMemo(
    () =>
      (catalog?.offers ?? []).slice(0, 6).map((offer: any) => ({
        id: offer.id,
        name:
          pickLocalized(offer.name_ar, offer.name_en, offer.name) ||
          t("landing.specialOffer"),
        description: pickLocalized(
          offer.description_ar,
          offer.description_en,
          offer.description,
        ),
        price: Number(offer.offer_price || offer.price || 0),
        originalPrice: Number(offer.original_price || 0) || undefined,
        discountPercent: Number(offer.discount_percentage || 0) || undefined,
        // The owner-uploaded offer image; resolved from a relative path. The
        // card still renders without one — the band is text-first by design.
        image: resolveAssetUrl(offer.image_url),
        currency,
      })),
    [catalog, currency, pickLocalized, t],
  );

  /*
    The owner's two staff switches, read under either spelling.

    `booking-catalog` forwards `landing_show_staff` and
    `landing_show_staff_bio`; the admin panel writes them camelCase. Reading
    only the camelCase form meant both switches were `undefined` and the
    comparison against `false` was always true — so an owner who turned the
    team off (or the bios off) still got a team section and a biography on
    every public page.

    `false` is honoured and a missing value keeps the previous behaviour:
    the team shows.
  */
  const showStaff =
    (settings.landingShowStaff ?? settings.landing_show_staff) !== false;
  const showStaffBios =
    (settings.landingShowStaffBio ?? settings.landing_show_staff_bio) !== false;
  const teamMembers = useMemo(
    () =>
      (catalog?.barbers ?? []).slice(0, 6).map((barber: any) => ({
        id: barber.id,
        name: barber.display_name || t("landing.teamFallbackTitle"),
        role: barber.job_title || undefined,
        bio: pickLocalized(barber.bio_ar, barber.bio_en, barber.bio) || undefined,
        image: barber.profile_image_url ?? null,
      })),
    [catalog, pickLocalized, t],
  );

  useSEO({
    title: settings.metaTitle || `${salonName} | ${t("landing.bookAppointment")}`,
    description:
      settings.metaDescription ||
      t("landing.metaDescription") ||
      `${salonName} — ${t("landing.servicesTitle")}`,
    image: seoImage,
    url: absoluteUrl(salonPath),
    type: "website",
    siteName: salonName,
    locale: "ar_EG",
    keywords: settings.metaKeywords || `${salonName}, صالون, حلاقة, حجز أونلاين`,
    preloadImage: heroImage || undefined,
    // The site ships one locale (Arabic), so `ar` and `x-default` name the
    // same document. Omitting `x-default` makes language pickers fall back to
    // whatever locale the crawler guessed — usually English on bot crawlers.
    hreflang: [
      { lang: "ar", href: absoluteUrl(salonPath) },
      { lang: "x-default", href: absoluteUrl(salonPath) },
    ],
    schema: [
      // The WebSite node comes first: it is the site-level identity that the
      // HairSalon node below nests into a search engine's understanding of
      // the domain.
      buildWebSiteSchema({ name: salonName, url: absoluteUrl("/") }),
      buildHairSalonSchema({
        settings,
        salonName,
        heroImage: seoImage,
        url: absoluteUrl(salonPath),
        address,
      }),
      buildBreadcrumbSchema({
        items: [
          { name: t("nav.home"), url: absoluteUrl("/") },
          { name: salonName, url: absoluteUrl(salonPath) },
        ],
      }),
      buildFAQSchema({
        // All three, not one. Every key exists in both catalogues, and
        // publishing a single question while the page shows none is the worst
        // of both: no rich result, and a schema describing something a visitor
        // cannot find.
        faqs: FAQ_KEYS.map(({ q, a }) => ({ q: t(q), a: t(a) })),
      }),
      // Per-service pricing. This is the schema that can put a number in a
      // search result, so it is only worth emitting when the salon actually
      // publishes a catalogue -- `buildServiceSchema` returns null for an empty
      // list rather than an empty node.
      ...(buildServiceSchema({
        services: serviceItems
          .filter((service) => service.price > 0)
          .map((service) => ({
            name: service.name,
            description: service.description,
            price: service.price,
            image: service.image,
            url:
              salonSlug && service.id != null
                ? `${absoluteUrl(salonPath).replace(/\/$/, "")}/service/${service.id}`
                : undefined,
          })),
        currency: toCurrencyCode(currency),
        salonUrl: absoluteUrl(salonPath),
        salonName,
      }) ?? []),
    ],
  });

  /**
   * Anchors are derived from the same conditions that gate the sections below.
   * The previous header advertised `#offers` and `#team` unconditionally while
   * the page rendered neither, so both links scrolled nowhere.
   */
  const navLinks = [
    { label: t("nav.home"), href: "#home" },
    { label: t("nav.services"), href: "#services" },
    offerItems.length ? { label: t("nav.offers"), href: "#offers" } : null,
    showStaff && teamMembers.length
      ? { label: t("nav.team"), href: "#team" }
      : null,
    /*
      The FAQ always renders -- it is built from static translation keys, so
      there is no data condition that could leave the section missing -- so the
      link is unconditional for the same reason `#services` is.
    */
    { label: t("nav.faq"), href: "#faq" },
    { label: t("nav.contact"), href: "#contact" },
  ].filter((link): link is { label: string; href: string } => link !== null);

  /**
   * Nav links as the footer wants them: an id and a label, without the `#`.
   * Re-deriving them here rather than passing `navLinks` through avoids the
   * footer having to strip a prefix it does not own.
   */
  const footerNavLinks = navLinks.map((link) => ({
    id: link.href.replace("#", ""),
    label: link.label,
  }));



  /** Social rows for the footer, with only the links the salon actually set. */
  const socialLinks = [
    { key: "socialFacebook", icon: "facebook", label: "Facebook" },
    { key: "socialInstagram", icon: "instagram", label: "Instagram" },
    { key: "socialTiktok", icon: "tiktok", label: "TikTok" },
    { key: "socialYoutube", icon: "youtube", label: "YouTube" },
  ]
    .filter((item) => Boolean(settings[item.key]))
    .map((item) => ({ ...item, href: String(settings[item.key]) }));


  if (loading)
    return (
      <div className="sk">
        <ServiceRowSkeleton rows={6} />
      </div>
    );

  const logoImage = resolveAssetUrl(settings.logoUrl || settings.logo_url);
  const coverImageUrl = settings.landingCoverImageUrl || settings.landing_cover_image_url;
  const heroServices = serviceItems.slice(0, 12);
  const activeQuickService =
    heroServices.find((service) => String(service.id) === quickService) ?? heroServices[0];
  const suggestedSlots = buildSuggestedSlots(workingHours, isOpenNow);
  const activeQuickSlot = quickSlot || suggestedSlots[0] || "";
  const aboutTitle = settings.landingAboutTitle || settings.landing_about_title || "";
  const aboutContent = settings.landingAboutContent || settings.landing_about_content || "";
  const aboutImage = resolveAssetUrl(
    content.copy.landingAboutImageUrl ||
      settings.landing_about_image_url ||
      settings.landingAboutImageUrl,
  );
  const aboutYears =
    content.copy.landingAboutYearsExperience ||
    settings.landing_about_years_experience ||
    "";
  const visibleServices = serviceItems.filter(
    (service) => !activeCategory || String(service.categoryId) === activeCategory,
  );

  const goBook = (extra: Record<string, string> = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(extra)) {
      if (value) params.set(key, value);
    }
    const query = params.toString();
    navigate(query ? `${bookingPath}?${query}` : bookingPath);
  };

  const monogram = (name: string | undefined) => (name || "✂").trim().charAt(0);

  // Owner hero highlight — every field optional, so an unfilled field omits
  // its line rather than rendering an empty shell.
  const heroHighlightBadge = content.copy.landingHeroHighlightBadge?.trim();
  const heroHighlightTitle = content.copy.landingHeroHighlightTitle?.trim();
  const heroHighlightSubtitle = content.copy.landingHeroHighlightSubtitle?.trim();
  const hasHighlight = Boolean(heroHighlightTitle || heroHighlightSubtitle || heroHighlightBadge);

  return (
    <div className={`sk sk-has-mcta${content.motionEnabled ? "" : " sk-motion-off"}`}>
      <header className={`sk-head${scrolled ? " is-scrolled" : ""}`}>
        <div className="sk-shell sk-head-inner">
          <a href="#home" className="sk-brand" onClick={() => setMenuOpen(false)}>
            <span className="sk-logo" aria-hidden="true">
              {logoImage ? <img src={logoImage} alt="" /> : "SP"}
            </span>
            <span>
              <span className="sk-brand-name">{salonName}</span>
              <span className="sk-brand-sub">{content.copy.landingPublicHeaderBadge || "SALON PRO · CAIRO"}</span>
            </span>
          </a>
          <nav className="sk-nav" aria-label={t("nav.skipLabel")}>
            {navLinks.map((link) => (
              <a key={link.href} href={link.href}>
                {link.label}
              </a>
            ))}
          </nav>
          <div className="sk-head-tools">
            <ThemeToggle />
            <LanguageSwitcher />
            <CurrencySwitcher />
            <MemberPortal salonName={salonName} coverImageUrl={coverImageUrl} />
          </div>
          <button type="button" className="sk-btn sk-btn-primary sk-btn-sm" onClick={() => goBook()}>
            {t("nav.bookNow")}
          </button>
          <button
            type="button"
            className="sk-btn sk-btn-line sk-btn-sm sk-menu-btn"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? t("nav.closeMenu") : t("nav.openMenu")}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
          </button>
        </div>
        {menuOpen ? (
          <div className="sk-mobile-menu">
            <div className="sk-shell" style={{ paddingBlock: "0.8rem", display: "grid", gap: "0.2rem" }}>
              {navLinks.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  style={{ padding: "0.6rem 0.4rem", borderBottom: "1px solid var(--sk-line)" }}
                >
                  {link.label}
                </a>
              ))}
              <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", paddingTop: "0.8rem" }}>
                <ThemeToggle />
                <LanguageSwitcher />
                <CurrencySwitcher />
                <MemberPortal salonName={salonName} coverImageUrl={coverImageUrl} />
              </div>
            </div>
          </div>
        ) : null}
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className="sk-hero" id="home">
          <div className="sk-shell sk-hero-grid">
            <div>
              <span className={`sk-eyebrow${isOpenNow ? " is-ok" : ""}`}>
                <span className="dot" />
                {hoursSummary || (isOpenNow ? t("landing.openNow") : t("landing.closedNow"))}
              </span>
              {content.copy.landingHeroBadge ? (
                <span className="sk-eyebrow" style={{ marginInlineStart: "0.5rem" }}>
                  {content.copy.landingHeroBadge}
                </span>
              ) : null}
              <h1 className="sk-display">
                {content.copy.landingHeroTitle ||
                  t("landing.heroFallbackTitle", { salon: salonName })}
              </h1>
              <p className="sk-lead">
                {content.copy.landingHeroSubtitle || t("landing.heroFallbackSubtitle")}
              </p>
              <div className="sk-hero-actions">
                <button type="button" className="sk-btn sk-btn-primary sk-btn-lg" onClick={() => goBook()}>
                  {t("landing.bookAppointment")}
                </button>
                <a className="sk-btn sk-btn-line sk-btn-lg" href="#services">
                  {t("landing.browseServices")}
                </a>
              </div>
              <div className="sk-trust">
                <div className="sk-trust-item">
                  <span className="ic" aria-hidden="true">✂</span>
                  <span>
                    <b>{serviceItems.length}</b>
                    {t("landing.statServices")}
                  </span>
                </div>
                <div className="sk-trust-item">
                  <span className="ic" aria-hidden="true">◷</span>
                  <span>
                    <b>{workingHours.filter((day) => day.isOpen).length}</b>
                    {t("landing.statHours")}
                  </span>
                </div>
                {teamMembers.length > 0 ? (
                  <div className="sk-trust-item">
                    <span className="ic" aria-hidden="true">☺</span>
                    <span>
                      <b>{teamMembers.length}</b>
                      {t("landing.statBarbers")}
                    </span>
                  </div>
                ) : null}
              </div>
              {/* The hero index. It occupies the place a hero photograph would,
                  so the panel carries real content (name, duration, price) rather
                  than a decorative image the owner may never upload — and it is
                  the one place the page states what things cost above the fold. */}
              {serviceItems.length > 0 ? (
                <div className="sk-herorail" role="list" aria-label={t("landing.browseServices")}>
                  {serviceItems.slice(0, 3).map((service, index) => (
                    <button
                      key={service.id}
                      type="button"
                      role="listitem"
                      className="sk-herorail-item"
                      onClick={() => goBook()}
                    >
                      <span className="sk-herorail-num" aria-hidden="true">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="sk-herorail-name">{service.name}</span>
                      {service.duration ? (
                        <span className="sk-herorail-meta">{service.duration}</span>
                      ) : null}
                      <span className="sk-herorail-price">
                        {formatPrice(service.price)} {currency}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              {hasHighlight ? (
                <div className="sk-card" style={{ marginTop: "1.2rem", padding: "1rem 1.2rem" }}>
                  {heroHighlightBadge ? (
                    <span className="sk-eyebrow">{heroHighlightBadge}</span>
                  ) : null}
                  {heroHighlightTitle ? (
                    <h2 style={{ margin: "0.4rem 0 0", fontSize: "1.15rem", fontWeight: 800 }}>
                      {heroHighlightTitle}
                    </h2>
                  ) : null}
                  {heroHighlightSubtitle ? (
                    <p className="sk-muted" style={{ margin: "0.3rem 0 0", fontSize: "0.85rem" }}>
                      {heroHighlightSubtitle}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {content.trustBadges.length > 0 ? (
                <ul className="sk-badges" aria-label={t("landing.trustBadges")}>
                  {content.trustBadges.map((badge, index) => (
                    <li key={`${badge.label}-${index}`}>{badge.label}</li>
                  ))}
                </ul>
              ) : null}
            </div>

            <aside
              className="sk-bookcard"
              aria-label={content.copy.landingBookingTitle || t("landing.inlineBookingTitle")}
            >
              {content.copy.landingBookingEyebrow ? (
                <span className="sk-eyebrow">{content.copy.landingBookingEyebrow}</span>
              ) : null}
              <h2>{content.copy.landingBookingTitle || t("sk.bookInSeconds")}</h2>
              <p className="sub">
                {content.copy.landingBookingSubtitle ||
                  t("sk.availableToday", { count: serviceItems.length })}
              </p>
              {heroServices.length > 0 ? (
                <>
                  <div className="sk-field">
                    <label htmlFor="quick-service">{t("landing.inlineBookingService")}</label>
                    <select
                      id="quick-service"
                      value={activeQuickService ? String(activeQuickService.id) : ""}
                      onChange={(event) => setQuickService(event.target.value)}
                    >
                      {heroServices.map((service) => (
                        <option key={service.id} value={String(service.id)}>
                          {service.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sk-field">
                    <label htmlFor="quick-barber">{t("landing.inlineBookingBarber")}</label>
                    <select
                      id="quick-barber"
                      value={quickBarber}
                      onChange={(event) => setQuickBarber(event.target.value)}
                    >
                      <option value="">{t("landing.inlineBookingAnyBarber")}</option>
                      {teamMembers.map((member) => (
                        <option key={member.id} value={String(member.id)}>
                          {member.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {suggestedSlots.length > 0 ? (
                    <div className="sk-field">
                      <label>{t("landing.inlineBookingSlot")}</label>
                      <div className="sk-slots">
                        {suggestedSlots.map((slot) => (
                          <button
                            key={slot}
                            type="button"
                            className="sk-slot"
                            aria-pressed={activeQuickSlot === slot}
                            onClick={() => setQuickSlot(slot)}
                          >
                            {slot}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className="sk-btn sk-btn-primary sk-btn-block"
                    onClick={() =>
                      goBook({
                        service: activeQuickService ? String(activeQuickService.id) : "",
                        barber: quickBarber,
                        slot: activeQuickSlot,
                      })
                    }
                  >
                    {t("landing.inlineBookingConfirm")}
                  </button>
                </>
              ) : (
                <p className="sk-muted" style={{ fontSize: "0.85rem" }}>
                  {t("landing.noServices")}
                </p>
              )}
              <p className="hint">{t("sk.noCardNeeded")}</p>
            </aside>
          </div>

          {/* Owner hero clip. Only offered with a poster to fall back to (see
              publicSiteContent), so a salon that never uploaded one renders
              the hero exactly as before. Autoplay starts muted — browsers
              refuse unmuted autoplay — and the sound toggle only appears when
              the owner asked for sound. */}
          {content.heroVideo ? (
            <figure className="sk-shell sk-hero-video">
              {content.heroVideo.autoplay ? (
                /* eslint-disable-next-line jsx-a11y/media-has-caption -- decorative loop, silent until the visitor opts in */
                <video
                  className="sk-hero-video-media"
                  poster={content.heroVideo.poster}
                  autoPlay
                  muted={!heroSoundOn}
                  loop
                  playsInline
                  preload="metadata"
                  aria-hidden="true"
                  tabIndex={-1}
                >
                  <source src={content.heroVideo.src} />
                </video>
              ) : (
                <img
                  src={content.heroVideo.poster}
                  alt={t("landing.heroImageAlt", { salon: salonName })}
                  className="sk-hero-video-media"
                  loading="lazy"
                  decoding="async"
                />
              )}
              {content.heroVideo.autoplay && !content.heroVideo.muted ? (
                <button
                  type="button"
                  onClick={() => setHeroSoundOn((on) => !on)}
                  aria-pressed={heroSoundOn}
                  className="sk-hero-video-sound"
                >
                  {heroSoundOn ? t("landing.videoMute") : t("landing.videoUnmute")}
                </button>
              ) : null}
            </figure>
          ) : null}
        </section>

        <section className="sk-sec" id="services">
          <div className="sk-shell">
            <div className="sk-sec-head">
              <div>
                <span className="sk-eyebrow">{content.copy.landingServicesEyebrow || t("nav.services")}</span>
                <h2 className="sk-display">
                  {content.copy.landingServicesTitle || t("landing.servicesTitle")}
                </h2>
              </div>
              <p className="side">
                {content.copy.landingServicesSubtitle || t("landing.servicesSubtitle")}
              </p>
            </div>
            {serviceCategories.length > 0 ? (
              <div className="sk-filters" role="group" aria-label={t("landing.filtersTitle")}>
                <button
                  type="button"
                  className="sk-chip"
                  aria-pressed={!activeCategory}
                  onClick={() => setActiveCategory("")}
                >
                  {t("landing.filtersAll")}
                </button>
                {serviceCategories.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    className="sk-chip"
                    aria-pressed={activeCategory === category.id}
                    onClick={() =>
                      setActiveCategory(activeCategory === category.id ? "" : category.id)
                    }
                  >
                    {category.name}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="sk-svc-grid">
              {visibleServices.map((service) => (
                <article key={service.id} className="sk-svc">
                  <span className="sk-svc-media" aria-hidden="true">
                    {service.image ? (
                      <img src={service.image} alt="" loading="lazy" />
                    ) : (
                      monogram(service.name)
                    )}
                  </span>
                  <div className="sk-svc-body">
                    <h3>{service.name}</h3>
                    <p>
                      {service.description ||
                        (service.duration
                          ? `${service.duration}`
                          : t("landing.serviceFallbackName"))}
                    </p>
                  </div>
                  <div className="sk-svc-end">
                    <span className="sk-price">
                      {service.price} <small>{currency}</small>
                    </span>
                    <button
                      type="button"
                      className="sk-link-mini"
                      onClick={() => goBook({ service: String(service.id) })}
                    >
                      {t("landing.bookService")}
                    </button>
                  </div>
                </article>
              ))}
            </div>
            {visibleServices.length === 0 ? (
              <p className="sk-muted">{t("landing.noMatches")}</p>
            ) : null}
          </div>
        </section>

        {(aboutTitle || aboutContent || content.stats.length > 0) ? (
          <section className="sk-sec">
            <div className="sk-shell">
              <div
                className="sk-bento"
                style={content.stats.length === 0 ? { gridTemplateColumns: "1fr" } : undefined}
              >
                <div className="sk-card sk-card-dark">
                  <h3>{aboutTitle || t("landing.professionalSalon")}</h3>
                  {aboutContent ? <p className="whitespace-pre-line">{aboutContent}</p> : null}
                  {aboutYears ? (
                    <p style={{ marginTop: "0.7rem", fontWeight: 700 }}>
                      {aboutYears} {t("landing.yearsExperience")}
                    </p>
                  ) : null}
                  {teamMembers.length > 0 ? (
                    <div className="sk-avatars">
                      {teamMembers.map((member) => (
                        <span key={member.id} className="sk-av" title={member.name}>
                          {member.image ? <img src={member.image} alt={member.name} /> : monogram(member.name)}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {aboutImage ? (
                    <img
                      src={aboutImage}
                      alt={content.copy.landingAboutImageAlt || aboutTitle}
                      loading="lazy"
                      style={{ marginTop: "1rem", borderRadius: "12px", maxHeight: "220px", objectFit: "cover", width: "100%" }}
                    />
                  ) : null}
                </div>
                {content.stats.slice(0, 2).map((stat, index) => (
                  <div key={`${stat.label}-${index}`} className="sk-card">
                    <div className="sk-big">{stat.value}</div>
                    <div className="sk-lbl">{stat.label}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {content.features.length > 0 ? (
          <section className="sk-sec">
            <div className="sk-shell">
              <div className="sk-sec-head">
                <div>
                  <span className="sk-eyebrow">
                    {content.copy.landingFeaturesEyebrow || t("landing.featuresEyebrow")}
                  </span>
                  <h2 className="sk-display">{t("landing.featuresTitle")}</h2>
                </div>
              </div>
              <ol
                className="sk-bento"
                style={{ listStyle: "none", margin: 0, padding: 0 }}
              >
                {content.features.map((feature, index) => (
                  <li key={`${feature.title}-${index}`} className="sk-card">
                    <h3 style={{ marginTop: 0 }}>{feature.title}</h3>
                    {feature.description ? <p className="sk-muted">{feature.description}</p> : null}
                  </li>
                ))}
              </ol>
            </div>
          </section>
        ) : null}

        {offerItems.length ? (
          <section className="sk-sec" id="offers">
            <div className="sk-shell">
              <div className="sk-sec-head">
                <div>
                  <span className="sk-eyebrow">{t("landing.monthlyOffer")}</span>
                  <h2 className="sk-display">
                    {content.copy.landingOffersTitle || t("landing.offersTitle")}
                  </h2>
                </div>
                <p className="side">
                  {content.copy.landingOffersSubtitle || t("landing.offersSubtitle")}
                </p>
              </div>
              <div className="sk-offer-grid">
                {offerItems.map((offer) => (
                  <article key={offer.id} className="sk-offer">
                    <div className="sk-offer-media" aria-hidden="true">
                      {offer.image ? <img src={offer.image} alt="" loading="lazy" /> : "★"}
                    </div>
                    <div className="sk-offer-body">
                      <h3>{offer.name}</h3>
                      {offer.description ? <p>{offer.description}</p> : null}
                      <div className="sk-offer-price">
                        <b>
                          {offer.price} {offer.currency}
                        </b>
                        {offer.originalPrice ? <s>{offer.originalPrice}</s> : null}
                        {offer.discountPercent ? (
                          <span className="sk-eyebrow" style={{ padding: "0.1rem 0.5rem", fontSize: "0.62rem" }}>
                            {t("landing.discount", { percent: offer.discountPercent })}
                          </span>
                        ) : null}
                      </div>
                      <button type="button" className="sk-btn sk-btn-soft sk-btn-sm" onClick={() => goBook()}>
                        {t("landing.bookOffer")}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {showStaff && teamMembers.length > 0 ? (
          <section className="sk-sec" id="team">
            <div className="sk-shell">
              <div className="sk-sec-head">
                <div>
                  <span className="sk-eyebrow">{content.copy.landingTeamEyebrow || t("landing.teamEyebrow")}</span>
                  <h2 className="sk-display">
                    {content.copy.landingTeamTitle || t("landing.teamTitle")}
                  </h2>
                </div>
                <p className="side">
                  {content.copy.landingTeamSubtitle || t("landing.teamSubtitle")}
                </p>
              </div>
              <div className="sk-bento" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
                {teamMembers.map((member) => (
                  <article
                    key={member.id}
                    className="sk-card"
                    style={{ display: "flex", gap: "1rem", alignItems: "center" }}
                  >
                    <span className="sk-av" style={{ width: "4rem", height: "4rem", fontSize: "1.2rem" }}>
                      {member.image ? <img src={member.image} alt={member.name} /> : monogram(member.name)}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <h3 style={{ margin: 0 }}>{member.name}</h3>
                      <p>
                        {showStaffBios && member.bio
                          ? member.bio
                          : member.role || t("landing.teamFallbackTitle")}
                      </p>
                      <button
                        type="button"
                        className="sk-link-mini"
                        onClick={() => goBook(member.id ? { barber: String(member.id) } : {})}
                      >
                        {t("landing.bookWith", { name: member.name })}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {content.portfolio.length > 0 ? (
          <section className="sk-sec">
            <div className="sk-shell">
              <div className="sk-sec-head">
                <div>
                  <span className="sk-eyebrow">{content.copy.landingPortfolioEyebrow || t("landing.galleryEyebrow")}</span>
                  <h2 className="sk-display">
                    {content.copy.landingPortfolioTitle || t("landing.galleryTitle")}
                  </h2>
                </div>
              </div>
              <div className="sk-gallery">
                {content.portfolio.map((src, index) => (
                  <figure key={`${src}-${index}`} className="sk-tile" style={{ margin: 0 }}>
                    <img
                      src={src}
                      alt={`${t("landing.galleryTitle")} ${index + 1}`}
                      loading="lazy"
                    />
                  </figure>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {reviews.length > 0 || content.testimonials.length > 0 ? (
          <section className="sk-sec">
            <div className="sk-shell">
              <div className="sk-sec-head">
                <div>
                  <span className="sk-eyebrow">
                    {content.copy.landingTestimonialsEyebrow || t("landing.reviewsEyebrow")}
                  </span>
                  <h2 className="sk-display">
                    {content.copy.landingTestimonialsTitle ||
                      t("landing.testimonialsFallbackTitle")}
                  </h2>
                </div>
                {content.copy.landingTestimonialsSubtitle ? (
                  <p className="side">{content.copy.landingTestimonialsSubtitle}</p>
                ) : null}
              </div>
              <div className="sk-review-grid">
                {reviews.map((review) => (
                  <figure key={review.id} className="sk-review" style={{ margin: 0 }}>
                    <span className="sk-stars" aria-hidden="true">
                      {"★".repeat(Math.max(1, Math.round(review.rating)))}
                    </span>
                    <blockquote>{review.comment}</blockquote>
                    <figcaption>
                      {review.customer_name_snapshot}
                      {review.is_verified_visit ? (
                        <span className="sk-faint" style={{ fontWeight: 400 }}>
                          {" "}
                          · {t("sk.verifiedVisit")}
                        </span>
                      ) : null}
                    </figcaption>
                  </figure>
                ))}
                {content.testimonials.map((testimonial, index) => (
                  <figure key={`testimonial-${index}`} className="sk-review" style={{ margin: 0 }}>
                    <blockquote>«{testimonial.quote}»</blockquote>
                    <figcaption>
                      {testimonial.name}
                      {testimonial.role ? ` · ${testimonial.role}` : ""}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        <section className="sk-sec" id="contact">
          <div className="sk-shell">
            <div className="sk-sec-head">
              <div>
                <span className="sk-eyebrow">{content.copy.landingContactEyebrow || t("landing.contactEyebrow")}</span>
                <h2 className="sk-display">
                  {content.copy.landingContactTitle || t("landing.contactTitle")}
                </h2>
              </div>
              <p className="side">
                {content.copy.landingContactSubtitle || t("landing.contactSubtitle")}
              </p>
            </div>
            <div className="sk-visit">
              <div
                className="sk-hours"
                aria-label={content.copy.landingLocationTitle || t("landing.workingHours")}
              >
                {content.copy.landingLocationEyebrow ? (
                  <span className="sk-eyebrow" style={{ marginBottom: "0.6rem" }}>
                    {content.copy.landingLocationEyebrow}
                  </span>
                ) : null}
                {workingHours.map((day) => (
                  <div
                    key={day.dayLabel}
                    className={`sk-hrow${day.isToday ? " is-today" : ""}`}
                  >
                    <span>
                      {day.dayLabel}
                      {day.isToday ? ` · ${t("common.today")}` : ""}
                    </span>
                    <b>{day.range}</b>
                  </div>
                ))}
                {content.copy.landingLocationDescription ? (
                  <p className="sk-muted" style={{ fontSize: "0.8rem", marginTop: "0.7rem" }}>
                    {content.copy.landingLocationDescription}
                  </p>
                ) : null}
                {content.copy.landingLocationStatusText ? (
                  <p style={{ fontSize: "0.8rem", fontWeight: 600, marginTop: "0.4rem" }}>
                    {content.copy.landingLocationStatusText}
                  </p>
                ) : null}
              </div>
              <div className="sk-contact">
                {content.copy.landingQuickActionsTitle ||
                content.copy.landingQuickActionsSubtitle ||
                content.copy.landingQuickActionsEyebrow ? (
                  <div style={{ marginBottom: "0.9rem" }}>
                    {content.copy.landingQuickActionsEyebrow ? (
                      <span className="sk-eyebrow">{content.copy.landingQuickActionsEyebrow}</span>
                    ) : null}
                    {content.copy.landingQuickActionsTitle ? (
                      <h3 style={{ margin: "0.4rem 0 0" }}>{content.copy.landingQuickActionsTitle}</h3>
                    ) : null}
                    {content.copy.landingQuickActionsSubtitle ? (
                      <p className="sk-muted" style={{ fontSize: "0.82rem", marginTop: "0.25rem" }}>
                        {content.copy.landingQuickActionsSubtitle}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {phone ? (
                  <a className="sk-cline" href={`tel:${phone}`}>
                    <span className="ic" aria-hidden="true">☎</span>
                    <span>
                      <small>{t("landing.contactEyebrow")}</small>
                      <span dir="ltr">{phone}</span>
                    </span>
                  </a>
                ) : null}
                {whatsappUrl ? (
                  <a
                    className="sk-cline"
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span className="ic" aria-hidden="true">✆</span>
                    <span>
                      <small>WhatsApp</small>
                      <span dir="ltr">{phone || "WhatsApp"}</span>
                    </span>
                  </a>
                ) : null}
                {address ? (
                  <a
                    className="sk-cline"
                    href={mapsUrl || "#contact"}
                    {...(mapsUrl ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  >
                    <span className="ic" aria-hidden="true">⌖</span>
                    <span>
                      <small>{t("landing.visitUs")}</small>
                      <span>{address}</span>
                    </span>
                  </a>
                ) : null}
                <div className="sk-cline">
                  <span className="ic" aria-hidden="true">◷</span>
                  <span>
                    <small>{t("landing.statusLabel")}</small>
                    <span>
                      {isOpenNow
                        ? content.copy.landingLocationOpenLabel || t("landing.openNow")
                        : content.copy.landingLocationClosedLabel || t("landing.closedNow")}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="sk-sec" id="faq">
          <div className="sk-shell">
            <div className="sk-sec-head" style={{ justifyContent: "center", textAlign: "center" }}>
              <div>
                <span className="sk-eyebrow">{t("landing.faqEyebrow")}</span>
                <h2 className="sk-display">{t("landing.faqTitle")}</h2>
                <p className="side" style={{ margin: "0.5rem auto 0" }}>
                  {t("landing.faqSubtitle")}
                </p>
              </div>
            </div>
            <div className="sk-faq">
              {FAQ_KEYS.map(({ q, a }) => (
                <details key={q}>
                  <summary>{t(q)}</summary>
                  <p>{t(a)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="sk-sec">
          <div className="sk-shell">
            <div className="sk-cta">
              <div>
                <h2 className="sk-display">
                  {content.copy.landingFinalTitle || t("landing.bookYourAppointment")}
                </h2>
                {content.copy.landingFinalSubtitle ? (
                  <p>{content.copy.landingFinalSubtitle}</p>
                ) : null}
              </div>
              <button type="button" className="sk-btn sk-btn-primary sk-btn-lg" onClick={() => goBook()}>
                {content.copy.landingFinalButtonLabel || t("landing.bookAppointment")}
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="sk-footer">
        <div className="sk-shell">
          <div className="sk-foot-grid">
            <div>
              <div className="sk-foot-brand">{salonName}</div>
              <div className="sk-foot-sub">{content.copy.landingPublicHeaderBadge || "SALON PRO · CAIRO"}</div>
              <p style={{ maxWidth: "32ch", fontSize: "0.8rem", color: "var(--sk-ink-2)", marginTop: "0.9rem" }}>
                {t("landing.metaDescription")}
              </p>
            </div>
            <div className="sk-foot-col">
              <h2>{t("nav.home")}</h2>
              {footerNavLinks.map((link) => (
                <a key={link.id} href={`#${link.id}`}>
                  {link.label}
                </a>
              ))}
            </div>
            <div className="sk-foot-col">
              <h2>{t("nav.bookNow")}</h2>
              <a href={bookingPath} onClick={(event) => { event.preventDefault(); goBook(); }}>
                {t("landing.bookYourAppointment")}
              </a>
              {phone ? <a href={`tel:${phone}`} dir="ltr">{phone}</a> : null}
              {socialLinks.map((social) => (
                <a key={social.key} href={social.href} target="_blank" rel="noopener noreferrer">
                  {social.label}
                </a>
              ))}
            </div>
          </div>
          <div className="sk-foot-bottom">
            <span>© 2026 {salonName} · {t("sk.rights")}</span>
            <span>{t("landing.professionalSalon")}</span>
          </div>
        </div>
      </footer>

      <div className="sk-mcta print-hide">
        <button type="button" className="sk-btn sk-btn-primary sk-btn-block" onClick={() => goBook()}>
          <CalendarCheck2 size={17} aria-hidden="true" />
          {t("landing.bookYourAppointment")}
        </button>
      </div>
    </div>
  );
}

/**
 * Suggested start times for the inline hero picker.
 *
 * These are *suggestions*, not availability — the booking service is the only
 * source of truth for a free slot, and asking it from the hero would put a
 * request in front of the LCP. The confirm button hands the visitor to the
 * booking flow, which re-checks for real.
 *
 * The range comes from the salon's own hours, so a shop open 09:00–22:00 never
 * offers 07:00. Past times are skipped only while the salon is open; when it is
 * closed the whole day is offered, because a salon that opens at 09:00 has not
 * run out of availability just because you looked at the page at 20:00.
 */
function buildSuggestedSlots(
  workingHours: {
    isOpen: boolean;
    isToday?: boolean;
    openTime?: string;
    closeTime?: string;
  }[],
  isOpenNow: boolean,
): string[] {
  /*
    Today's window, not the first open day in the list.

    `find(entry => entry.isOpen)` returned the earliest open day in the
    schedule — Saturday — so a visitor looking at the page on Thursday was
    offered Saturday's hours. When today is closed the next open day is the
    sensible fallback, since that is the soonest the salon can actually see
    anyone.
  */
  const today = workingHours.find((entry) => entry.isToday && entry.isOpen);
  const nextOpen = workingHours.find((entry) => entry.isOpen);
  const day = today ?? nextOpen;
  const open = day?.openTime || "10:00";
  const close = day?.closeTime || "20:00";

  const toMinutes = (value: string): number => {
    const [h, m] = value.split(":").map(Number);
    return (Number.isFinite(h) ? h : 10) * 60 + (Number.isFinite(m) ? m : 0);
  };

  const start = toMinutes(open);
  // A close at or before open means the shift crosses midnight (a salon open
  // until 03:00); extend rather than loop backwards and hang.
  let end = toMinutes(close);
  if (end <= start) end = start + 12 * 60;

  /*
    "Now" at the salon, not in the browser's timezone. A visitor in another
    timezone would otherwise have slots skipped by their own clock rather than
    the salon's, and the strip would offer times that had already passed.
  */
  const nowMinutes = salonClock().minutes;

  const slots: string[] = [];
  // 45-minute steps: roughly the shortest service, so consecutive suggestions
  // cannot overlap into a time the salon could not actually honour.
  for (let m = start; m <= end && slots.length < 6; m += 45) {
    if (isOpenNow && m <= nowMinutes) continue;
    const hh = String(Math.floor(m / 60) % 24).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    slots.push(`${hh}:${mm}`);
  }
  return slots;
}

