import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  Contrast,
  Gauge,
  LayoutDashboard,
  MonitorSmartphone,
  Palette,
  RotateCcw,
  Sparkles,
  SunMoon,
  Zap,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  ACCENTS,
  DENSITIES,
  MOTIONS,
  useAppearance,
  type Accent,
} from "@/context/AppearanceContext";
import {
  usePreferences,
  type BarberHomeStyle,
  type ThemePreference,
} from "@/context/PreferencesContext";
import { SettingsSection } from "@/features/settings";
import { cn } from "@/lib/core/utils";

/**
 * Appearance, as a tab of the unified personal-settings page.
 *
 * Every control writes exactly one attribute on <html>; this component paints
 * nothing itself, so changing the look of the whole product stays a one-file
 * operation. Theme is the exception: it is an account preference persisted to
 * the profile, which is why it is the only control with a save round-trip and
 * the only one that can fail.
 *
 * Accent swatch gradients are literal on purpose: a swatch has to show the
 * colour it selects, and resolving it through the live custom property would
 * make all five render the currently-active accent. The human-readable name
 * comes from i18n; only the paint is hardcoded (see the hex allowlist in
 * `design-tokens.test.ts`).
 */
const ACCENT_SWATCH: Record<Accent, { from: string; to: string }> = {
  indigo: { from: "#6366f1", to: "#4338ca" },
  violet: { from: "#8b5cf6", to: "#6d28d9" },
  cyan: { from: "#0ea5e9", to: "#0369a1" },
  emerald: { from: "#10b981", to: "#047857" },
  gold: { from: "#c9a227", to: "#87681a" },
};

const STATUS_PREVIEW = [
  {
    tone: "success",
    value: "1,240",
    frame: "border-success-line bg-success-bg",
    ink: "text-success-content",
  },
  {
    tone: "warning",
    value: "18",
    frame: "border-warning-line bg-warning-bg",
    ink: "text-warning-content",
  },
  {
    tone: "danger",
    value: "3",
    frame: "border-danger-line bg-danger-bg",
    ink: "text-danger-content",
  },
] as const;

/**
 * Arrow-key navigation for a `radiogroup` of buttons.
 *
 * The APG pattern requires one tab stop per group and arrow keys to move
 * between options; without it every swatch becomes its own tab stop and
 * keyboard users have to tab five times through colours. Activation follows
 * focus (automatic activation), which is what native radios do.
 */
function handleRadioKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
  const keys = [
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Home",
    "End",
  ];
  if (!keys.includes(event.key)) return;
  event.preventDefault();

  const group = event.currentTarget.closest('[role="radiogroup"]');
  const radios = Array.from(
    group?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [],
  );
  const current = radios.indexOf(event.currentTarget);
  if (current === -1) return;

  const rtl = document.documentElement.dir === "rtl";
  let next = current;
  if (event.key === "Home") next = 0;
  else if (event.key === "End") next = radios.length - 1;
  else {
    const forward =
      event.key === "ArrowDown" ||
      (rtl ? event.key === "ArrowLeft" : event.key === "ArrowRight");
    next = (current + (forward ? 1 : -1) + radios.length) % radios.length;
  }

  radios[next]?.focus();
  radios[next]?.click();
}

