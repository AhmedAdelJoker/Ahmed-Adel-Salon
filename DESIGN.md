# DESIGN.md v2.0 | Salon Pro Product Design System & Implementation Contract

> **Status:** Proposed v2.0, pending repository audit and owner approval.  
> **Scope:** Internal ERP, optional Electron shell, and separately deployed public booking site.  
> **Compatibility:** Existing `DESIGN.md` is retained below as the observed baseline; the new standards are in Part II.  
> **Product authority:** `PRODUCT.md` governs user roles, offline operation, financial integrity and business constraints.  
> **Implementation rule:** Audit → Pre-implementation report → Owner approval → Change → QA → Post-implementation report → Stop. No fixed file-count limit; scope must be approved.

---

# PART I | Existing Design Documentation (unchanged)

# DESIGN.md — Salon Pro Design System

> Auto-generated from the codebase by `/impeccable document`. Source of truth for visual
> identity: `frontend/src/styles/tokens.css` (values) + `frontend/tailwind.config.js` (utility names).
> This file captures what exists, not what is planned.

---

## 1) Platform & Users

- **Platform**: Web (Vite 8 + React 18 + TypeScript). Optional Electron wrapper around the same web build (not a native design language). Public site deploys separately (Netlify/Vercel).
- **Primary language**: Arabic (RTL) — default; English (LTR) fully supported. Every screen must work in both directions.
- **Users**: Salon staff (owner, manager, cashier/front desk, barbers, accountant) + customer-facing public site.
- **WCAG target**: 2.1 AA.

---

## 2) Aesthetic Direction

**"Royal OS" — Modern Tech**

A premium, Arabic-first salon operating system. The visual identity is dark-leaning, indigo-accented, and editorial. Three coexisting surfaces:

| Surface                            | Character                                                     | Location                                                       |
| ---------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------- |
| **ERP (front desk + back office)** | Dense data, tables, cards, charts, RTL-first                  | `frontend/src/pages/cashier/**`, `frontend/src/pages/owner/**` |
| **Public site**                    | Light default, editorial, serif typography, marketing-focused | `public-site/`                                                 |
| **Mockups**                        | Static HTML design explorations                               | `DESIGN_MOCKUP*.html` (root)                                   |

**Key traits:**

- Arabic-first: IBM Plex Sans Arabic leads the body stack; Alexandria leads display.
- RTL-native: logical properties (`ms-*`, `pe-*`, `border-s-*`, `start-*`, `end-*`) are mandatory. Physical utilities (`ml-*`, `pr-*`, `border-l-*`) are banned by `rtl-logical-spacing.test.ts`.
- Swappable accent: `indigo` (default), `violet`, `cyan`, `emerald`, `gold` via `[data-accent]`.
- Theme: light/dark via `[data-theme]` + `.dark` class.
- Density: compact / comfortable / spacious via `[data-density]`.
- Motion: reduced / normal / rich via `[data-motion]`.

---

## 3) Color System

### Ramps (raw material, 50–950 scale)

| Family      | Purpose                                             |
| ----------- | --------------------------------------------------- |
| **Indigo**  | Primary brand accent (default Modern Tech identity) |
| **Zinc**    | Neutral — cool, tuned for long reading sessions     |
| **Emerald** | Success / positive                                  |
| **Amber**   | Warning / caution                                   |
| **Rose**    | Danger / destructive                                |
| **Sky**     | Info / informational                                |

### Semantic tokens (the ONLY layer components may consume)

