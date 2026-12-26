# MASTER — Salon Management Pro Design System

> **Status:** Active source of truth for AI-assisted UI work (ui-ux-pro-max retrieval).
> **Authority chain:** `PRODUCT.md` (business rules) → `DESIGN.md` v2.0 (full contract) → this file (retrieval digest) → `frontend/src/styles/tokens.css` + `frontend/tailwind.config.js` (actual values).
> **Page overrides:** check `design-system/salon-management-pro/pages/<page>.md` first. If it exists, its rules override this Master for that page.

---

## 1) Product Snapshot

- **Product:** Arabic-first salon management ERP (owner / manager / cashier / barber / accountant) + separately deployed public booking site.
- **Platform:** Web (Vite + React 18 + TypeScript + Tailwind), optional Electron wrapper. Not a native/mobile app — mobile-only rules (safe areas, touch targets ≥44pt, Dynamic Type) do NOT apply to the ERP.
- **Languages:** Arabic (RTL, default) + English (LTR). Every screen must work in both directions.

## 2) Identity — "Royal OS / Modern Tech"

Premium, Arabic-first salon operating system. Dark-leaning, indigo-accented, editorial.

Three surfaces with different characters:

| Surface | Character | Location |
| --- | --- | --- |
| ERP (front desk + back office) | Dense data, tables, cards, charts, RTL-first | `frontend/src/pages/**` |
| Public site | Light default, editorial, marketing-focused | `public-site/` |
| Mockups | Static HTML explorations | root `DESIGN_MOCKUP*.html` |

## 3) Color System

### Accent (swappable via `[data-accent]`)

`indigo` (default) · `violet` · `cyan` · `emerald` · `gold`

Default indigo ramp (from `tokens.css`): 500 `#4f52e3`, 600 `#4f46e5`, 700 `#4338ca`.

### Neutral & status ramps

- **Zinc** — neutral (cool, tuned for long reading sessions)
- **Emerald** — success · **Amber** — warning · **Rose** — danger · **Sky** — info
- Status tokens are Okabe-Ito derived (colour-blind safe): `success` / `warning` / `danger` / `info` / `neutral`, each with `bg` / `content` / `line` variants.

### Semantic tokens (the ONLY layer components may consume)

Surfaces: `canvas` `sunken` `raised` `overlay` `glass` `inset`
Content: `content` `content-secondary` `content-tertiary` `content-disabled` `content-accent`
Lines: `line` `line-subtle` `line-strong` `line-accent` + `glow`

v1 legacy aliases (`background`, `foreground`, `card`, `soft`, `elevated`, `muted`, `primary`, `border`…) still exist in 365 unmigrated files — do not extend them in new code.

### Theme

- Light: `data-theme="light"` (default). Dark: `data-theme="dark"` + `.dark` class — always set together.
- All colours resolve through CSS variables; test contrast in BOTH themes independently (body text ≥4.5:1, non-text UI ≥3:1).

## 4) Typography

| Token | Stack | Usage |
| --- | --- | --- |
| `font-sans` | IBM Plex Sans Arabic → Alexandria → Cairo → system-ui | Body (Arabic primary) |
| `font-display` | Alexandria → IBM Plex Sans Arabic → system-ui | Headings, titles |
| `font-mono` | JetBrains Mono → ui-monospace → Menlo | Code, numbers, tabular data |

- Fluid scale: `display-2xl` → `body-xs` → `label-sm` (full table in `DESIGN.md` §4).
- Arabic needs larger line-height (1.5–1.6) than English (1.3–1.4).
- Public-site editorial serif direction: see `pages/public-site.md`.

## 5) Spacing & Density

- 4px base unit. Semantic: `section` (4rem), `subsection` (2.5rem), `gutter` (1.5rem), `tight` (0.5rem), `tighter` (0.25rem).
- Density dials via `[data-density]`: `compact` (dense ERP work, ≈8/10 on the ui-ux-pro-max density scale → 8–32px scale for table/cell rhythm) · `comfortable` (default) · `spacious`.
- Control heights: `control-sm` (2rem), `control-lg` (3rem); `control` varies by density.
- Public/marketing pages: prefer `spacious` feel (24–96px section rhythm).

## 6) Radius / Elevation / Z-Index

