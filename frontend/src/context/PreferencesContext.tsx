import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import api from "@/services/api";
import { needsTwoFactorEnrollment } from "@/lib/auth/twoFactorEnrollment";
import { useAuth } from "@/context/AuthContext";
import { SocketContext } from "@/context/SocketContext";
import i18n, { applyDocumentDirection } from "@/i18n";

/** The theme actually painted. Tokens and Tailwind only understand these two. */
export type ThemeName = "light" | "dark";
/** The persisted choice. `system` resolves through the OS preference. */
export type ThemePreference = ThemeName | "system";
export type LanguageCode = "ar" | "en";
/** Design variant of the barber home. Enterprise is the default, premium is opt-in. */
export type BarberHomeStyle = "enterprise" | "premium";

export interface Preferences {
  language: LanguageCode;
  theme: ThemePreference;
  notifications_enabled: boolean;
  /**
   * Barber home layout. LOCAL-ONLY: the backend `/preferences` schema does not
   * have this field, so it is never sent in PUT/GET payloads — it lives in
   * localStorage (`barberHomeStyle`) and is merged onto the server response.
   * Keeping it out of the PUT payload means a profile save cannot be rejected
   * by the strict schema for an unknown key.
   */
  barberHomeStyle: BarberHomeStyle;
}

export type PreferencesUpdate =
  | Partial<Preferences>
  | ((prev: Preferences) => Partial<Preferences>);

export interface PreferencesContextValue {
  preferences: Preferences;
  darkMode: boolean;
  /** Persisted choice, which may be `system`. */
  theme: ThemePreference;
  /** Painted theme after resolving `system` against the OS. */
  resolvedTheme: ThemeName;
  /** Barber home design variant; local to this device, never sent to the API. */
  barberHomeStyle: BarberHomeStyle;
  /** Switches the barber home variant (local-only, no server round-trip). */
  setBarberHomeStyle: (style: BarberHomeStyle) => void;
  loading: boolean;
  saving: boolean;
  error: string;
  setPreferences: (next: PreferencesUpdate) => void;
  loadPreferences: () => Promise<void>;
  updatePreferences: (
    payload: Partial<Preferences>,
  ) => Promise<Preferences | null>;
  resetPreferencesToDefault: () => void;
  setTheme: (theme: ThemePreference) => Promise<Preferences | null>;
  toggleTheme: () => Promise<Preferences | null>;
  setLanguage: (language: LanguageCode) => Promise<Preferences | null>;
  toggleLanguage: () => Promise<Preferences | null>;
}

interface ApiErrorShape {
  response?: {
    status?: number;
    data?: {
      detail?: unknown;
    };
  };
}

const DEFAULT_PREFERENCES: Preferences = {
  language: "ar",
  theme: "dark",
  notifications_enabled: true,
  barberHomeStyle: "enterprise",
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

const THEME_PREFERENCES: readonly ThemePreference[] = [
  "light",
  "dark",
  "system",
];

const BARBER_HOME_STYLES: readonly BarberHomeStyle[] = [
  "enterprise",
  "premium",
];

function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === "string" &&
    (THEME_PREFERENCES as readonly string[]).includes(value)
  );
}

function isBarberHomeStyle(value: unknown): value is BarberHomeStyle {
  return (
    typeof value === "string" &&
    (BARBER_HOME_STYLES as readonly string[]).includes(value)
  );
}

/**
 * Local-only device choice for the barber home. Unlike theme/language this is
 * not part of the account profile: reading a bad value must fall back quietly
 * rather than turning into an invalid PUT payload.
 */
function getStoredBarberHomeStyle(): BarberHomeStyle | null {
  if (typeof window === "undefined") return null;
  const stored = localStorage.getItem("barberHomeStyle");
  return isBarberHomeStyle(stored) ? stored : null;
}

