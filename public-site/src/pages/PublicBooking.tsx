import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  Clock3,
  MapPin,
  Phone,
  Scissors,
  User,
} from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "react-hot-toast";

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
import {
  clearBookingDraft,
  readBookingDraft,
  writeBookingDraft,
} from "../lib/bookingDraft";
import { getApiErrorMessage } from "../lib/utils";
import { resolveAssetUrl } from "../lib/imageOptimizer";
import { useSEO } from "../hooks/useSEO";
import { trackEvent } from "../components/landing/Analytics";
import { BRAND } from "../lib/site";

import BookingConfirmation, {
  type ConfirmationDetails,
} from "../components/booking/BookingConfirmation";

/**
 * The public booking flow.
 *
 * ## Why this file was rewritten rather than restyled
 *
 * It was the single worst offender in the codebase for the old design:
 *
 *  - **82 hardcoded `#D4AF37`** plus 18 `#09090B`. Every button, chip, border,
 *    ring, progress bar and summary total was gold, regardless of the salon's
 *    palette — its three `THEMES` entries existed but only supplied `bg` and
 *    `text`, so a "silver" salon still booked through a gold interface.
 *  - **Two `blur-[120px]` / `blur-[140px]` animated blobs** behind the form,
 *    re-compositing every frame.
 *  - **~100 Arabic string literals** outside the translation catalogue, so the
 *    language switcher left the page in Arabic after switching to English.
 *  - **~1400px radii** (`rounded-[3rem]`, `rounded-[4rem]`) on containers that
 *    held nothing but text.
 *  - `dir="rtl"` hardcoded on the page root, pinning the layout to Arabic and
 *    mirroring it wrongly for an English visitor.
 *
 * What replaced it: a stepped form on the palette's own tokens, an asymmetric
 * two-column layout with a sticky summary, everything routed through `t()`,
 * and a draft written to `localStorage` on every change so a refresh, a
 * backgrounded mobile tab or a dropped connection at the submit step no longer
 * costs the visitor the form they just filled in.
 */

const STEPS = [
  { id: 1, key: "booking.step.services", hintKey: "booking.step.servicesHint" },
  { id: 2, key: "booking.step.barber", hintKey: "booking.step.barberHint" },
  { id: 3, key: "booking.step.schedule", hintKey: "booking.step.scheduleHint" },
  { id: 4, key: "booking.step.details", hintKey: "booking.step.detailsHint" },
] as const;

const CONFIRMED = 5;

interface SelectedService {
  service_id: number | string;
  quantity: number;
}

interface BookingForm {
  services: SelectedService[];
  barber_id: number | string | null;
  appointment_date: string;
  appointment_time: string;
  first_name: string;
  last_name: string;
  phone: string;
  email: string;
  notes: string;
}

const EMPTY_FORM: BookingForm = {
  services: [],
  barber_id: null,
  appointment_date: "",
  appointment_time: "",
  first_name: "",
  last_name: "",
  phone: "",
  email: "",
  notes: "",
};

type Catalog = {
  services?: any[];
  categories?: any[];
  barbers?: any[];
  /** Offers carry `service_ids`, which is what makes `?offer=` resolvable. */
  offers?: any[];
  business?: Record<string, any>;
};