| Token             | CSS Variable          | Tailwind Utility         |
| ----------------- | --------------------- | ------------------------ |
| Canvas surface    | `--surface-canvas`    | `canvas`                 |
| Sunken surface    | `--surface-sunken`    | `sunken`                 |
| Raised surface    | `--surface-raised`    | `raised`                 |
| Overlay surface   | `--surface-overlay`   | `overlay`                |
| Glass surface     | `--surface-glass`     | `glass`                  |
| Inset surface     | `--surface-inset`     | `inset`                  |
| Primary content   | `--content-primary`   | `content`                |
| Secondary content | `--content-secondary` | `content-secondary`      |
| Tertiary content  | `--content-tertiary`  | `content-tertiary`       |
| Disabled content  | `--content-disabled`  | `content-disabled`       |
| Accent content    | `--content-accent`    | `content-accent`         |
| Default line      | `--line-default`      | `line`                   |
| Subtle line       | `--line-subtle`       | `line-subtle`            |
| Strong line       | `--line-strong`       | `line-strong`            |
| Accent line       | `--line-accent`       | `line-accent`            |
| Accent glow       | `--glow-accent`       | `glow` / `accent` shadow |

### v1 legacy aliases (still referenced by 365 unmigrated files)

| v1 Name      | v2 Equivalent      |
| ------------ | ------------------ |
| `background` | `canvas`           |
| `foreground` | `content`          |
| `card`       | `raised`           |
| `soft`       | `sunken`           |
| `elevated`   | `raised`           |
| `main`       | `content`          |
| `muted`      | `content-tertiary` |
| `primary`    | `accent`           |
| `secondary`  | `neutral`          |
| `border`     | `line`             |

### Status semantics (Okabe-Ito derived, colour-blind safe)

| Status  | Token              | Tailwind  |
| ------- | ------------------ | --------- |
| Success | `--status-success` | `success` |
| Warning | `--status-warning` | `warning` |
| Danger  | `--status-danger`  | `danger`  |
| Info    | `--status-info`    | `info`    |
| Neutral | `--status-neutral` | `neutral` |

Each status has bg/content/line variants: `success.bg`, `success.content`, `success.line`.

### Accent system (swappable)

Accent colours are applied via `[data-accent]` attribute on the root element. Five options:

- `indigo` (default, Modern Tech identity)
- `violet`
- `cyan`
- `emerald`
- `gold`

### Theme

- Light: `data-theme="light"` (default)
- Dark: `data-theme="dark"` + `.dark` class on root
- Both must be set together — they must never diverge.

---

## 4) Typography

### Font families

| Token          | Stack                                                 | Usage                       |
| -------------- | ----------------------------------------------------- | --------------------------- |
| `font-sans`    | IBM Plex Sans Arabic → Alexandria → Cairo → system-ui | Body text (Arabic primary)  |
| `font-display` | Alexandria → IBM Plex Sans Arabic → system-ui         | Headings, titles            |
| `font-mono`    | JetBrains Mono → ui-monospace → Menlo                 | Code, numbers, tabular data |

### Fluid type scale

| Token         | Size                       | Line height | Weight | Usage                             |
| ------------- | -------------------------- | ----------- | ------ | --------------------------------- |
| `display-2xl` | clamp(2.25rem → 3.5rem)    | 1.08        | 700    | Hero titles                       |
| `display-xl`  | clamp(1.875rem → 2.75rem)  | 1.12        | 700    | Page titles                       |
| `display-lg`  | clamp(1.625rem → 2.25rem)  | 1.18        | 650    | Section titles                    |
| `display-md`  | clamp(1.375rem → 1.875rem) | 1.25        | 600    | Sub-sections                      |
| `display-sm`  | clamp(1.25rem → 1.5rem)    | 1.3         | 600    | Card titles                       |
| `title-lg`    | 1.125rem                   | 1.4         | 600    | Large labels                      |
| `title-md`    | 1rem                       | 1.45        | 600    | Medium labels                     |
| `title-sm`    | 0.9375rem                  | 1.45        | 600    | Small labels                      |
| `body-lg`     | 1rem                       | 1.6         | 400    | Body text                         |
| `body-md`     | 0.9375rem                  | 1.55        | 400    | Default body                      |
| `body-sm`     | 0.8125rem                  | 1.5         | 400    | Small text                        |
| `body-xs`     | 0.75rem                    | 1.45        | 400    | Captions                          |
| `label-lg`    | 0.875rem                   | 1.35        | 600    | Large labels                      |
| `label-md`    | 0.8125rem                  | 1.3         | 600    | Medium labels                     |
| `label-sm`    | 0.6875rem                  | 1.3         | 700    | Small labels (uppercase, tracked) |

