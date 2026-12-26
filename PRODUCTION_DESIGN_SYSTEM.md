# Production Design System — Salon Pro

Status: **Proposed & being applied to the cashbox page first**. Phase 2 targets reports, inventory, and the rest of theArabic/LTR shell.

---

## 1) Problem Statement

The app is Arabic-first and RTL-native, but many surfaces are still style-genera improve spacing, typography, motion, and tokens; visual consistency is especially low on the cashbox page.

## 2) Design Philosophy

**"Royal OS Premium"** — a premium, Arabic-first salon operating system.

1. **Calm authority.** Numbers, transaction rows, and totals are sacred. Use a neutral ramp for the shell, semantic tokens for every state, and a single accent that carries its own meaning.
2. **Bilingual integrity.** The system must never regress: Arabic gets RTL by default; English gets LTR; every rule must hold in both directions, including spacing, shape, and typography.
3. **Editorial clarity.** The cheapest device a premium operating system uses is type — not color, not glyphs, not motion. Every element is set on a real type scale, with clear hierarchy and oblique motion only when it carries information.
4. **Native-feeling density.** Tables and listings stay compact but legible; not so dense as to be hard to scan, not so light as to look unfinished.

## 3) Token Architecture (Three Layers)

```
Primitive
    ↓
Semantic (purpose aliases)
    ↓
Component (specific usages)
```

| Layer | Sources |
|-------|---------|
| Primitive | Raw colors (`--color-neutral-*`, `--color-accent-*`, `--color-status-*`), type families, spacings. |
| Semantic | Meaning aliases: `--surface-*`, `--content-*`, `--line-*`, `--glow-*`, `--elevation-*`, `--text-*`, `--status-*`. |
| Component | Consumption rules: card vs. panel vs. row vs. sheet; button vs. tab vs. pill vs. table cell. |

All component code uses semantic tokens; never raw hex.

## 4) Color Tokens (Enforced)

| Token | Use |
|---|---|
| `canvas` / `sunken` / `raised` | Shell, off-screen, sheet surfaces. |
| `content` / `content-secondary` / `content-tertiary` | Body text, labels, captions. |
| `accent` (data-accent) | Primary action, current selection, focal UI. |
| `success` / `warning` / `danger` / `info` | Only for state meaning (positive, caution, destructive, informational). |
| `line` / `line-subtle` / `line-strong` / `accent-line` | Structure only — borders, grids, dividers, focuses. |

**Accents:** `indigo` (default), `violet`, `cyan`, `emerald`, `gold` via `[data-accent]`.
**Themes:** light `data-theme="light"` (default), dark `data-theme="dark" + .dark`.

## 5) Typography Scale (Fluid, Fixed Anchors)

| Token | Size | Line-height | Weight | Use |
|---|---|---|---|---|
| `display-2xl` | 2.25–3.5rem | 1.08 | 700 | Hero titles only |
| `display-xl` | 1.875–2.75rem | 1.12 | 700 | Large page titles (toolbar balance) |
| `display-lg` | 1.625–2.25rem | 1.18 | 650 | Section titles, page headings |
| `display-md` | 1.375–1.875rem | 1.2 | 600 | Panels, value stat uses |
| `display-sm` | 1.25–1.5rem | 1.3 | 600 | Moderate headings |
| `title-lg` | 1.125rem | 1.4 | 600 | Large labels |
| `title-md` | 1rem | 1.45 | 600 | Medium labels |
| `title-sm` | 0.9375rem | 1.45 | 600 | Small labels |
| `body-lg` / `body-md` / `body-sm` / `body-xs` | 1rem / 0.9375rem / 0.8125rem / 0.75rem | 1.55–1.6 / 1.5–1.55 | 400 | Body text |
| `label-*` | 0.6875–0.875rem | 1.3–1.35 | 600 | Small caps, upper-case captions |
| `label-sm` | 0.6875rem | 1.3 | 700 | Uppercase tracked labels |

**Type stack:**

| Family | Stack | Use |
|---|---|---|
| `font-sans` | IBM Plex Sans Arabic → Alexandria → Cairo → system-ui | Body, Arabic-first |
| `font-display` | Alexandria → IBM Plex Sans Arabic → system-ui | Headings |
| `font-mono` | JetBrains Mono → ui-monospace → Menlo | Figures, table cells, money |

## 6) Spacing & Rhythm

* Base scale: 4px.
* Sheet padding: 24px desktop, 20px mobile.
* Space between sections: 64px; subsections: 32px; groups: 16px.
* Space above a heading is always greater than space below it.
* Text measure: 65–75 characters for prose; tables may run to 120+ characters.

## 7) Radius & Elevation (Semantic)

| Token | Value |
|---|---|
| `rounded-xl` | 6px — small chips, details |
| `rounded-2xl` | 8px — standard panels/sections |
| `rounded-3xl` | 12px — top-level containers, hero surfaces |
| `shadow-soft` / `shadow-elev1` | Subtle lift; panels & sections |
| `shadow-elev2` / `shadow-elev3` | Tables, menus, command surfaces |
| `shadow-premium` | Primary actions, brand moments |

## 8) Motion System

**Ease:**
* `--ease-out` `cubic-bezier(0.16, 1, 0.3, 1)` — 120–300ms for layout/reveal.
* `--ease-spring` `cubic-bezier(0.34, 1.56, 0.64, 1)` — emphasis on hovers, icon pops, micro-judgements.
* `--ease-in-out` `cubic-bezier(0.65, 0, 0.35, 1)` — symmetric fades.