function persistBarberHomeStyle(style: BarberHomeStyle): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem("barberHomeStyle", style);
  } catch {
    /* storage unavailable (private mode) — the in-memory value still works */
  }
}

function systemTheme(): ThemeName {
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function resolveThemePreference(preference: ThemePreference): ThemeName {
  return preference === "system" ? systemTheme() : preference;
}

/**
 * Reads the theme choice this device last used, or null when the user has
 * never chosen one. `null` means "nothing chosen yet", which is distinct from
 * "chose system" — see `resolvePreference`.
 */
function getStoredThemePreference(): ThemePreference | null {
  if (typeof window === "undefined") return null;
  const stored = localStorage.getItem("theme");
  return isThemePreference(stored) ? stored : null;
}

/**
 * Paint value for the not-yet-loaded fallbacks. Deliberately the *resolved*
 * OS theme, never the literal `system`: `applyTheme` persists what it paints,
 * so falling back to `system` would manufacture an explicit choice that then
 * outranks the profile on load — and makes a later click on "System" look
 * like re-selecting the current value, silently dropping the save.
 */
function fallbackThemePreference(): ThemePreference {
  return getStoredThemePreference() ?? systemTheme();
}

/**
 * Reads the language this device last used.
 *
 * Returns `null` when the user has never chosen, which is distinct from
 * "chose Arabic". That distinction is what stops the server round-trip from
 * silently reverting a deliberate switch back to the profile default: see
 * `resolveLanguage` below.
 */
function getStoredLanguage(): LanguageCode | null {
  if (typeof window === "undefined") return null;
  const stored = localStorage.getItem("language");
  return stored === "ar" || stored === "en" ? stored : null;
}

/**
 * Reconciles a device preference with the one on the profile.
 *
 * The device value wins whenever the user has made an explicit choice on this
 * browser, because that is the newer intent — they picked it *after* the
 * profile was last written. The profile only seeds a device that has never
 * been configured, which is what makes a fresh login on a new machine adopt
 * the settings the user already chose elsewhere.
 *
 * Without this, `GET /preferences` returned the server defaults on every load
 * and overwrote the stored values, so both switches reverted on each reload:
 * the locale appeared to work for the length of the session and then snapped
 * back to `rtl`, and the theme flipped to dark regardless of the choice.
 */
function resolvePreference<T extends string>(
  serverValue: T,
  storedValue: T | null,
  allowed: readonly T[],
): T {
  return storedValue && (allowed as readonly string[]).includes(storedValue)
    ? storedValue
    : serverValue;
}

function normalizePreferences(
  data: Partial<Preferences> & Record<string, unknown> = {},
): Preferences {
  return {
    language: data.language === "en" ? "en" : "ar",
    theme: isThemePreference(data.theme) ? data.theme : "dark",
    notifications_enabled:
      typeof data.notifications_enabled === "boolean"
        ? data.notifications_enabled
        : true,
    // A server response will not carry this local-only field: default here and
    // let the caller overlay the device value when hydrating/updating.
    barberHomeStyle: isBarberHomeStyle(data.barberHomeStyle)
      ? data.barberHomeStyle
      : DEFAULT_PREFERENCES.barberHomeStyle,
  };
}

function applyTheme(theme: ThemePreference): void {
  if (typeof document === "undefined") return;

  const safePreference: ThemePreference = isThemePreference(theme)
    ? theme
    : "dark";
  const safeTheme = resolveThemePreference(safePreference);
  const root = document.documentElement;

  root.setAttribute("data-theme", safeTheme);
  root.classList.toggle("dark", safeTheme === "dark");
  root.classList.toggle("light", safeTheme === "light");
  root.style.colorScheme = safeTheme;

  document.body?.setAttribute("data-theme", safeTheme);
  document.body?.classList.toggle("dark", safeTheme === "dark");
  document.body?.classList.toggle("light", safeTheme === "light");

  // Persist the *choice*, not the resolution: writing the resolved theme here
  // would silently turn a `system` preference into an explicit light/dark on
  // the first paint, and the OS switch would stop having any effect.
  localStorage.setItem("theme", safePreference);
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading, isAuthenticated } = useAuth();

  const socket = useContext(SocketContext);

  const [preferences, setPreferencesState] = useState<Preferences>(() => ({
    ...DEFAULT_PREFERENCES,
    theme: fallbackThemePreference(),
    // Applied before the first paint so an English user never sees a frame of
    // RTL Arabic layout flipping to LTR once preferences resolve.
    language: getStoredLanguage() ?? DEFAULT_PREFERENCES.language,
    barberHomeStyle:
      getStoredBarberHomeStyle() ?? DEFAULT_PREFERENCES.barberHomeStyle,
  }));
  const [loading, setLoading] = useState(() => {
    const storedTheme = localStorage.getItem("theme");
    return !storedTheme; // Only load if we don't have basic theme info
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Track whether the initial theme hydration has completed. The inline script
  // in index.html already sets data-theme on <html> before first paint, so we
  // must not call applyTheme() again on mount — doing so can trigger a style
  // recalculation that reads as a flash. We only apply on *user-initiated*
  // changes (setPreferences, setTheme, loadPreferences after login).
  const themeHydrated = useRef(false);

  // Tracked in state (not read ad-hoc during render) so that flipping the OS
  // appearance while the preference is `system` repaints immediately instead
  // of waiting for the next navigation.
  const [osTheme, setOsTheme] = useState<ThemeName>(() => systemTheme());
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) =>
      setOsTheme(event.matches ? "dark" : "light");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const resolvedTheme: ThemeName =
    preferences.theme === "system" ? osTheme : preferences.theme;
  const darkMode = resolvedTheme === "dark";

  // The document direction has to track the initial language too, not just
  // later updates: the i18n module's boot hook runs before this provider
  // mounts, and it only knows about localStorage.
  useEffect(() => {
    applyDocumentDirection(preferences.language);
  }, [preferences.language]);

  function setPreferences(next: PreferencesUpdate): void {
    setPreferencesState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      const merged = normalizePreferences({ ...prev, ...value });
      applyTheme(merged.theme);
      applyDocumentDirection(merged.language);
      return merged;
    });
  }

  async function loadPreferences() {
    // isAuthenticated already covers both transports: the cookie session in
    // the browser (the user may not have loaded yet) and the Bearer token on
    // file://. Reading localStorage["token"] here only ever saw the latter.
    const storedLanguage = getStoredLanguage();
    if (!isAuthenticated) {
      const localPreferences = {
        ...DEFAULT_PREFERENCES,
        theme: fallbackThemePreference(),
        language: storedLanguage ?? DEFAULT_PREFERENCES.language,
        barberHomeStyle:
          getStoredBarberHomeStyle() ?? DEFAULT_PREFERENCES.barberHomeStyle,
      };
      setPreferencesState(localPreferences);
      applyTheme(localPreferences.theme);
      applyDocumentDirection(localPreferences.language);
      setLoading(false);
      return;
    }

    // An enrolment-only session cannot read preferences (the endpoint answers
    // 403 like every other one), and the local values above are the same ones
    // the request would return for a user who has not overridden anything.
    // Falling back to them keeps the theme and direction correct on the one
    // screen a blocked user has to reach, instead of logging a failed request
    // and rendering with default preferences.
    if (needsTwoFactorEnrollment()) {
      const localPreferences = {
        ...DEFAULT_PREFERENCES,
        theme: fallbackThemePreference(),
        language: storedLanguage ?? DEFAULT_PREFERENCES.language,
        barberHomeStyle:
          getStoredBarberHomeStyle() ?? DEFAULT_PREFERENCES.barberHomeStyle,
      };
      setPreferencesState(localPreferences);
      applyTheme(localPreferences.theme);
      applyDocumentDirection(localPreferences.language);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await api.get("/preferences");
      const serverPreferences = normalizePreferences(response.data || {});
      const nextPreferences: Preferences = {
        ...serverPreferences,
        // A deliberate choice made in this browser outranks the profile.
        language: resolvePreference(
          serverPreferences.language,
          storedLanguage,
          ["ar", "en"],
        ) as LanguageCode,
        theme: resolvePreference(
          serverPreferences.theme,
          getStoredThemePreference(),
          THEME_PREFERENCES,
        ) as ThemePreference,
        // This field has no profile column. The device choice wins; the
        // server-normalized default is only a seed for a fresh browser.
        barberHomeStyle: resolvePreference(
          serverPreferences.barberHomeStyle,
          getStoredBarberHomeStyle(),
          BARBER_HOME_STYLES,
        ),
      };
      // Persist the resolved values so the bootstrap block, i18next's detector
      // and the next boot all agree with the profile instead of re-deriving it.
      localStorage.setItem("language", nextPreferences.language);
      localStorage.setItem("theme", nextPreferences.theme);
      persistBarberHomeStyle(nextPreferences.barberHomeStyle);
      setPreferencesState(nextPreferences);
      applyTheme(nextPreferences.theme);
      applyDocumentDirection(nextPreferences.language);
    } catch (err) {
      console.error("Load preferences error:", err);
      const apiErr = err as ApiErrorShape;
      const localPreferences = {
        ...DEFAULT_PREFERENCES,
        theme: fallbackThemePreference(),
        language: storedLanguage ?? DEFAULT_PREFERENCES.language,
        barberHomeStyle:
          getStoredBarberHomeStyle() ?? DEFAULT_PREFERENCES.barberHomeStyle,
      };
      setPreferencesState(localPreferences);
      applyTheme(localPreferences.theme);
      applyDocumentDirection(localPreferences.language);
      if (apiErr?.response?.status !== 401) {
        setError("تعذر تحميل التفضيلات");
      }
    } finally {
      setLoading(false);
    }
  }

  async function updatePreferences(
    payload: Partial<Preferences>,
  ): Promise<Preferences | null> {
    // `barberHomeStyle` is local-only. Strip it from the PUT body: the backend
    // /preferences schema does not know the key, and a rejected profile save
    // must never break unrelated settings. The device keeps its own copy.
    const { barberHomeStyle: requestedStyle, ...serverPayload } = payload;
    const localStyle = isBarberHomeStyle(requestedStyle)
      ? requestedStyle
      : preferences.barberHomeStyle;
    if (isBarberHomeStyle(requestedStyle)) persistBarberHomeStyle(requestedStyle);

    if (!isAuthenticated) {
      setPreferences(payload);
      return normalizePreferences({
        ...preferences,
        ...payload,
        barberHomeStyle: localStyle,
      });
    }

    setSaving(true);
    setError("");

    try {
      const response = await api.put("/preferences", serverPayload);
      const nextPreferences = {
        ...normalizePreferences(response.data || {}),
        barberHomeStyle: localStyle,
      };
      setPreferencesState(nextPreferences);
      applyTheme(nextPreferences.theme);
      return nextPreferences;
    } catch (err) {
      console.error("Update preferences error:", err);
      const apiErr = err as ApiErrorShape;
      setError(
        apiErr?.response?.status === 401
          ? "يجب تسجيل الدخول أولًا"
          : (apiErr?.response?.data?.detail as string) || "تعذر حفظ التفضيلات",
      );
      return null;
    } finally {
      setSaving(false);
    }
  }

  function resetPreferencesToDefault() {
    const nextPreferences = {
      ...DEFAULT_PREFERENCES,
      theme: fallbackThemePreference(),
      // Like theme, the barber home variant is a device choice: a "reset
      // appearance" action must not silently flip the layout on this browser.
      barberHomeStyle:
        getStoredBarberHomeStyle() ?? DEFAULT_PREFERENCES.barberHomeStyle,
    };
    setPreferencesState(nextPreferences);
    applyTheme(nextPreferences.theme);
  }

  async function setTheme(theme: ThemePreference): Promise<Preferences | null> {
    const nextTheme: ThemePreference = isThemePreference(theme)
      ? theme
      : "dark";
    const nextPreferences: Preferences = { ...preferences, theme: nextTheme };
    setPreferences(nextPreferences);
    return updatePreferences(nextPreferences);
  }

  /** Flips the painted theme, leaving `system` mode for an explicit choice. */
  async function toggleTheme() {
    return setTheme(resolvedTheme === "light" ? "dark" : "light");
  }

  async function setLanguage(
    language: LanguageCode,
  ): Promise<Preferences | null> {
    const nextLanguage: LanguageCode = language === "en" ? "en" : "ar";
    // Apply immediately (i18next + <html> dir/lang + persisted choice) so the
    // UI actually switches even before / without the server round-trip.
    try {
      localStorage.setItem("language", nextLanguage);
    } catch {
      /* storage unavailable (private mode) — non-fatal */
    }
    applyDocumentDirection(nextLanguage);
    void i18n.changeLanguage(nextLanguage).catch(() => undefined);
    const nextPreferences: Preferences = { ...preferences, language: nextLanguage };
    setPreferences(nextPreferences);
    return updatePreferences(nextPreferences);
  }

  async function toggleLanguage() {
    return setLanguage(preferences.language === "ar" ? "en" : "ar");
  }

  /**
   * Switch the barber home variant without touching the profile endpoint.
   * Persists locally first so a reload keeps the choice even if the user has
   * no account session (or the preferences API is down).
   */
  function setBarberHomeStyle(style: BarberHomeStyle): void {
    const next: BarberHomeStyle = isBarberHomeStyle(style)
      ? style
      : DEFAULT_PREFERENCES.barberHomeStyle;
    persistBarberHomeStyle(next);
    setPreferencesState((prev) => ({ ...prev, barberHomeStyle: next }));
  }

  // Appearance must never depend on the realtime connection. Gating this on
  // the socket meant a dropped or still-connecting websocket left the document
  // showing whatever the previous render had, which is how a user ends up
  // staring at a light dashboard after choosing dark.
  // Only apply theme *after* the initial hydration — the inline script in
  // index.html already set data-theme before first paint. Re-applying on mount
  // triggers a redundant style recalculation that can flash.
  useEffect(() => {
    if (!themeHydrated.current) {
      themeHydrated.current = true;
      return;
    }
    // Re-run when the OS flips too (`resolvedTheme` changes while the
    // preference stays `system`), otherwise the page keeps the old paint.
    applyTheme(preferences.theme);
  }, [preferences.theme, resolvedTheme]);

  // Keep i18next + <html> dir/lang aligned with prefs (covers server-loaded
  // language on login / other devices).
  useEffect(() => {
    applyDocumentDirection(preferences.language);
    if ((i18n.language || "").split("-")[0] !== preferences.language) {
      void i18n.changeLanguage(preferences.language).catch(() => undefined);
    }
  }, [preferences.language]);

  useEffect(() => {
    if (authLoading) return;
    void loadPreferences();
  }, [authLoading, isAuthenticated, user?.id]);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      preferences,
      darkMode,
      theme: preferences.theme,
      resolvedTheme,
      barberHomeStyle: preferences.barberHomeStyle,
      setBarberHomeStyle,
      loading,
      saving,
      error,
      setPreferences,
      loadPreferences,
      updatePreferences,
      resetPreferencesToDefault,
      setTheme,
      toggleTheme,
      setLanguage,
      toggleLanguage,
    }),
    [preferences, darkMode, resolvedTheme, loading, saving, error],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const context = useContext(PreferencesContext);
  if (!context) {
    throw new Error("usePreferences must be used within PreferencesProvider");
  }
  return context;
}