### Arabic typography notes

- Arabic text requires larger line-height than English (1.5–1.6 vs 1.3–1.4).
- Use `text-right` / `dir="rtl"` for Arabic, `text-left` / `dir="ltr"` for English.
- Prefer logical properties (`ms-*`, `pe-*`, `border-s-*`) over physical (`ml-*`, `pr-*`, `border-l-*`).

---

## 5) Spacing & Density

### Base scale

- 4px base unit (Tailwind default).
- Semantic spacing: `section` (4rem), `subsection` (2.5rem), `gutter` (1.5rem), `tight` (0.5rem), `tighter` (0.25rem).

### Density system

Three density levels controlled by `[data-density]`:

- `compact` — tighter spacing, smaller controls
- `comfortable` (default) — balanced
- `spacious` — more breathing room

Control heights: `control` (varies by density), `control-sm` (2rem), `control-lg` (3rem).

---

## 6) Border Radius

| Token     | Value                | Usage                |
| --------- | -------------------- | -------------------- |
| `xs`      | `var(--radius-xs)`   | Small chips          |
| `sm`      | `var(--radius-sm)`   | Buttons, inputs      |
| `md`      | `var(--radius-md)`   | Cards, panels        |
| `lg`      | `var(--radius-lg)`   | Modals, dialogs      |
| `xl`      | `var(--radius-xl)`   | Large cards          |
| `2xl`     | `var(--radius-2xl)`  | Hero sections        |
| `3xl`     | `var(--radius-3xl)`  | Full-page containers |
| `pill`    | `var(--radius-pill)` | Badges, pills        |
| `premium` | `var(--radius-xl)`   | Legacy v1 alias      |

---

## 7) Elevation

Five-step scale (`elevation-0` to `elevation-4`) + accent glow:

| Token       | Tailwind                          | Usage                   |
| ----------- | --------------------------------- | ----------------------- |
| `none`      | `shadow-none`                     | Flat elements           |
| `soft`      | `shadow-soft` / `shadow-elev1`    | Cards, panels           |
| `elev2`     | `shadow-elev2`                    | Dropdowns, popovers     |
| `premium`   | `shadow-premium` / `shadow-elev3` | Modals, important cards |
| `elev4`     | `shadow-elev4`                    | Toasts, overlays        |
| `accent`    | `shadow-accent` / `shadow-glow`   | Primary action buttons  |
| `inner-top` | `shadow-inner-top`                | Inset highlights        |

---

## 8) Responsive Breakpoints

| Token | Width  | Target         |
| ----- | ------ | -------------- |
| `xs`  | 480px  | Small phones   |
| `sm`  | 640px  | Large phones   |
| `md`  | 768px  | Tablets        |
| `lg`  | 1024px | Small laptops  |
| `xl`  | 1280px | Desktops       |
| `2xl` | 1440px | Large desktops |
| `3xl` | 1920px | Ultra-wide     |

---

## 9) Motion & Animation

### Timing functions

- `smooth` — `var(--ease-out)` — default for most transitions
- `snappy` — `var(--ease-spring)` — for interactive elements
- `standard` — `var(--ease-in-out)` — for symmetric transitions

### Durations

- `fast` — `var(--duration-fast)` — micro-interactions
- `base` — `var(--duration-base)` — standard transitions
- `slow` — `var(--duration-slow)` — page transitions

### Keyframe animations

- `fade-in` — opacity 0 → 1
- `scale-in` — scale 0.96 → 1 with spring
- `slide-up` — translate-y from bottom
- `slide-down` — translate-y from top
- `shimmer` — loading skeleton effect

### Motion preference

- `reduced` — minimal motion (accessibility)
- `normal` (default) — standard
- `rich` — enhanced animations

---

## 10) Z-Index Scale

Named tokens (never use `z-[9999]`):