/** Segmented control shared by the density and motion pickers. */
function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  describe,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  describe: (option: T) => { label: string; hint: string };
}) {
  const labelId = useId();
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className="grid gap-2 sm:grid-cols-3"
    >
      <span id={labelId} className="sr-only">
        {label}
      </span>
      {options.map((option) => {
        const { label: optionLabel, hint } = describe(option);
        const selected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onKeyDown={handleRadioKeyDown}
            onClick={() => onChange(option)}
            className={cn(
              "group flex flex-col items-start gap-0.5 rounded-xl border p-3 text-start transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
              selected
                ? "border-accent-500 bg-accent-500/10"
                : "border-line bg-surface hover:border-line-strong hover:bg-surface-hover",
            )}
          >
            <span className="flex w-full items-center justify-between gap-2">
              <span
                className={cn(
                  "text-title-sm",
                  selected ? "text-content" : "text-content-secondary",
                )}
              >
                {optionLabel}
              </span>
              {selected ? (
                <Check
                  className="size-4 shrink-0 text-accent-600 dark:text-accent-400"
                  aria-hidden="true"
                />
              ) : null}
            </span>
            <span className="text-body-xs text-content-tertiary">{hint}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Local-only barber home variants (no backend schema entry for these). */
const BARBER_HOME_STYLE_OPTIONS: readonly BarberHomeStyle[] = [
  "enterprise",
  "premium",
];

export function AppearanceTab() {
  const { t } = useTranslation("appearance");
  // Labels live in the dashboards namespace so this control adds no new
  // locale file and stays beside the keys the barber home itself uses.
  const { t: td } = useTranslation("dashboards");
  const {
    accent,
    density,
    motion,
    highContrast,
    setAccent,
    setDensity,
    setMotion,
    setHighContrast,
    reset,
    prefersReducedMotion,
  } = useAppearance();
  const {
    theme,
    resolvedTheme,
    loading: preferencesLoading,
    setTheme,
    barberHomeStyle,
    setBarberHomeStyle,
  } = usePreferences();

  const [themeSaving, setThemeSaving] = useState(false);
  const [themeSaveFailed, setThemeSaveFailed] = useState(false);

  // Reset covers the device-local axes only. Theme is an account preference
  // that follows the person across devices, so a "reset appearance" button
  // must not silently flip it; that is a separate, explicit choice.
  const isDefault =
    accent === "indigo" &&
    density === "comfortable" &&
    motion === "normal" &&
    !highContrast;

  const changeTheme = async (next: ThemePreference) => {
    if (next === theme || themeSaving) return;
    setThemeSaving(true);
    setThemeSaveFailed(false);
    const saved = await setTheme(next);
    setThemeSaving(false);
    if (!saved) setThemeSaveFailed(true);
  };

  const themeOptions = [
    { id: "light" as const, swatch: "bg-zinc-50" },
    { id: "dark" as const, swatch: "bg-zinc-950" },
    { id: "system" as const, swatch: "bg-gradient-to-r from-zinc-50 to-zinc-950" },
  ];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-title-lg text-content">{t("title")}</h2>
          <p className="text-body-sm text-content-secondary">{t("subtitle")}</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={reset}
          disabled={isDefault}
          className="gap-2"
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          {t("reset")}
        </Button>
      </header>

      <SettingsSection
        id="appearance-theme"
        icon={SunMoon}
        title={t("sections.theme.title")}
        subtitle={t("sections.theme.description")}
      >
        <div
          role="radiogroup"
          aria-label={t("sections.theme.title")}
          className="grid gap-2 sm:grid-cols-3"
        >
          {themeOptions.map((option) => {
            const selected = theme === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onKeyDown={handleRadioKeyDown}
                onClick={() => void changeTheme(option.id)}
                // Until the profile preference loads, the local default is
                // `system`; enabling the radios in that window would make a
                // click on "System" indistinguishable from the current value
                // and silently drop the save.
                disabled={themeSaving || preferencesLoading}
                className={cn(
                  "flex items-center gap-3 rounded-xl border p-3 text-start transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-60",
                  selected
                    ? "border-accent-500 bg-accent-500/10"
                    : "border-line bg-surface hover:border-line-strong hover:bg-surface-hover",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-9 shrink-0 rounded-md border border-line",
                    option.swatch,
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-title-sm text-content">
                    {t(`sections.theme.${option.id}`)}
                  </span>
                  <span className="block text-body-xs text-content-tertiary">
                    {t(`sections.theme.${option.id}Hint`)}
                  </span>
                </span>
                {selected ? (
                  <Check
                    className="size-4 shrink-0 text-accent-600 dark:text-accent-400"
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
        {theme === "system" ? (
          <p role="status" className="text-body-xs text-content-tertiary">
            {t(
              resolvedTheme === "dark"
                ? "sections.theme.systemActiveDark"
                : "sections.theme.systemActiveLight",
            )}
          </p>
        ) : null}
        {themeSaving ? (
          <p role="status" className="text-body-xs text-content-tertiary">
            {t("savingTheme")}
          </p>
        ) : null}
        {themeSaveFailed ? (
          <p role="alert" className="text-body-xs text-danger-content">
            {t("saveFailed")}
          </p>
        ) : null}
      </SettingsSection>

      {/* Design B (premium) is a local-only layout choice: the labels live in
          the dashboards namespace because they describe the barber home, and
          the value never leaves this device (no `/preferences` field). */}
      <SettingsSection
        id="appearance-barber-home"
        icon={LayoutDashboard}
        title={td("barber.homeStyle.title")}
        subtitle={td("barber.homeStyle.description")}
      >
        <Segmented
          label={td("barber.homeStyle.title")}
          options={BARBER_HOME_STYLE_OPTIONS}
          value={barberHomeStyle}
          onChange={setBarberHomeStyle}
          describe={(option) => ({
            label: td(`barber.homeStyle.${option}`),
            hint: td(`barber.homeStyle.${option}Hint`),
          })}
        />
      </SettingsSection>

      <SettingsSection
        id="appearance-accent"
        icon={Palette}
        title={t("sections.accent.title")}
        subtitle={t("sections.accent.description")}
      >
        <div
          role="radiogroup"
          aria-label={t("sections.accent.title")}
          className="flex flex-wrap gap-3"
        >
          {ACCENTS.map((option) => {
            const swatch = ACCENT_SWATCH[option];
            const selected = option === accent;
            const label = t(`accents.${option}`);
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onKeyDown={handleRadioKeyDown}
                onClick={() => setAccent(option)}
                className="group flex flex-col items-center gap-1.5 rounded-xl p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-11 items-center justify-center rounded-lg transition-transform duration-base",
                    selected
                      ? "ring-2 ring-accent-500 ring-offset-2 ring-offset-[var(--surface-canvas)]"
                      : "group-hover:scale-105",
                  )}
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${swatch.from}, ${swatch.to})`,
                  }}
                >
                  {selected ? (
                    <Check className="size-5 text-white drop-shadow" />
                  ) : null}
                </span>
                <span className="text-body-xs font-semibold text-content-tertiary group-hover:text-content-secondary">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection
        id="appearance-density"
        icon={Gauge}
        title={t("sections.density.title")}
        subtitle={t("sections.density.description")}
      >
        <Segmented
          label={t("sections.density.title")}
          options={DENSITIES}
          value={density}
          onChange={setDensity}
          describe={(option) => ({
            label: t(`densityOptions.${option}`),
            hint: t(`densityOptions.${option}Hint`),
          })}
        />
      </SettingsSection>

      <SettingsSection
        id="appearance-motion"
        icon={Zap}
        title={t("sections.motion.title")}
        subtitle={t("sections.motion.description")}
      >
        <Segmented
          label={t("sections.motion.title")}
          options={MOTIONS}
          value={motion}
          onChange={setMotion}
          describe={(option) => ({
            label: t(`motionOptions.${option}`),
            hint: t(`motionOptions.${option}Hint`),
          })}
        />
        {prefersReducedMotion ? (
          <p
            role="status"
            className="flex items-start gap-2 rounded-lg border border-info-line bg-info-bg px-3 py-2 text-body-xs text-info-content"
          >
            <MonitorSmartphone
              className="mt-px size-4 shrink-0"
              aria-hidden="true"
            />
            {t("motionSystemOverride")}
          </p>
        ) : null}
      </SettingsSection>

      <SettingsSection
        id="appearance-contrast"
        icon={Contrast}
        title={t("sections.contrast.title")}
        subtitle={t("sections.contrast.description")}
      >
        <div className="flex items-center justify-between gap-4 rounded-xl border border-line p-3.5">
          <span className="min-w-0">
            <span className="block text-title-sm text-content">
              {t("sections.contrast.title")}
            </span>
            <span className="block text-body-xs text-content-tertiary">
              {t("sections.contrast.hint")}
            </span>
          </span>
          <Switch
            checked={highContrast}
            onCheckedChange={setHighContrast}
            aria-label={t("sections.contrast.label")}
          />
        </div>
      </SettingsSection>

      <SettingsSection
        id="appearance-preview"
        icon={Sparkles}
        title={t("sections.preview.title")}
        subtitle={t("sections.preview.description")}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm">{t("previewButtons.primary")}</Button>
          <Button size="sm" variant="secondary">
            {t("previewButtons.secondary")}
          </Button>
          <Button size="sm" variant="ghost">
            {t("previewButtons.ghost")}
          </Button>
          <span className="badge badge-success">
            {t("previewBadges.success")}
          </span>
          <span className="badge badge-warning">
            {t("previewBadges.warning")}
          </span>
          <span className="badge badge-danger">{t("previewBadges.danger")}</span>
          <span className="badge badge-info">{t("previewBadges.info")}</span>
          <span className="badge badge-muted">
            {t("previewBadges.neutral")}
          </span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {STATUS_PREVIEW.map((item) => (
            <div
              key={item.tone}
              className={`rounded-lg border p-3 ${item.frame}`}
            >
              <p className={`text-body-xs font-semibold ${item.ink}`}>
                {t(`previewStatus.${item.tone}`)}
              </p>
              <p className="numeric mt-1 text-title-lg text-content">
                {item.value}
              </p>
            </div>
          ))}
        </div>
      </SettingsSection>
    </div>
  );
}

export default AppearanceTab;