export default function PublicBooking() {
  const navigate = useNavigate();
  const { publicSlug } = useParams();
  const { t, locale, time12, price: formatPrice } = useI18n();
  const [appearance] = useAppearance();

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [catalog, setCatalog] = useState<Catalog>({});
  const [form, setForm] = useState<BookingForm>(EMPTY_FORM);
  const [slots, setSlots] = useState<string[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [category, setCategory] = useState<string>("all");

  /**
   * Everything the confirmation needs, assembled from the booking response.
   *
   * Held in state rather than recomputed from `form`, because the only fields
   * the server knows and the client cannot derive — the appointment id and its
   * customer id — arrive in the POST response. A confirmation rendered from
   * client state alone cannot offer a reference to quote on the call.
   */
  const [receipt, setReceipt] = useState<ConfirmationDetails | null>(null);

  /**
   * Deep links from the entity pages: `?service=<id>`, `?offer=<id>`,
   * `?barber=<id>`.
   *
   * `EntityPage` links a service, a barber and an offer into this flow with the
   * entity preselected. Those pages are the local-SEO surface — each service
   * gets its own indexable URL with a price in the structured data — so a
   * visitor arriving from one of them in Google should not have to find the
   * service again.
   *
   * An offer carries `service_ids`, which is what makes `?offer=` resolvable: an
   * offer is not a service, it is a bundle, so it preselects every service in
   * the bundle.
   */
  const deepLink = useMemo(() => {
    const searchParams = new URLSearchParams(window.location.search);
    return {
      service: searchParams.get("service"),
      offer: searchParams.get("offer"),
      barber: searchParams.get("barber"),
    };
  }, []);

  /** Applied once the catalogue is loaded, since it has to resolve ids. */
  const [deepLinkApplied, setDeepLinkApplied] = useState(false);
  const lastStep = useRef(1);

  /** Memoised: the theme, the slug guard and three memos below depend on it. */
  const business = useMemo(() => catalog.business ?? {}, [catalog.business]);

  const theme = useMemo(
    () => resolveTheme(business, appearance),
    [business, appearance],
  );

  useEffect(() => {
    applyThemeMode(theme);
  }, [theme]);

  /* ── Catalogue ──────────────────────────────────────────────────────── */

  const loadCatalog = useCallback(async () => {
    try {
      const response = await api.get("/public/booking-catalog");
      setCatalog((response.data ?? response) as Catalog);
    } catch {
      toast.error(t("booking.error.catalog"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  /* ── Deep link ──────────────────────────────────────────────────────── */

  useEffect(() => {
    if (loading || deepLinkApplied) return;
    if (!deepLink.service && !deepLink.offer && !deepLink.barber) return;

    setForm((previous) => {
      const next = { ...previous };

      if (deepLink.offer) {
        // An offer is a bundle, so it resolves to a set of services.
        const offer = (catalog.offers ?? []).find(
          (item: any) => String(item.id) === deepLink.offer,
        );
        const ids: (number | string)[] = offer?.service_ids ?? [];
        if (ids.length) {
          next.services = ids.map((id) => ({ service_id: id, quantity: 1 }));
        }
      }

      if (deepLink.service) {
        next.services = [
          ...next.services.filter(
            (service) => String(service.service_id) !== deepLink.service,
          ),
          { service_id: deepLink.service, quantity: 1 },
        ];
      }

      if (deepLink.barber) {
        const match = (catalog.barbers ?? []).find(
          (barber: any) => String(barber.id) === deepLink.barber,
        );
        if (match) next.barber_id = match.id;
      }

      return next;
    });

    // Jump past the steps the link already answered, so a `?barber=` link does
    // not make the visitor page through services they already chose.
    if (deepLink.barber) setStep(2);
    setDeepLinkApplied(true);
  }, [loading, deepLink, deepLinkApplied, catalog]);

  /* ── Funnel ─────────────────────────────────────────────────────────── */

  // `booking_started` fires once, when the catalogue is actually usable — not on
  // mount, which would count every reload and every bounce as an intent.
  useEffect(() => {
    if (loading || !catalog.services?.length) return;
    trackEvent("booking_started", {
      services: catalog.services.length,
      barbers: catalog.barbers?.length ?? 0,
    });
  }, [loading, catalog]);

  useEffect(() => {
    if (loading || step === lastStep.current) return;
    lastStep.current = step;
    trackEvent("booking_step", { step });
  }, [loading, step]);


  /**
   * A canonical-slug guard. `/book` is a legacy alias that always resolves to
   * the same catalogue, so a visitor who lands on the wrong slug is redirected
   * to the right one instead of silently viewing the wrong URL forever.
   */
  useEffect(() => {
    if (!publicSlug || !Object.keys(business).length) return;
    if (publicSlug !== resolvePublicSlug(business)) {
      navigate(buildPublicBookingPath(business), { replace: true });
    }
  }, [business, navigate, publicSlug]);

  /* ── Draft ──────────────────────────────────────────────────────────── */

  /**
   * Fetch the open slots for a date, taking the barber and services as
   * arguments rather than reading them from `form`.
   *
   * Reading them from state would mean the function changes identity on every
   * keystroke, so the draft-restore effect below could not depend on it without
   * refetching on every keypress.
   */
  const loadSlots = useCallback(
    async (
      date: string,
      barberId: number | string | null,
      services: SelectedService[],
    ) => {
      if (!date) return;
      try {
        setSlotsLoading(true);
        const response: any = await api.get("/public/time-slots", {
          params: {
            booking_date: date,
            barber_id: barberId,
            service_ids: services.map((service) => service.service_id),
          },
        });
        setSlots(response?.data?.available_slots ?? response?.available_slots ?? []);
      } catch {
        toast.error(t("booking.error.slots"));
      } finally {
        setSlotsLoading(false);
      }
    },
    [t],
  );

  /** Restored once, on first mount, before any write can overwrite it. */
  const restored = useMemo(() => {
    const draft = readBookingDraft<BookingForm>(publicSlug);
    return draft?.form ?? null;
  }, [publicSlug]);

  useEffect(() => {
    if (!restored) return;
    setForm({ ...EMPTY_FORM, ...restored });
    // A restored draft with a date already chosen needs its slots back, or the
    // visitor lands on step 3 with an empty picker and a filled-in time.
    if (restored.appointment_date) {
      void loadSlots(restored.appointment_date, restored.barber_id, restored.services);
    }
  }, [restored, loadSlots]);

  useEffect(() => {
    // Nothing worth saving yet: an untouched empty form would just evict a
    // previous draft with nothing to show for it.
    const hasContent =
      form.services.length > 0 ||
      form.first_name ||
      form.phone ||
      form.appointment_date;
    if (hasContent) writeBookingDraft(form, publicSlug);
  }, [form, publicSlug]);

  /* ── Derived ────────────────────────────────────────────────────────── */

  const salonName =
    business.salonName || business.salon_name || BRAND.name;
  const currency = business.currency || "ج.م";
  const homePath = publicSlug ? buildPublicSalonPath(business) : "/";
  const logoImage = resolveAssetUrl(business.logoUrl || business.logo_url);

  /**
   * Directions and WhatsApp, for the confirmation.
   *
   * Both use the shared `buildWhatsappUrl` rather than a local copy — a local
   * copy is exactly how the hard-coded Egyptian country code ended up applying
   * to every salon in every country.
   */
  const whatsappUrlForSalon = buildWhatsappUrl(
    business.shopWhatsApp || business.shop_whatsapp || business.shop_phone,
  );
  const mapsUrlForSalon =
    business.googleMapsUrl ||
    business.google_maps_url ||
    (business.address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.address)}`
      : null);

  const selectedServices = useMemo(
    () =>
      form.services
        .map((chosen) =>
          (catalog.services ?? []).find(
            (service: any) => service.id === chosen.service_id,
          ),
        )
        .filter(Boolean) as any[],
    [catalog.services, form.services],
  );

  const total = selectedServices.reduce(
    (sum, service) => sum + Number(service?.price || 0) * Number(service?.quantity || 1),
    0,
  );

  const duration = selectedServices.reduce(
    (sum, service) =>
      sum + Number(service?.duration_minutes || service?.duration || 0),
    0,
  );

  const barberName = useMemo(() => {
    if (!form.barber_id) return t("booking.anyBarber");
    const match = (catalog.barbers ?? []).find(
      (barber: any) => barber.id === form.barber_id,
    );
    return match?.display_name || t("booking.anyBarber");
  }, [catalog.barbers, form.barber_id, t]);

  /** Slots grouped into the three bands the picker renders. */
  const slotBands = useMemo(() => {
    const band = (from: number, to: number) =>
      slots.filter((slot) => {
        const hour = Number.parseInt(slot.split(":")[0], 10);
        return hour >= from && hour < to;
      });
    return {
      morning: band(0, 12),
      afternoon: band(12, 17),
      evening: band(17, 24),
    };
  }, [slots]);

  useSEO({
    title: `${t("booking.title")} — ${salonName}`,
    description: t("booking.metaDescription"),
    noindex: true,
  });

  /* ── Actions ────────────────────────────────────────────────────────── */

  function patch(changes: Partial<BookingForm>) {
    setForm((previous) => ({ ...previous, ...changes }));
  }

  function toggleService(id: number | string) {
    setForm((previous) => {
      const exists = previous.services.some(
        (service) => service.service_id === id,
      );
      return {
        ...previous,
        services: exists
          ? previous.services.filter((service) => service.service_id !== id)
          : [...previous.services, { service_id: id, quantity: 1 }],
      };
    });
  }

  function onDateChange(date: string) {
    patch({ appointment_date: date, appointment_time: "" });
    void loadSlots(date, form.barber_id, form.services);
  }

  function onBarberChange(barberId: number | string | null) {
    patch({ barber_id: barberId });
    // Slot availability is per barber, so a change here invalidates whatever
    // the visitor had picked.
    if (form.appointment_date) {
      patch({ appointment_time: "" });
      void loadSlots(form.appointment_date, barberId, form.services);
    }
  }

  function next() {
    if (step === 1 && !form.services.length) {
      toast.error(t("booking.error.noService"));
      // Only *which* field failed, never what was typed: this is a form full of
      // a visitor's name and phone number.
      trackEvent("booking_validation_failed", { step, field: "services" });
      return;
    }
    if (step === 3 && (!form.appointment_date || !form.appointment_time)) {
      toast.error(t("booking.error.noDateTime"));
      trackEvent("booking_validation_failed", {
        step,
        field: !form.appointment_date ? "appointment_date" : "appointment_time",
      });
      return;
    }
    setStep((current) => Math.min(current + 1, 4));
  }

  function back() {
    setStep((current) => Math.max(current - 1, 1));
  }

  async function submit() {
    const missing: string[] = [];
    if (!form.first_name.trim()) missing.push("first_name");
    if (!form.phone.trim()) missing.push("phone");

    if (missing.length) {
      toast.error(t("booking.error.fixFields"));
      trackEvent("booking_validation_failed", { step, fields: missing });
      return;
    }

    try {
      setSubmitting(true);
      const response: any = await api.post("/public/booking", {
        ...form,
        // An untouched optional field must be null, not "": Pydantic accepts
        // `null` for an optional email and rejects an empty string as invalid.
        email: form.email.trim() === "" ? null : form.email.trim(),
      });

      const data = response?.data ?? response ?? {};
      const appointmentId = Number(data.appointment_id ?? 0) || undefined;

      setReceipt({
        salonName,
        // The API returns no separate reference, so the appointment id is the
        // durable handle the visitor can quote on the call.
        reference: appointmentId ? `#${appointmentId}` : "—",
        appointmentId,
        date: form.appointment_date,
        time: form.appointment_time,
        timeLabel: time12(form.appointment_time),
        services: selectedServices.map(
          (service: any) => service.name_ar || service.name,
        ),
        barberName,
        customerName: `${form.first_name} ${form.last_name}`.trim(),
        customerPhone: form.phone,
        notes: form.notes || undefined,
        address: business.address || undefined,
        durationMinutes: duration || undefined,
        mapsUrl: mapsUrlForSalon ?? undefined,
        whatsappUrl: whatsappUrlForSalon ?? undefined,
        pageUrl: typeof window !== "undefined" ? window.location.origin : undefined,
      });

      clearBookingDraft(publicSlug);
      setStep(CONFIRMED);
      toast.success(t("booking.success"));
      trackEvent("booking_completed", {
        services: form.services.length,
        has_barber: Boolean(form.barber_id),
      });
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("booking.error.submit")));
      trackEvent("booking_submit_failed", { step });
    } finally {
      setSubmitting(false);
    }
  }

  /* ── Render ─────────────────────────────────────────────────────────── */

  if (loading) {
    return (
      <div className="sk">
        <div className="sk-shell" style={{ paddingBlock: "5rem" }} aria-busy="true" aria-live="polite">
          <p className="sk-sr-only">{t("booking.loading")}</p>
          <div className="sk-progress">
            {STEPS.map((item) => (
              <div key={item.id} className="sk-pstep">
                <b>{item.id}</b> {t(item.key)}
              </div>
            ))}
          </div>
          <div className="sk-svc-grid">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="sk-svc" style={{ minHeight: "5rem", opacity: 0.5 }} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const currentStep = STEPS.find((item) => item.id === Math.min(step, 4))!;
  const visibleCategories = (catalog.categories ?? []).filter(
    (item: any) => category === "all" || item.id === category,
  );

  return (
    <div className="sk">
      <header className="sk-bhead">
        <div className="sk-shell sk-bhead-inner">
          <button
            type="button"
            onClick={() => navigate(homePath)}
            className="sk-brand"
            style={{ border: 0, background: "transparent", padding: 0 }}
          >
            <span className="sk-logo">
              {logoImage ? (
                <img src={logoImage} alt={salonName} />
              ) : (
                <Scissors size={20} aria-hidden="true" />
              )}
            </span>
            <span>
              <span className="sk-brand-name">{salonName}</span>
              <span className="sk-brand-sub">{t("booking.secure")}</span>
            </span>
          </button>
          <button
            type="button"
            className="sk-btn sk-btn-line sk-btn-sm"
            onClick={() => navigate(homePath)}
          >
            <ArrowLeft size={15} aria-hidden="true" className="rtl-flip" />
            {t("nav.home")}
          </button>
        </div>
      </header>

      <main id="main-content" className="sk-bwrap" tabIndex={-1}>
        <div className="sk-shell">
          {step === CONFIRMED && receipt ? (
            <BookingConfirmation
              details={receipt}
              t={t}
              locale={locale}
              onDone={() => navigate(homePath)}
              doneLabel={t("booking.backHomeCta")}
            />
          ) : step === CONFIRMED ? (
            <div className="sk-confirm">
              <div className="sk-confirm-icon">
                <CheckCircle2 size={44} strokeWidth={1.5} aria-hidden="true" />
              </div>
              <h1 className="sk-display" style={{ fontSize: "clamp(1.8rem,4vw,2.6rem)" }}>
                {t("booking.success")}
              </h1>
              <p className="sk-muted" style={{ maxWidth: "46ch", margin: "1rem auto" }}>
                {t("booking.successBody", { salon: salonName })}
              </p>
              <button
                type="button"
                className="sk-btn sk-btn-primary"
                onClick={() => navigate(homePath)}
                style={{ marginTop: "1.5rem" }}
              >
                <CalendarDays size={17} aria-hidden="true" />
                {t("booking.backHomeCta")}
              </button>
            </div>
          ) : (
            <>
              <div className="sk-btop">
                <div>
                  <span className="sk-eyebrow">
                    {t("booking.stepOf", { current: Math.min(step, 4), total: 4 })}
                  </span>
                  <h1 className="sk-display">{t(currentStep.key)}</h1>
                  <p className="sk-muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                    {t(currentStep.hintKey)}
                  </p>
                </div>
                <button
                  type="button"
                  className="sk-btn sk-btn-line sk-btn-sm"
                  onClick={() => navigate(homePath)}
                >
                  ← {t("nav.home")}
                </button>
              </div>

              <div className="sk-progress">
                {STEPS.map((item) => (
                  <div
                    key={item.id}
                    className={`sk-pstep${step === item.id ? " is-active" : step > item.id ? " is-done" : ""}`}
                  >
                    <b>{step > item.id ? "✓" : item.id}</b> {t(item.key)}
                  </div>
                ))}
              </div>

              <div className="sk-bgrid">
                <div className="sk-panel" style={{ padding: "1.2rem" }}>
                  {/* ── Step 1: services ─────────────────────────────── */}
                  {step === 1 ? (
                    <section aria-labelledby="step-services">
                      <div className="sk-filters" style={{ marginBottom: "1rem" }}>
                        <CategoryChip active={category === "all"} onClick={() => setCategory("all")}>
                          {t("booking.allCategories")}
                        </CategoryChip>
                        {(catalog.categories ?? []).map((item: any) => (
                          <CategoryChip
                            key={item.id}
                            active={category === item.id}
                            onClick={() => setCategory(item.id)}
                          >
                            {item.name_ar || item.name}
                          </CategoryChip>
                        ))}
                      </div>

                      {visibleCategories.length ? (
                        <div style={{ display: "grid", gap: "1.5rem" }}>
                          {visibleCategories.map((group: any) => {
                            const groupServices = (catalog.services ?? []).filter(
                              (service: any) => service.category_id === group.id,
                            );
                            if (!groupServices.length) return null;

                            return (
                              <div key={group.id}>
                                <h2
                                  id="step-services"
                                  className="sk-faint"
                                  style={{ fontSize: "0.76rem", letterSpacing: "0.08em", margin: "0 0 0.6rem" }}
                                >
                                  {group.name_ar || group.name}
                                </h2>
                                <div style={{ display: "grid", gap: "0.5rem" }}>
                                  {groupServices.map((service: any) => {
                                    const selected = form.services.some(
                                      (item) => item.service_id === service.id,
                                    );
                                    return (
                                      <button
                                        key={service.id}
                                        type="button"
                                        onClick={() => toggleService(service.id)}
                                        aria-pressed={selected}
                                        className="sk-pitem"
                                      >
                                        <span className="sk-check" aria-hidden="true">
                                          {selected ? "✓" : ""}
                                        </span>
                                        <span>
                                          <span className="nm">{service.name_ar || service.name}</span>
                                          <span className="sub" style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                                            <Clock3 size={11} aria-hidden="true" />
                                            {service.duration_minutes ?? service.duration} {t("common.minutes")}
                                          </span>
                                        </span>
                                        <span className="pr">{formatPrice(Number(service.price || 0))}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="sk-muted">{t("booking.noServicesInCategory")}</p>
                      )}
                    </section>
                  ) : null}

                  {/* ── Step 2: barber ──────────────────────────────── */}
                  {step === 2 ? (
                    <section aria-labelledby="step-barber">
                      <h2 id="step-barber" className="sk-sr-only">
                        {t("booking.step.barber")}
                      </h2>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
                          gap: "0.7rem",
                        }}
                      >
                        <BarberCard
                          selected={form.barber_id === null}
                          onClick={() => onBarberChange(null)}
                          label={t("booking.anyBarber")}
                          caption={t("booking.anyBarberCaption")}
                          fallback={<User size={26} aria-hidden="true" />}
                        />
                        {(catalog.barbers ?? []).map((barber: any) => (
                          <BarberCard
                            key={barber.id}
                            selected={form.barber_id === barber.id}
                            onClick={() => onBarberChange(barber.id)}
                            label={barber.display_name || t("booking.anyBarber")}
                            caption={barber.job_title || undefined}
                            fallback={<User size={26} aria-hidden="true" />}
                            image={resolveAssetUrl(barber.profile_image_url)}
                          />
                        ))}
                      </div>
                    </section>
                  ) : null}

                  {/* ── Step 3: slot ────────────────────────────────── */}
                  {step === 3 ? (
                    <section aria-labelledby="step-slot" style={{ display: "grid", gap: "1.5rem" }}>
                      <h2 id="step-slot" className="sk-sr-only">
                        {t("booking.step.schedule")}
                      </h2>

                      <div className="sk-field" style={{ maxWidth: "20rem" }}>
                        <label htmlFor="booking-date">{t("booking.pickDate")}</label>
                        <input
                          id="booking-date"
                          type="date"
                          value={form.appointment_date}
                          min={new Date().toISOString().slice(0, 10)}
                          max={new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)}
                          onChange={(event) => onDateChange(event.target.value)}
                          style={{ colorScheme: theme.isDark ? "dark" : "light" }}
                        />
                      </div>

                      {!form.appointment_date ? (
                        <p className="sk-muted">{t("booking.pickDateFirst")}</p>
                      ) : slotsLoading ? (
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(90px, 1fr))", gap: "0.5rem" }}>
                          {Array.from({ length: 8 }, (_, index) => (
                            <div key={index} className="skeleton-shimmer" style={{ height: "2.8rem", borderRadius: "var(--sk-r-sm)" }} />
                          ))}
                        </div>
                      ) : !slots.length ? (
                        <p style={{ color: "var(--sk-stop)" }}>{t("booking.noSlots")}</p>
                      ) : (
                        <div style={{ display: "grid", gap: "1.2rem" }}>
                          {(
                            [
                              ["booking.slots.morning", slotBands.morning],
                              ["booking.slots.afternoon", slotBands.afternoon],
                              ["booking.slots.evening", slotBands.evening],
                            ] as const
                          )
                            .filter(([, list]) => list.length)
                            .map(([labelKey, list]) => (
                              <div key={labelKey}>
                                <h3
                                  className="sk-faint"
                                  style={{ fontSize: "0.72rem", letterSpacing: "0.08em", margin: "0 0 0.5rem" }}
                                >
                                  {t(labelKey)}
                                </h3>
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(90px, 1fr))", gap: "0.5rem" }}>
                                  {list.map((slot) => (
                                    <button
                                      key={slot}
                                      type="button"
                                      onClick={() => patch({ appointment_time: slot })}
                                      aria-pressed={form.appointment_time === slot}
                                      className="sk-slot"
                                      style={{ padding: "0.7rem", borderRadius: "var(--sk-r-sm)", fontSize: "0.82rem" }}
                                    >
                                      {time12(slot)}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                        </div>
                      )}
                    </section>
                  ) : null}

                  {/* ── Step 4: details ─────────────────────────────── */}
                  {step === 4 ? (
                    <section aria-labelledby="step-details">
                      <h2 id="step-details" className="sk-sr-only">
                        {t("booking.step.details")}
                      </h2>
                      <div
                        style={{
                          display: "grid",
                          gap: "1rem",
                          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                        }}
                      >
                        <Field
                          id="first-name"
                          label={t("booking.field.firstName")}
                          value={form.first_name}
                          onChange={(value) => patch({ first_name: value })}
                        />
                        <Field
                          id="last-name"
                          label={t("booking.field.lastName")}
                          value={form.last_name}
                          onChange={(value) => patch({ last_name: value })}
                        />
                        <Field
                          id="phone"
                          label={t("booking.field.phone")}
                          value={form.phone}
                          onChange={(value) => patch({ phone: value })}
                          type="tel"
                          inputMode="tel"
                          ltr
                          required
                        />
                        <Field
                          id="email"
                          label={t("booking.field.email")}
                          hint={t("common.optional")}
                          value={form.email}
                          onChange={(value) => patch({ email: value })}
                          type="email"
                          inputMode="email"
                          ltr
                        />
                      </div>

                      <div className="sk-field" style={{ marginTop: "1rem" }}>
                        <label htmlFor="notes">
                          {t("booking.field.notes")}{" "}
                          <span style={{ fontWeight: 400 }}>({t("common.optional")})</span>
                        </label>
                        <textarea
                          id="notes"
                          value={form.notes}
                          onChange={(event) => patch({ notes: event.target.value })}
                          rows={4}
                        />
                      </div>
                    </section>
                  ) : null}

                  {/* ── Nav ────────────────────────────────────────── */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.75rem",
                      borderTop: "1px solid var(--sk-line)",
                      marginTop: "1.6rem",
                      paddingTop: "1.2rem",
                      flexWrap: "wrap",
                    }}
                  >
                    {step > 1 ? (
                      <button type="button" className="sk-btn sk-btn-soft" onClick={back}>
                        {t("common.back")}
                      </button>
                    ) : (
                      <span />
                    )}

                    {step < 4 ? (
                      <button type="button" className="sk-btn sk-btn-primary" onClick={next}>
                        {t(
                          step === 1
                            ? "booking.nextToBarber"
                            : step === 2
                              ? "booking.nextToSchedule"
                              : "booking.nextToDetails",
                        )}
                        <ChevronLeft size={16} aria-hidden="true" className="rtl-flip" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="sk-btn sk-btn-primary"
                        onClick={submit}
                        disabled={submitting}
                      >
                        {submitting ? t("booking.submitting") : t("booking.submit")}
                      </button>
                    )}
                  </div>
                </div>

                {/* ── Summary ───────────────────────────────────────── */}
                <aside>
                  <div className="sk-panel" style={{ position: "sticky", top: "1rem" }}>
                    <div className="sk-panel-head">
                      <h2>{t("booking.summaryHeading")}</h2>
                      <span>
                        {selectedServices.length} {t("common.services")}
                      </span>
                    </div>
                    <div className="sk-summary">
                      <SummaryRow label={t("booking.summary.barber")} value={barberName} />
                      <SummaryRow
                        label={t("booking.summary.date")}
                        value={form.appointment_date || "—"}
                      />
                      <SummaryRow
                        label={t("booking.summary.time")}
                        value={form.appointment_time ? time12(form.appointment_time) : "—"}
                      />
                      <SummaryRow
                        label={t("booking.durationEstimate")}
                        value={duration ? `${duration} ${t("common.minutes")}` : "—"}
                      />

                      <div style={{ borderTop: "1px dashed var(--sk-line)", paddingTop: "0.7rem" }}>
                        {selectedServices.length ? (
                          selectedServices.map((service: any) => (
                            <div
                              key={service.id}
                              className="sk-srow"
                              style={{ border: 0, padding: "0.15rem 0" }}
                            >
                              <span
                                style={{
                                  maxWidth: "65%",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {service.name_ar || service.name}
                              </span>
                              <b>{formatPrice(Number(service.price || 0))}</b>
                            </div>
                          ))
                        ) : (
                          <p className="sk-faint" style={{ fontSize: "0.78rem", margin: 0 }}>
                            {t("booking.cartEmpty")}
                          </p>
                        )}
                      </div>

                      <div className="sk-stot">
                        <span>{t("booking.summary.total")}</span>
                        <b>
                          {formatPrice(total)} {currency}
                        </b>
                      </div>

                      {business.address || business.shop_phone || business.shopPhone ? (
                        <div
                          style={{
                            display: "grid",
                            gap: "0.4rem",
                            fontSize: "0.78rem",
                            color: "var(--sk-ink-2)",
                            borderTop: "1px solid var(--sk-line)",
                            paddingTop: "0.7rem",
                          }}
                        >
                          {business.address ? (
                            <span style={{ display: "flex", gap: "0.4rem", alignItems: "flex-start" }}>
                              <MapPin size={14} aria-hidden="true" /> {business.address}
                            </span>
                          ) : null}
                          {business.shop_phone || business.shopPhone ? (
                            <span style={{ display: "flex", gap: "0.4rem", alignItems: "flex-start" }}>
                              <Phone size={14} aria-hidden="true" />
                              <span dir="ltr">{business.shop_phone || business.shopPhone}</span>
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                      <span className="sk-snote">✓ {t("sk.noCardNeeded")}</span>
                    </div>
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

/* ── Pieces ──────────────────────────────────────────────────────────── */

function CategoryChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className="sk-chip">
      {children}
    </button>
  );
}

function BarberCard({
  selected,
  onClick,
  label,
  caption,
  image,
  fallback,
}: {
  selected: boolean;
  onClick: () => void;
  label: string;
  caption?: string;
  image?: string | null;
  fallback: React.ReactNode;
}) {
  // A stored path whose file is gone is a truthy URL that answers 404, so the
  // `<img>` would render as a broken image rather than the initial fallback.
  const [photoBroken, setPhotoBroken] = useState(false);
  const showPhoto = Boolean(image) && !photoBroken;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className="sk-card"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "0.75rem",
        textAlign: "center",
        borderColor: selected ? "var(--sk-accent)" : undefined,
        background: selected ? "var(--sk-wash)" : undefined,
        boxShadow: selected ? "0 0 0 1px var(--sk-accent) inset" : undefined,
      }}
    >
      <span
        style={{
          width: "5rem",
          height: "5rem",
          borderRadius: "50%",
          overflow: "hidden",
          display: "grid",
          placeItems: "center",
          border: `1px solid ${selected ? "var(--sk-accent)" : "var(--sk-line)"}`,
          color: selected ? "var(--sk-accent)" : "var(--sk-faint)",
          background: "var(--sk-card)",
          flex: "none",
        }}
      >
        {showPhoto ? (
          <img
            src={image as string}
            alt=""
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
            loading="lazy"
            decoding="async"
            onError={() => setPhotoBroken(true)}
          />
        ) : (
          fallback
        )}
      </span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 700, fontSize: "0.85rem" }}>{label}</span>
        {caption ? (
          <span className="sk-faint" style={{ fontSize: "0.7rem" }}>
            {caption}
          </span>
        ) : null}
      </span>
    </button>
  );
}

function Field({
  id,
  label,
  hint,
  value,
  onChange,
  type = "text",
  inputMode,
  ltr = false,
  required = false,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  inputMode?: "tel" | "email" | "text";
  ltr?: boolean;
  required?: boolean;
}) {
  return (
    <div className="sk-field">
      <label htmlFor={id}>
        {label}
        {required ? <span style={{ color: "var(--sk-accent)" }}> *</span> : null}
        {hint ? <span style={{ fontWeight: 400 }}> — {hint}</span> : null}
      </label>
      <input
        id={id}
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        // Phone numbers and email addresses are LTR runs inside an RTL line;
        // without this the punctuation jumps to the wrong end.
        dir={ltr ? "ltr" : undefined}
        required={required}
      />
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="sk-srow">
      <span>{label}</span>
      <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{value}</b>
    </div>
  );
}