| Token                        | Usage               |
| ---------------------------- | ------------------- |
| `base`                       | Default             |
| `raised`                     | Elevated elements   |
| `sticky`                     | Sticky headers      |
| `drawer`                     | Side drawers        |
| `overlay` / `modal-backdrop` | Modal backdrops     |
| `modal`                      | Modal content       |
| `popover` / `dropdown`       | Popovers, dropdowns |
| `tooltip`                    | Tooltips            |
| `toast`                      | Toast notifications |

---

## 11) Component Patterns

### Page Shell

Every page uses `<PageShell>` with optional `<PageHeader>` containing:

- `title`, `subtitle`, `badge`, `icon`, `actions`

### Cards

- Use `rounded-2xl` or `rounded-3xl` for containers
- `bg-card` for background, `border border-border` for borders
- `shadow-sm` or `shadow-premium` for elevation
- Hover: `hover:border-accent/40 hover:shadow-md`

### Buttons

- Variants: `primary`, `secondary`, `outline`, `ghost`, `danger`, `dangerSoft`, `success`, `successSoft`, `warning`, `warningSoft`, `premium`, `gold`
- Sizes: `sm`, `md`, `lg`, `icon`
- Always use logical padding: `px-*` with `ms-*`/`me-*` for icons

### Badges

- Rounded: `rounded-lg` or `rounded-xl`
- Sizes: `text-[8px]` to `text-[10px]`
- Variants: color + bg from status tokens

### Inputs

- `h-12 rounded-xl bg-soft border-border/60`
- Focus: `focus:border-accent focus:ring-0`
- RTL: `pe-11` (padding-end) for search icons

### Tables

- `text-right` for Arabic (RTL)
- `text-left` for English (LTR)
- Prefer logical: `text-start`, `text-end`

### Dialogs

- `rounded-2xl` or `rounded-3xl`
- `max-w-md` to `max-w-2xl`
- Header with icon + title + description
- Footer with cancel/confirm buttons

### Empty States

- Use `<EmptyState>` component
- Icon (muted, large), title, hint, optional action button

### Loading States

- Use `<LoadingState variant="page" label="..." />`
- Skeleton placeholders for content areas

---

## 12) i18n & RTL Rules

1. **Every user-facing string must use `t("namespace.key")`** — no hardcoded Arabic/English.
2. **Namespaces**: `common`, `appearance`, `pos`, `reception`, `bookings`, `schedule`, `customers` (pending).
3. **Parity test**: `src/test/i18n.test.ts` enforces identical key sets across locales.
4. **RTL/LTR**: Use logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `border-s-*`, `border-e-*`, `start-*`, `end-*`). Physical utilities (`ml-*`, `mr-*`, `pl-*`, `pr-*`, `border-l-*`, `border-r-*`) are banned by `rtl-logical-spacing.test.ts`.
5. **Date/Time**: Use `i18n.language === "ar" ? "ar-EG" : "en-US"` for locale-aware formatting. Never hardcode `ar-EG`.
6. **Numbers**: Arabic numerals (٠١٢٣٤٥٦٧٨٩) in Arabic mode, Western digits in English mode.

---

## 13) Dark Mode

- Toggle via `data-theme="dark"` + `.dark` class on `<html>`.
- All colours resolve through CSS variables — flipping the theme re-themes everything.
- Canvas paint guard in `index.html` prevents black flash on reload.
- `color-scheme` meta tag updated dynamically.

---

## 14) Accessibility (WCAG 2.1 AA)

- All interactive elements need `aria-label` or visible text.
- Icon-only buttons need `aria-label` + `title`.
- Tables need `scope` on headers (currently missing in some places).
- Clickable rows need `role="button"`, `tabIndex={0}`, `onKeyDown` (Enter/Space).
- Chip/filter buttons need `aria-pressed`.
- Form inputs need associated `<label>` elements.
- Loading states need `aria-live="polite"`.
- Reduced motion: respect `prefers-reduced-motion`.

---