- Radius: `xs` chips → `sm` buttons/inputs → `md` cards → `lg` modals → `2xl/3xl` heroes/containers → `pill` badges.
- Elevation: `none` / `soft` (cards) / `elev2` (dropdowns) / `premium` (modals) / `elev4` (toasts) / `accent` glow (primary CTAs) / `inner-top`.
- Z-index: named tokens only (`base` `raised` `sticky` `drawer` `overlay` `modal` `popover` `tooltip` `toast`) — never `z-[9999]`.

## 7) Motion

- Easing: `smooth` (default), `snappy` (interactive), `standard` (symmetric).
- Durations: `fast` (micro), `base` (standard), `slow` (page). Hover/transitions 150–300ms; shadows/elevation modern and soft.
- Preference via `[data-motion]`: `reduced` (accessibility) · `normal` · `rich`.
- Rules: exit faster than enter; `prefers-reduced-motion` + `[data-motion="reduced"]` must both disable non-essential motion; auto-rotating content (carousels, tickers) needs pause/stop controls and stops on focus/hover.

## 8) Component Patterns (ERP)

- **Page shell:** every page uses `<PageShell>` + optional `<PageHeader>` (title, subtitle, badge, icon, actions).
- **Cards:** `rounded-2xl/3xl`, `bg-card`, `border border-border`, `shadow-sm`/`shadow-premium`, hover `hover:border-accent/40 hover:shadow-md`.
- **Buttons:** variants `primary` `secondary` `outline` `ghost` `danger(dSoft)` `success(Soft)` `warning(Soft)` `premium` `gold`; sizes `sm` `md` `lg` `icon`; logical padding (`ms-*`/`me-*` for icons).
- **Inputs:** `h-12 rounded-xl bg-soft border-border/60`; focus `focus:border-accent focus:ring-0`; RTL search icon `pe-11`.
- **Tables:** `text-start`/`text-end` (logical); row hover highlighting; numeric columns tabular-nums via `font-mono`.
- **Empty/loading:** `<EmptyState>` and `<LoadingState variant="page">` + skeletons.
- **Dialogs:** `rounded-2xl/3xl`, `max-w-md→2xl`, icon + title + description header, cancel/confirm footer.

## 9) i18n & RTL Rules (mandatory)

1. Every user-facing string via `t("namespace.key")` — no hardcoded Arabic/English.
2. Logical properties only: `ms-*` `me-*` `ps-*` `pe-*` `border-s-*` `border-e-*` `start-*` `end-*`. Physical `ml/mr/pl/pr/border-l/border-r` are banned by `rtl-logical-spacing.test.ts`.
3. Dates: `i18n.language === "ar" ? "ar-EG" : "en-US"` — never hardcode.
4. Numbers: Arabic numerals (٠١٢٣٤٥٦٧٨٩) in Arabic mode, Western digits in English mode.

## 10) ERP Patterns (ui-ux-pro-max: Data-Dense Dashboard, density 8/10)

- KPI cards + multiple widgets + data tables, minimal padding, grid layout, maximum data visibility.
- Effects that belong here: hover tooltips, row highlighting, chart zoom on click, smooth filter animations, data-loading spinners/skeletons.
- **Avoid:** ornate decoration on data screens; tables without filtering/sorting.

## 11) Anti-Patterns (global)

- ❌ Emoji as structural icons (use Phosphor `@phosphor-icons/react` or Heroicons; decorative icons get `aria-hidden="true"`, icon controls get accessible names).
- ❌ Hardcoded per-screen hex values — semantic tokens only.
- ❌ Bright neon colors; harsh/bouncy animations in professional contexts.
- ❌ Mixing filled + outline icons at the same hierarchy level; arbitrary icon sizes (define tokens).
- ❌ Layout-shifting hover/press states (no jitter).
- ❌ Physical direction utilities (see §9).

## 12) Pre-Delivery Checklist (web scope)

- [ ] No emojis as icons; one consistent icon family; `cursor-pointer` on clickables
- [ ] Hover/press states with smooth 150–300ms transitions, no layout shift
- [ ] Text contrast ≥4.5:1 in BOTH light and dark themes (check independently)
- [ ] Focus states visible for keyboard nav; focus order matches visual order
- [ ] `prefers-reduced-motion` respected (+ `[data-motion]` dial)
- [ ] Responsive: 375px, 768px, 1024px, 1440px; RTL and LTR both verified
- [ ] Logical properties only; i18n keys for every string
- [ ] Color never the only indicator (status also has text/icon)