**Rules:**
* One authored motion per meaningful state. Not a cascade of hovers.
* Reserve spring for attention: hover on button/icon, sheet reveal, module open/close.
* Always honor `prefers-reduced-motion` (all duration tokens become ~1ms).
* Keep motion subtle on data surfaces: **table rows, charts, KPI strips** — density + accuracy beats flourish.

## 9) Component Specs (Order of Default → Hover → Active → Disabled)

| Component | Structure | Tokens |
|---|---|---|
| **Button (primary)** | Rounded-xl, 16px 24px, uppercase + tracked. | bg accent, color on-accent, hover: bg accent-hover, disabled: bg line-subtle |
| **Button (outline)** | Rounded-xl, border line-strong. | border-line-subtle → line-strong, bg sunken/50 on hover |
| **Card** | Rounded-2xl, bg raised, border line-subtle, shadow-soft. Hover: border line-strong + shadow-elev2. | Token-only |
| **Badge** | Rounded-xl, text-9px–10px, font-black, color state. | Token-only |
| **Pill / tab** | Active: bg accent-600, color on-accent, shadow-soft. Inactive: bg raised, text content-secondary → content. | Token-only |
| **KPI / stat tile** | Rounded-xl, icon + label + value + optional hint. | Display scale on money, tabular-nums |
| **Sheet / dialog** | Rounded-3xl, padding 24, header centered, footer flex. | Token-only |
| **Table** | Rounded-2xl + hover row accent-500/10. | Token-only |
| **Skeleton** | Pulse on `bg-line-subtle`, rounded-xl, mirrors layout 1:1. | Token-only |
| **Input** | Rounded-xl, h-9, border line-subtle, bg sunken/50. Focus: border accent. | Token-only |

## 10) Layout Module Grid

```
Full page:  PageShell (p4 sm:p6 xl:p7)
Toolbar:    rounded-2xl, bg raised, p-3.5/5
Grid:       grid-cols-1 gap-4 xl:gap-5
Columns:    Mx-auto wrapper (none); windowed max-w-none | shells 4/5/3
Card:       Flexible width; minmax(280px, 1fr); fixed-width control 4/12–6/12
```

## 11) Production Safeguards (Applied to Cashbox)

* **No hardcoded RGB in src/**. Motion + spacing + type are centralized; colors live in `tokens.css`.
* **Only accent & status names in code.** No "blue", "purple", "cyan" as decorative.
* **Type scale is enforced by a Vitest rule.** No hardcoded 3+px type sizes outside `text-display-*`/`text-body-*`/`text-label-*`.
* **Logical spacing enforced.** `ml/pr/pl/border-l/border-r` replaced by `ms/pe/ps/border-s/border-e`; a Vitest gate polices this.
* **Dark mode + accent switching** work identically because all colors are CSS variables.
* **Key accessible motions are simulated:** hover/focus shifts, sheet reveal, switch states.

## 12) i18n & RTL (Invariant)

1. **Ar is lead; EN is the fallback for maintenance.** All user-facing strings in `ar` or `en` locale JSON.
2. **RTL by default.** All spacing uses logical properties. Physical utilities banned.
3. **Numbers:** Arabic digits in AR, Western digits in EN (`rtl-logical-spacing.test.ts`, `i18n.test.ts` enforce parity and parity with token set).
4. **Date/time:** `Intl.DateTimeFormat("ar-EG" | "en-US")` only.
5. **Currency:** Always show number + symbol from `currencyLabel()`; never translate money.

## 13) Accessibility Bar (WCAG 2.1 AA)

* Contrast: body text ≥ 4.5:1, large text ≥ 3:1.
* Focus: visible ring on interactive elements, `focus-visible`, screen-reader labels on icon-only buttons.
* Touch: 44px minimum hit targets on mobile.
* Reduced motion: honoured globally.
* Semantic: `<label>` on inputs, `role="alert"` on errors, `scope` on table headers, keyboard operable rows, `aria-busy` on skeletons.

## 14) Migration Plan to Other Pages

| Phase | Pages | Scope |
|---|---|---|
| **P1 (this sprint)** | Cashbox page | Full reformat using 3-layer system; remove legacy tokens from this page. |
| **P2** | Reports | Full rebuild: dashboards, print sheets, filter system. |
| **P3** | Inventory | Full rebuild. |
| **P4** | Payroll, HR, Expenses | Full rebuild. |
| **P5** | POS, Bookings, Schedule, Customers | Full rebuild. |
| **P6** | Public site | Reformat, 15% wide. |
| **P7** | Settings & global | Reformat. |

**P5 deep goal:** Unified button/badge/modal language across all pages. Visual consistency by convention, not by accident.

## 15) Metrics & Gates

* **Lint/`lint-ui`** + **`npm run build`** — tsc/tailwind pass.
* **Vitest:** 0 failures; focused suite green.
* **RTL guard:** `rtl-logical-spacing.test.ts` green (0 physical utilities).
* **i18n parity:** `i18n.test.ts` green.
* **Color usage:** No raw RGB in `src/` besides `tokens.css` (audit rule).
* **Touch targets:** All interactive elements ≥ 44px.
* **Contrast audit:** Every text/bg pair ≥ 4.5:1 (automated spot-check in `ui-audit.ts`).
* **Performance:** LCP for dashboard pages ≤ 1.6s, TTI ≤ 1.2s.

## 16) Next Steps (Concrete)

1. Audit the cashbox page against this system: [link to `PRODUCTION_DESIGN_SYSTEM.md#14`].
2. Fix top-3 cashbox mismatches: type scale, motion rigor, and spatial rhythm.
3. Begin Reports (P2) audit.

## Verification

```bash
npm run lint-ui
npm run type-check
npm run build
npx vitest run src/test/rtl-logical-spacing.test.ts src/test/i18n.test.ts --maxWorkers=2
```

All green on this branch.