## 15) Cashbox Surface (Shade Card)

- **Direction**: "Shade card" vault — neutral zone ramp, hairline rules, one accent for active month/state, tabular mono figures. No hero-metric-plus-tiles, no decorative glow/glass.
- **Hierarchy**: unified scope bar (one explicit range — preset + anchor month + custom dates — drives summary, ledger, recent movements and CSV export alike; picking a month in the rail/report re-anchors the scope to "month") → vault zone ramp (opening/in/out/closing) → monthly statement (stepped shade rail, translucent approved-vs-live comparison sheet, approval panel, daily swatch, type/method legends) → 7-day flow/insights → full-width ledger toolbar + append-only journal.
- **Comparison sheet**: translucent by function only; frozen approved snapshot overlays live figures; variance is cross-hatched/warning-marked.
- **Ledger**: one full-width toolbar above the table (period, direction, payment, type, search, count, clear). No side filter panel. Journal is append-only.
- **Files**: `frontend/src/pages/owner/Cashbox.tsx`, `frontend/src/features/cashbox/components/*`, `frontend/src/features/cashbox/styles/cashbox-mockup.css`, `.impeccable/surfaces/frontend-src-pages-owner-cashbox-tsx.md`.
- **Data layer (Phase 2)**: TanStack Query hooks (`useCashbox`, `useCashboxMonthly`) keyed by the resolved scope range under the `["cashbox", …]` namespace; backend response contracts in `backend/app/schemas/cashbox.py` (Decimal serializes as a JSON number via the `Money` alias), aggregations extracted to `cashbox_stats_service.py`, and `GET /cashbox/transactions` returns an envelope `{items, total, page, page_size, total_pages}` (legacy `X-Total-Count` headers kept one release).
- **Phase 3**: recipient/reference are first-class columns only (migration `e7c9a1b4d2f6` backfills them from legacy notes prefixes; the writer no longer injects prefixes and the frontend no longer parses them); server-side streamed CSV export at `GET /cashbox/transactions/export` (same filters, `X-Export-Count`, formula-injection guard); drawer balance is the expected cash from `shift_window_totals` while a shift is open; per-user saved views under kind `cashbox` restore tab + scope + ledger filters.

---

## 16) Known Issues & Gaps

1. **i18n not complete**: Only `bookings` and `schedule` namespaces are fully translated. `pos`, `reception` are partially done. `customers`, `owner/*`, `manager/*` pages still have hardcoded Arabic.
2. **Two design generations coexist**: v1 (`primary`, `soft`, `main`, `muted`) and v2 (`accent`, `canvas`, `content`, `line`) — 365 files still use v1 names.
3. **Physical spacing utilities**: 145 baseline instances of `ml-*`, `pr-*`, etc. still exist (tracked by `rtl-logical-spacing.test.ts`).
4. **No visual regression gate**: No automated screenshot/visual comparison tests.
5. **Mockup files in root**: `DESIGN_MOCKUP*.html` are isolated design explorations, not part of the app.
6. **Duplicate Settings pages**: `common/Settings.tsx` + `owner/Settings.tsx` + `BusinessSettingsPage` — information architecture is heavy.
7. **No DESIGN.md previously**: This file is new — the design system was undocumented.

---

## 17) File Locations

| Concern                         | Location                                        |
| ------------------------------- | ----------------------------------------------- |
| Design tokens (CSS variables)   | `frontend/src/styles/tokens.css`                |
| Tailwind config (utility names) | `frontend/tailwind.config.js`                   |
| Theme bootstrap                 | `frontend/index.html` (inline script)           |
| i18n entry point                | `frontend/src/i18n/index.ts`                    |
| Locale files                    | `frontend/src/i18n/locales/{ar,en}/*.json`      |
| Shared components               | `frontend/src/components/shared/`               |
| UI primitives                   | `frontend/src/components/ui/`                   |
| RTL guard test                  | `frontend/src/test/rtl-logical-spacing.test.ts` |
| i18n parity test                | `frontend/src/test/i18n.test.ts`                |
| Design mockups                  | `DESIGN_MOCKUP*.html` (root)                    |

---

_This document was generated by `/impeccable document` based on the codebase state as of Nov 2026._

---

# PART II | v2.0 Design and UX Operating Standards

> The following are **proposed design requirements**, not evidence that the current code meets them. When values conflict with the baseline, inspect tokens and get a decision before migration.

## 18) Product experience principles

1. **Operational clarity:** monetary values, status, shift, date, and source of truth are immediately legible.
2. **Fast front desk:** POS and booking optimize for keyboard and minimal steps without hiding required verification.
3. **Arabic-native:** Arabic RTL is the default; English LTR is equally supported, including mixed-script IDs.
4. **Predictable states:** every user action has pending, success, failure, retry, and permission behaviors.
5. **Safe actions:** destructive or financial actions require appropriate authorization and audit; UI cannot replace backend enforcement.
6. **One language of components:** shared patterns across screens, not one-off page copies.
7. **Offline truthfulness:** show queued vs server-committed status distinctly; never show a queued invoice as definitively synchronized.
8. **Accessibility and performance:** usable on the actual Windows salon hardware and supported mobile views.

## 19) Design token contract and migration

- Preserve the existing three-layer concept: **primitive → semantic → component**.
- Feature components SHOULD consume semantic/component aliases; raw hex and arbitrary sizing require justification.
- Maintain compatibility aliases while V1 usage remains; migrate incrementally with visual snapshots, never delete aliases globally without verifying references.
- Themes: light/dark and enabled accent selections. Accent color does not replace semantic success/warning/error colors.
- Every theme/accent pairing MUST be checked for text and control contrast; selected states must not rely on color alone.
- Centralize layering, motion durations, focus rings, spacing, radius, and type scales. Document actual token paths after repository audit.

### Token decision record

| Token group    | Current source                                | Proposed policy                          | Verification                   |
| -------------- | --------------------------------------------- | ---------------------------------------- | ------------------------------ |
| Colors         | `frontend/src/styles/tokens.css` (documented) | Semantic colors for surfaces/text/status | Contrast test in both themes   |
| Utilities      | `frontend/tailwind.config.js` (documented)    | Map to semantic tokens                   | Build + snapshot               |
| Legacy aliases | V1 aliases documented                         | Deprecate in batches                     | Search references + regression |
| Typography     | Existing Arabic font stacks                   | Keep bilingual readability               | 200% zoom, long Arabic text    |
| Motion         | Existing motion tokens                        | Reduced-motion compatible                | Preference emulation           |

## 20) Typography, layout and responsive contract

- **Body target:** 15–16px; secondary text 13–14px; badges/captions generally >=12px, with contrast and zoom verification.
- **Controls:** target 40px visual height on desktop and 44–48px for touch-primary controls. WCAG 2.2 target-size requirements have exceptions; distinguish conformance from preferred product target.
- Arabic: do not force uppercase or exaggerated letter-spacing; prefer existing IBM Plex Sans Arabic and Alexandria stacks unless testing supports change.
- Use tabular numerals for aligned money columns and bidi isolation for phone numbers, invoice IDs and mixed-script data.
- Layout testing widths: 320, 375, 768, 1024, 1440 CSS px; 200% browser zoom.
- Mobile financial tables may scroll horizontally with a clear cue or use row details, but must not truncate amounts, totals or critical actions.
- Density modes compact/comfortable/spacious should preserve focus and touch usability.

## 21) Shared component specifications

Every shared component needs: documented API, variants, states, keyboard behavior, accessible labels, RTL/LTR, light/dark, responsive rules and tests.

| Component            | Required behavior                                                                       | Acceptance evidence        |
| -------------------- | --------------------------------------------------------------------------------------- | -------------------------- |
| Button/IconButton    | Primary/secondary/danger, loading/disabled, no duplicate submit, accessible name        | Unit + keyboard + snapshot |
| Text/Number input    | Persistent label, helper, inline error, numeric locale parsing, retain value on failure | Validation tests           |
| Select/Combobox      | Typeahead, no focus loss, RTL popover alignment                                         | Keyboard + screen reader   |
| Dialog/Drawer        | Focus trap/restore, safe close, accessible title                                        | Focus tests                |
| DataTable            | Loading/empty/error, stable sort, server pagination where needed, filters, row actions  | E2E + data correctness     |
| PageHeader/FilterBar | One H1, primary action, filter state and reset                                          | Navigation test            |
| StatCard/Money       | Currency, unit, period, source and refresh context                                      | Calculation + visual check |
| Badge/Alert/Toast    | Text and icon meaning, proper persistence/announcement                                  | Contrast + a11y            |
| Empty/Error state    | First-use vs filtered-empty, recovery CTA                                               | Scenario tests             |
| DateTime/Print       | Locale, timezone, bidi, Arabic receipts                                                 | Real printer test          |

## 22) Universal UX state machine

Each data view and mutation MUST handle:

1. **Initial/loading:** stable skeleton or progress and disabled duplicate submit.
2. **Empty-first-use:** explanation and primary action.
3. **Empty-filtered:** clear-filter action.
4. **Success:** clear confirmation and server-confirmed state.
5. **Validation error:** field-level explanation, preserve input, focus first invalid field.
6. **Network error:** safe retry for reads; ambiguous writes require status lookup before retry.
7. **Permission denied:** informative but no protected data exposure.
8. **Conflict:** stale data/shift closure/booking overlap, show updated data and recovery path.
9. **Offline:** explicitly differentiate local queued work from synchronized records.
10. **Unsaved changes:** guard against accidental loss.

### UI message examples (Arabic)

- Empty filtered: `لا توجد نتائج مطابقة. جرّب تعديل الفلاتر.`
- Invalid amount: `المبلغ لازم يكون أكبر من صفر.`
- Stale shift: `تم إغلاق الوردية. حدّث البيانات قبل المتابعة.`
- Pending offline invoice: `الفاتورة محفوظة محليًا وتنتظر المزامنة.`
- Ambiguous server timeout: `تعذّر تأكيد العملية الآن. جارٍ التحقق من حالتها قبل إعادة المحاولة.`

All strings MUST have approved English equivalents in i18n dictionaries.

## 23) Domain experience contracts

### Cashbox

- Show active shift, currency, opening balance, in/out, expected balance, counted balance, variance and timestamp.
- Separate draft, pending, posted, reversed and reconciled statuses.
- Create/reverse/reconcile actions require backend authorization and audit.
- On timeout, check operation ID before resubmitting; never trust UI-only duplicate prevention.

### POS and offline invoice queue

- Display subtotal, discount, tax if applicable, split payments, due/change, and receipt reference.
- Clearly distinguish `Queued locally`, `Sending`, `Synced`, `Needs review`.
- Printing failure must offer reprint without duplicate sale.
- Verify database prices and permissions at server commit.

### Bookings

- Day/week calendar, mobile agenda, staff/service duration and conflict feedback.
- Reschedule preserves history; cancellation/no-show have clear status and policy consequences.

### Inventory

- Differentiate on-hand, reserved and available quantities, units and adjustment reason.
- Prevent unauthorized negative stock according to approved business rule.

### Payroll and reports

- Role-based masking of salaries; payroll approval status and calculation basis.
- Reports state date range, currency, timezone, definition, last refresh and export scope.

### Public site

- Separate visual personality may remain lighter/editorial while sharing accessibility, typography and language principles.
- Never present demo reviews, photos, metrics or offers as real.
- Booking must be mobile-usable, accessible and backed by actual availability checks.

## 24) Accessibility and localization

- **Confirmed current baseline:** WCAG 2.1 AA, as documented in original DESIGN/PRODUCT.
- **Proposed upgrade:** WCAG 2.2 AA, pending audit and explicit owner decision.
- Test keyboard navigation, visible focus, modal focus management, screen reader names/status announcements, 200% zoom and contrast.
- Normal text contrast >=4.5:1, large text >=3:1; non-text UI/focus >=3:1 where applicable.
- Prefer 44x44px touch areas for frequent mobile actions; verify WCAG target-size rules separately.
- Use CSS logical properties, correct `lang`/`dir`, bidi isolation, locale-aware date/currency, and matching ar/en translation keys.
- Respect `prefers-reduced-motion` and do not communicate essential meaning with color or motion alone.

## 25) Architecture and implementation boundaries

- Primitive UI components contain no domain financial rules; feature components coordinate APIs and workflows.
- Shared tokens and components should be reused by internal app screens; public site can use distinct brand compositions without violating shared accessibility standards.
- Backend remains authoritative for finance, booking conflicts, permissions and data integrity.
- Use typed API errors and correlation IDs for support; do not expose secrets or PII in toast/log output.
- All new or changed UI must account for Windows printing and offline states when relevant.

## 26) Quality gates and release matrix

| Dimension             | Minimum evidence                                                      |
| --------------------- | --------------------------------------------------------------------- |
| Locale                | Arabic RTL and English LTR, including mixed text and print            |
| Theme                 | Light/dark and enabled accents                                        |
| Width                 | 320/375/768/1024/1440 CSS px and 200% zoom                            |
| State                 | Loading, empty, error, conflict, permission, offline where applicable |
| Input                 | Mouse, keyboard, touch, screen reader manual checks                   |
| Automation            | Typecheck, lint, build, unit/integration/E2E as relevant              |
| Visual regression     | Playwright snapshots or equivalent with reviewed changes              |
| Financial correctness | Server-calculated totals, idempotency and audit integration tests     |
| Printing              | Actual Windows receipt/printer verification when affected             |

**Block release** for duplicate posted invoices, incorrect financial totals, unauthorized data exposure, critical keyboard trap, or unhandled offline replay conflicts in a critical flow.

## 27) Implementation governance and approval

1. Audit existing repository and cite actual file paths/lines, not assumptions from this document.
2. Write a **Pre-Implementation Report**: issue, evidence, root cause, solution, exact files, risks, cross-module impacts, tests and rollback.
3. **Wait for explicit user approval** before application code changes.
4. Modify only the approved scope; there is **no fixed three-file limit**. Declare all planned files and justify their necessity.
5. Run relevant QA and regression tests; record skipped/unavailable checks honestly.
6. Write a **Post-Implementation Report**: actual changed files, test results, residual issues and recommended next step.
7. Stop. Never auto-start the next batch.

## 28) Design decisions and unresolved questions

| ID     | Decision                                          | Status                                       |
| ------ | ------------------------------------------------- | -------------------------------------------- |
| DS-001 | Keep current indigo default vs lock gold as brand | Open; current appearance is not binding      |
| DS-002 | Migrate V1 token aliases                          | Gradual, verify references before deletion   |
| DS-003 | WCAG 2.1 AA to 2.2 AA                             | Proposed; approval required                  |
| DS-004 | Public site vs internal ERP shared components     | Audit duplication and deployment constraints |
| DS-005 | Exact table density and mobile presentation       | Validate with cashier/owner workflows        |
| DS-006 | Print receipt formats and hardware                | Verify against actual Windows devices        |

## 29) Definition of done for a screen

- [ ] Uses approved semantic tokens and shared components.
- [ ] Arabic/English and RTL/LTR tested.
- [ ] Light/dark, responsive widths and zoom tested.
- [ ] Loading/empty/error/conflict/offline states addressed where relevant.
- [ ] Keyboard/focus/screen-reader checks pass.
- [ ] No hidden critical financial values or actions.
- [ ] Backend permission and data-integrity checks verified.
- [ ] Relevant unit/E2E/visual tests pass with evidence.
- [ ] Printing/export verified if affected.
- [ ] Pre-implementation approval and post-implementation report recorded.

---

**v2.0 status:** Design specification prepared. No application code or token files were modified by creating this document.
