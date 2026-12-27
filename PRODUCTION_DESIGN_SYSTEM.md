# Salon Pro | Product Design System

**Design language:** Royal OS Premium  
**Product:** Arabic-first salon operations platform  
**Status:** Proposed specification, not evidence of implementation  
**Scope:** Internal app (cashbox, POS, bookings, customers, inventory, reports, HR/payroll, expenses, settings) and public booking site  
**Source baseline:** `PRODUCTION_DESIGN_SYSTEM.md` (v1). Preserve its three-layer token architecture, calm visual identity, semantic colors, RTL/LTR parity, and staged rollout.

> **Normative language:** MUST = release-blocking; SHOULD = default with documented exception; MAY = optional. Numbers marked *target* must be verified against actual devices, traffic, and implementation. This document is the design/engineering contract, not a claim that the repository already meets it.

---

## 1. Product principles and measurable outcomes

1. **Clarity before decoration.** Balances, prices, discounts, quantities and timestamps must be unambiguous. No animated numbers for money.
2. **Fast daily operations.** Frequent tasks (booking, checkout, cash movement, inventory adjustment) must be keyboard-friendly and require minimal navigation.
3. **Safe irreversible actions.** Confirm destructive actions; show consequences, permission requirements and audit trace. Never rely on color alone.
4. **Arabic is first-class.** RTL layout and readable Arabic labels; English LTR must remain equally functional. Mixed Arabic/Latin data must remain legible.
5. **One shared language.** Use shared components and tokens, not page-specific clones.
6. **Accessible by default.** WCAG 2.2 AA is the acceptance goal, subject to automated and manual verification.
7. **Trustworthy feedback.** Every action has a predictable idle, pending, success, error and recovery path.
8. **Performance is UX.** Optimize real-world devices and networks, not screenshots alone.

### North-star operational measures (initial targets, refine after baseline)

| Measure | Proposed target | How to measure |
|---|---|---|
| Successful cash movement without correction | >= 99% | Approved transactions / initiated transactions, exclude user cancellations |
| Booking creation time | <= 60 s median for trained staff | Instrumented task start -> committed booking |
| Checkout completion time | <= 90 s median | POS checkout start -> receipt ready |
| Form validation errors | Trending down each release | Error count / submission attempts |
| Accessibility critical defects | 0 at release | axe-core + keyboard + screen reader manual QA |
| Layout regressions | 0 accepted unreviewed | Visual regression baseline review |

Do not treat these targets as proven benchmarks or hard SLAs before measuring a production baseline.

## 2. Governance and ownership

- **Owner:** product/design lead approves UX semantics, flows and copy.
- **Maintainers:** frontend lead owns components/tokens; QA owns release evidence; backend lead owns financial transaction contracts and authorization.
- **Change process:** proposal -> UX review -> API/data impact review -> accessibility review -> implementation -> tests -> release note.
- **Single source of truth:** this spec for policy; versioned token files for values; component stories for states; product code for behavior.
- **No silent breaking changes:** use component deprecation warnings, migration notes, and semantic versioning for shared UI package.
- **Exceptions:** documented reason, owner, expiry, affected screens, remediation ticket.
- **Definition of done:** all required states, Arabic/English, RTL/LTR, light/dark, keyboard, screen reader, mobile, errors, permissions and tests pass.

## 3. Information architecture and navigation

### Primary areas

1. **Today:** operational overview, upcoming appointments, actionable alerts.
2. **Bookings:** calendar, staff availability, appointment detail, reschedule, no-show.
3. **POS & sales:** cart, services/products, discount, payment, refund, receipt.
4. **Cashbox & expenses:** shifts, opening/closing, income/expense movements, reconciliation.
5. **Customers:** profiles, visit history, consent/preferences, loyalty if enabled.
6. **Inventory:** products, stock movements, purchase/receiving, adjustments, low-stock alerts.
7. **Team:** staff, schedules, payroll and permissions.
8. **Reports:** sales, services, cash reconciliation, inventory and staffing.
9. **Settings:** business identity, taxes, currencies, locations, branding, access and integrations.

**Navigation contract:** persistent desktop side navigation; collapsible groups with clear current-page state; compact mobile navigation/drawer; consistent page header, breadcrumbs only where hierarchy requires them; unsaved-change guard on navigation. Use role-aware visibility **and** server-side authorization. No dead-end menu items.

### Page anatomy

`AppShell > PageHeader(title, description, breadcrumbs?, primaryAction?) > ContextBar(filters/date/location?) > MainContent > FeedbackLayer(toasts/dialogs)`. Each page MUST expose a clear title, primary action, loading/empty/error states and route-level access handling.

## 4. Tokens and theming

### Architecture

`Primitive -> Semantic -> Component`. **Component code MUST consume semantic/component tokens**, not arbitrary hex, spacing, shadows or z-index values. Primitive values live centrally.

| Category | Example naming | Rule |
|---|---|---|
| Primitive | `--ref-color-neutral-100`, `--ref-space-4` | Never used directly by feature UI |
| Semantic | `--surface-canvas`, `--text-primary`, `--border-subtle`, `--state-danger` | Stable meanings across themes |
| Component | `--button-primary-bg`, `--table-row-hover-bg` | Optional component-specific aliases |
| Motion | `--duration-fast`, `--ease-out` | Disabled/reduced when requested |
| Layering | `--z-dropdown`, `--z-dialog`, `--z-toast` | Centralized stacking |

### Color rules

- Themes: light and dark, plus selectable accent: indigo default; violet/cyan/emerald/gold optional.
- Accent means selected/primary action, **not** success. Status colors retain their semantic meaning independent of accent.
- Define on-accent and on-status foreground pairs for every supported theme/accent combination.
- Text contrast MUST meet >= 4.5:1 normal and >= 3:1 large text; UI component boundaries and focus indicators >= 3:1 where WCAG requires it.
- Charts MUST use distinguishable patterns/labels as well as colors. Print mode uses high-contrast ink-safe styles.
- Avoid using shadows/glows as the sole way to indicate selection.

### Type scale and typography

- Body: `IBM Plex Sans Arabic`, fallback `Alexandria`, `Cairo`, `system-ui`.
- Display: `Alexandria`, fallback `IBM Plex Sans Arabic`, `system-ui`.
- Numeric tabular figures: `font-variant-numeric: tabular-nums`; apply a Latin mono face only if it does not break Arabic context.
- Baseline: body 15-16px; secondary 13-14px; captions/badges >= 12px unless independently validated; page headings 24-32px; line height Arabic body ~1.5-1.7.
- Avoid all-caps/tracking for Arabic. Never force uppercase on localized button text.
- Support browser text zoom to 200% and responsive reflow at 320 CSS px without content loss.

### Spacing, radius, density and responsive

- Base spacing unit 4px, standardized steps 4/8/12/16/20/24/32/48/64.
- Radii: small 6px, medium 8px, large 12px. Do not bind token names like `rounded-xl` to surprising sizes; use semantic names (`radius-sm/md/lg`).
- Default interactive control visual height 40px desktop, 44-48px touch. **Target size:** minimum 24x24 CSS px under WCAG 2.2 AA exceptions, with product touch target **44x44px** preferred.
- Breakpoint starting points: <768 mobile, 768-1023 tablet, >=1024 desktop; adapt components by container width, not device labels alone.
- Table-heavy pages on mobile: prioritize essential columns, provide row-detail sheet, and allow deliberate horizontal scrolling with visible affordance; never silently truncate financial values.
- Dense/comfortable display modes MAY be offered for power users; persist preference per user if supported.

## 5. RTL, i18n, locale and financial formatting

- Set `lang` and `dir` at document root based on locale; use CSS logical properties (`margin-inline-start`, `padding-inline-end`, `inset-inline-start`, `border-inline-start`).
- Mirror directional navigation icons, not universal icons (search, print, currency). Test dialogs, dropdown anchors, charts and keyboard navigation in both directions.
- Use `Intl.NumberFormat` and `Intl.DateTimeFormat` with explicit locale and business timezone. **Do not assume** Arabic locale always implies Eastern Arabic digits; make digit policy configurable/tested. Use consistent digits in transaction IDs and exported references.
- Isolate mixed-script IDs, phone numbers, URLs, SKUs and money with `<bdi>` or `dir="auto"` where appropriate. Phone numbers and machine IDs must retain readable order.
- Store money as integer minor units or fixed-precision decimal server-side, never binary floating-point for authoritative calculations. Currency precision and rounding rules come from backend configuration.
- Never infer currency solely from UI language. Display amount, ISO currency code/symbol and negative sign consistently; validate EGP configuration for Egyptian deployment.
- All strings in locale dictionaries, including validation errors, aria labels, print labels, notifications and empty states. No embedded English strings in Arabic flows.
- Arabic pluralization, gender-neutral messages where possible, date/time/calendar and week-start settings require locale testing.

## 6. Interaction patterns and behavior contracts

### Global state matrix (every data component)

| State | User experience | Engineering requirement |
|---|---|---|
| Initial | Stable shell; no layout jump | Known dimensions or skeleton |
| Loading | Progress/skeleton; critical actions disabled | Prevent duplicate submits; `aria-busy` |
| Empty, first use | Explain purpose + clear primary CTA | Distinguish from zero search results |
| Empty, filtered | “لا توجد نتائج مطابقة” + clear filters | Preserve filter context |
| Success | Confirm action and next step | Update visible data from server truth |
| Validation error | Inline field error and summary if multiple | Focus first invalid field; retain input |
| Network/server error | Human-readable recovery action | Retry safe idempotent reads; log correlation ID |
| Permission denied | Explain access restriction without leaking data | Backend enforces authorization |
| Conflict/stale data | Show fresh values and retry/review | Version check / optimistic concurrency |
| Offline | Visible connectivity state | No false confirmation of financial writes |

### Feedback

- **Toast:** non-critical confirmation, short-lived, screen-reader announced; never sole record of a financial transaction.
- **Inline banner:** persistent warnings or degraded service.
- **Dialog:** focused confirmation/short input; must trap focus, close appropriately and restore focus.
- **Drawer/sheet:** contextual editing and details; avoid nested drawers/dialogs.
- **Destructive confirmation:** explicit action and consequences; for high-risk financial corrections prefer reversal/adjustment workflow over delete.
- **Undo:** only when operation can genuinely be reversed without corrupting records; otherwise use documented reversal.
- **Save:** show pending state, prevent accidental double submission, and retain entered data after recoverable failures.

### Forms

- Labels always visible, required/optional semantics clear, helper text before error.
- Validate format locally for speed; server remains authoritative for business rules, permissions and concurrency.
- Error copy: what failed + how to fix it, e.g. `المبلغ لازم يكون أكبر من صفر`.
- Preserve form data after failure; warn before discarding edits.
- Dates/time: locale-aware picker + editable input where practical; handle timezone, DST and staff availability on backend.
- Numeric inputs: do not allow ambiguous decimal separators; show unit/currency next to field.

### Search, filters and data tables

- Search has explicit scope, clear button and debounced requests where appropriate (e.g. 250-400ms).
- Filters can be reset individually/all; show active filter count; date ranges are explicit inclusive/exclusive as defined by API.
- Table MUST support stable sorting, empty/loading/error states, accessible column headers, pagination or virtualization based on dataset size, row action menu and keyboard focus.
- Server-side filtering/pagination for large datasets; API returns total or cursor contract. Never assume client-side totals equal full dataset totals.
- For financial tables: fixed decimal alignment, non-truncated amounts, clear debit/credit or in/out labels, explicit date/time and reference number.
- Export must respect active filters, permissions and dataset scope; show export status for large jobs; avoid exposing hidden personal fields.
- Saved views, column visibility, bulk actions and sticky headers are SHOULD features, enabled only where they improve real workflows.

## 7. Component library contract

Each shared component MUST have: API/props, variants, all interaction states, accessibility semantics, RTL/LTR, responsive behavior, examples, tests, and a migration note when changed.

| Component | Required variants and states | Critical behavior |
|---|---|---|
| `AppButton` | primary, secondary, tertiary, danger; idle/hover/focus/pressed/loading/disabled | loading blocks duplicates; icon placement logical |
| `AppIconButton` | default/danger; tooltip/focus/disabled | accessible name; >=44px preferred touch target |
| `AppInput` / `AppNumberField` | normal/error/disabled/read-only | label, hint, errors, locale-aware numeric parsing |
| `AppSelect` / `AppCombobox` | single/multi/searchable; empty/loading/error | keyboard, typeahead, popup positioning in RTL |
| `AppDateTimePicker` | date/time/range | locale, timezone, invalid ranges |
| `AppDialog` / `AppDrawer` | confirmation/form/details | focus trap, return focus, escape semantics |
| `AppDataTable` | compact/comfortable; loading/empty/error | sorting, pagination, row actions, aria headers |
| `AppStatCard` | standard/critical/trend | value + unit + comparison period; no color-only status |
| `AppFilterBar` | simple/advanced | query state reflected in URL where appropriate |
| `AppPageHeader` | title/subtitle/actions/breadcrumbs | one page H1, predictable action hierarchy |
| `AppBadge` | neutral/success/warning/danger/info | >=12px default text, label not just color |
| `AppToast` / `AppBanner` | success/info/warning/error | accessible announcement, appropriate persistence |
| `AppEmptyState` / `AppErrorState` | first-use/filtered/failure | next-step CTA and retry |
| `AppSkeleton` | matching target geometry | no misleading fake content, reduced motion |
| `AppMoney` / `AppDateTime` | positive/negative/zero, locale | authoritative precision, bidi isolation |
| `AppPermissionGate` | allowed/hidden/disabled | UX only; **never** replaces API authorization |

**Proposed repository boundaries** (adapt to actual structure, do not create duplicates blindly): `src/design/tokens`, `src/components/ui`, `src/components/patterns`, `src/features/<domain>`, `src/i18n`, `src/test/ui`. Keep feature business logic out of primitive components.

## 8. Domain-specific journey standards

### A. Cashbox: money movement (first migration target)

1. Show active cash shift, location, currency, opening balance, cash in/out and calculated expected balance with timestamp.
2. Primary CTA: `إضافة حركة`; secondary actions: filter, export, reconciliation.
3. Movement form: type (income/expense), amount, category, payment method, date/time if authorized, note, linked entity/reference where relevant.
4. Validate positive amount, allowed payment method, open shift, permission, category and business constraints on backend.
5. On submit: disable button, attach idempotency key, use transactionally safe backend command; show pending.
6. On success: show immutable reference ID, updated server-confirmed balance and receipt/print action.
7. On timeout: **do not blindly retry**; query operation by idempotency key/reference before re-submitting.
8. Corrections: reversal/adjustment with reason, actor, timestamp and audit record. No silent deletion of posted movements.
9. Reconciliation: expected vs counted cash, variance, required reason/approval per policy, lock closed shift from ordinary editing.
10. Permissions: view, create, reverse, reconcile, export and approve are separate server-side capabilities.

**Acceptance examples:** double click produces one posted movement; stale balance prompts refresh; no closed-shift posting; RTL monetary values read correctly; permission denial leaks no transaction data.

### B. Bookings

- Show staff/service duration, availability, overlap conflict and timezone before confirmation.
- Rescheduling preserves appointment identity/history; send notifications only after successful commit.
- No-show/cancel statuses have reason and business-rule impacts; avoid accidental one-click cancellation.
- Calendar keyboard access and mobile agenda alternative are required.

### C. POS

- Explicit subtotal, discount, tax (if applicable), fees, total, paid and change/due.
- Prices and tax/discount calculations are backend authoritative; UI preview is advisory.
- Handle split payments, partial payments, refunds and receipt failure without duplicating sale.
- Keep sale/receipt identifiers and audit trace accessible after checkout.

### D. Inventory

- Show on-hand, reserved, available, reorder threshold and unit of measure separately.
- Stock adjustments require reason and audit; prevent negative stock if business policy disallows it.
- Receiving and transfers must be atomic or clearly staged; avoid phantom stock from optimistic UI.
- Large lists need server pagination, search and export with permissions.

### E. Reports

- Every KPI names its date range, timezone, currency, source and refresh timestamp.
- Filters remain visible in exports/print; charts have table alternatives and accessible summaries.
- Distinguish gross sales, net sales, refunds, cash received and profit; do not mix definitions.
- Printing uses dedicated print CSS, A4/receipt profiles, page breaks and Arabic font checks.

### F. HR and payroll

- Personal/salary fields masked by role; exports audited and limited.
- Payroll status progression is explicit: draft -> reviewed -> approved -> paid, with permissions and immutable history.
- Staff schedules handle overlapping shifts, leave and changes with conflict feedback.

### G. Settings and public booking

- Business branding: logo upload with MIME/signature checks, dimensions, preview, fallback and safe storage; size policy must be backend-enforced (20 MB if adopted as product requirement).
- Public booking: fast mobile flow, clear service/price/duration, consent and accessible confirmation; no internal admin data exposed.

## 9. Accessibility specification

- Target **WCAG 2.2 AA**; test perceivable labels, focus order, keyboard, visible focus, text resize/reflow, errors and status announcements.
- No keyboard traps except intentionally managed modal focus; dialog focus restored on close.
- Form errors linked with `aria-describedby`; summary links to affected fields.
- Use native semantic controls before custom ARIA widgets.
- Target >=44x44px touch areas for primary mobile actions; WCAG 2.2 AA target-size criterion has a 24px minimum with exceptions, so distinguish product standard from conformance minimum.
- Support `prefers-reduced-motion`; no essential information communicated through animation.
- Test with keyboard only, browser zoom, Android TalkBack and/or iOS VoiceOver, plus a desktop screen reader (NVDA recommended).

## 10. Motion and visual behavior

- Fast feedback 100-150ms; normal transitions 150-250ms; drawers/dialogs 200-300ms **targets**, not mandatory animations.
- No bounce/spring on money totals, data grids or transaction confirmations.
- Loading placeholders match final layout to limit shift.
- All animations disabled or minimized with reduced-motion preference; no infinite decorative motion in operational pages.

## 11. Technical contracts and security boundaries

- **API response pattern:** typed success/error shape; machine-readable error code, localized presentation mapping, optional field errors, correlation ID, and version/ETag where concurrency matters.
- **Authorization:** API checks every read/write/export, independently of hidden UI controls.
- **Idempotency:** financial posting, POS checkout, refunds and other sensitive writes use backend-enforced idempotency keys.
- **Consistency:** balances, stock and payment totals come from committed backend data; invalidate/revalidate affected queries after mutations.
- **Audit:** actor, timestamp, action, entity ID, before/after where appropriate, reason, request correlation ID. Never log secrets or sensitive payment credentials.
- **Privacy:** minimize PII in tables/toasts, mask based on role, audit exports, sanitize filenames and protect uploaded images.
- **Error resilience:** retry reads safely; handle 401/403/409/422/429/5xx separately; never imply a timed-out write definitely failed.
- **Observability:** measure task failures, API latency, client errors, slow routes and web vitals without recording personal data.

## 12. Performance budgets and verification

| Metric | Initial target | Notes |
|---|---|---|
| LCP | <= 2.5 s at p75 | Core Web Vitals good threshold; measure field data |
| INP | <= 200 ms at p75 | Real user interaction responsiveness |
| CLS | <= 0.1 at p75 | Stable UI, especially data tables and fonts |
| Table interaction | no perceptible blocking on representative dataset | Benchmark realistic 1k/10k/100k server-side records |
| Initial JS payload | set budget after baseline | Route splitting; avoid arbitrary unsupported number |

Original v1 goals (LCP <=1.6s, TTI <=1.2s) are aspirational and not proof of performance. Prefer LCP/INP/CLS for release reporting; record actual hardware/network conditions.

## 13. Quality gates and test matrix

### Automated

- `npm run lint-ui`, `npm run type-check`, `npm run build` (adapt to actual package scripts).
- Vitest/Testing Library: component state contracts, form validation, locale parity, RTL logical CSS, token usage.
- Playwright: critical cashbox, booking and POS flows; keyboard; responsive viewport snapshots; light/dark and AR/EN.
- axe-core: automated accessibility checks; supplement with manual testing.
- Visual regression: Storybook + Chromatic or Playwright screenshots; approve intentional changes.
- API integration: idempotency, authorization, conflict, invalid amounts, closed shifts and export scope.

### Mandatory matrix per critical page

| Dimension | Minimum cases |
|---|---|
| Locale | Arabic RTL, English LTR |
| Theme | Light, dark; all enabled accents for contrast |
| Width | 320, 375, 768, 1024, 1440 CSS px |
| Interaction | Mouse, touch, keyboard, focus restoration |
| Data | Empty, normal, long text, large numbers, negative/zero, loading, error |
| Role | Allowed, read-only, forbidden |
| Network | Normal, slow, offline, timeout, retry |
| Browser | Current Chrome, Edge, Safari, Firefox where supported |

**Release blockers:** incorrect balance/total; duplicate financial posting; unauthorized data exposure; unresolvable keyboard trap; critical contrast/focus defect; broken RTL transaction identifiers; lost input on recoverable failure; major mobile overflow on core flow.

## 14. Rollout plan with max three files changed per implementation step

> Each step changes **at most 3 existing/new project files**, with explicit diff review and tests. The spec itself is delivered separately; no application code is modified by this document.

| Stage | Goal | Example <=3-file change set | Exit criterion |
|---|---|---|---|
| D0 | Baseline audit | No code edits | Inventory of components, tokens, routes, failures, screenshots |
| D1 | Token semantics | `tokens.css`, theme provider, token test | Light/dark and accent contrast verified |
| D2 | Arabic type & logical spacing | typography CSS, shell layout, RTL test | No visual regressions in AR/EN |
| D3 | Shared buttons/forms | button, input, component test | States, focus, loading, validation pass |
| D4 | Feedback primitives | dialog, toast, accessibility test | Focus and screen reader checks pass |
| D5 | Cashbox data patterns | cashbox view, shared table, table test | Accurate totals, states, keyboard behavior |
| D6 | Cashbox transaction safety | cashbox form, API client, flow test | Idempotency/conflict/error behavior validated with backend |
| D7 | Reports | report view, print styles, report test | Date/currency definitions, accessible exports |
| D8 | Inventory | inventory view, shared filter, test | Stock semantics, permissions, mobile usability |
| D9 | HR/expenses | one screen or component per small step | Sensitive data/permissions audited |
| D10 | POS/bookings | one critical journey per small step | No duplicate payments/bookings; conflict UX |
| D11 | Public site/settings | small scoped increments | Accessible mobile booking and safe branding |
| D12 | Hardening | tests/config/docs in <=3 files each iteration | Full release matrix, rollback plan, metrics |

**Important:** file names above are illustrative. Inspect repository before choosing actual paths. Backend changes may require separate, equally small steps; do not claim transaction safety from UI changes alone.

## 15. Ready-to-use acceptance checklist (per page)

- [ ] Page has clear title, main action, navigation and empty state.
- [ ] Uses semantic tokens; no feature-specific magic colors/type sizes.
- [ ] Arabic RTL and English LTR are both tested, including mixed-script content.
- [ ] Light/dark and all enabled accents pass contrast review.
- [ ] Mobile 320px works without hidden critical actions or truncated money.
- [ ] Forms retain input on failure and explain correction.
- [ ] Loading, empty, filtered-empty, success, error, forbidden, conflict and offline states are handled.
- [ ] Keyboard focus and screen reader labels/announcements work.
- [ ] All amounts and business rules are verified by backend.
- [ ] Duplicate writes are prevented server-side where required.
- [ ] Export and print respect filters, locale and authorization.
- [ ] Automated tests and visual snapshots are reviewed.
- [ ] No critical accessibility, privacy or financial correctness defects remain.
- [ ] Owner, date, test evidence and known exceptions are recorded.

## 16. Decision log: deliberate improvements from v1

| v1 issue | v2 decision |
|---|---|
| 9-10px badges | Default >=12px for readable Arabic labels |
| 36px input | 40px desktop, 44-48px touch recommendation |
| Uppercase/tracked buttons | Never apply forced uppercase to Arabic |
| `rounded-xl` = 6px ambiguity | Semantic radius names and consistent mapping |
| Arabic digits prescribed universally | Explicit configurable digit policy |
| UI-only gates | Include backend permission, idempotency and audit contracts |
| Page reformat phases only | Add product journeys, acceptance criteria and staged tests |
| Performance target without measurement plan | Use p75 field LCP/INP/CLS and baseline |
| WCAG 2.1 AA | Target WCAG 2.2 AA with manual verification |

## 17. References and implementation aids

- W3C WCAG 2.2: https://www.w3.org/TR/WCAG22/
- WAI-ARIA Authoring Practices: https://www.w3.org/WAI/ARIA/apg/
- MDN CSS logical properties: https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_logical_properties_and_values
- MDN Intl.NumberFormat: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat
- web.dev Core Web Vitals: https://web.dev/articles/vitals
- Storybook: https://storybook.js.org/
- Playwright: https://playwright.dev/
- axe-core: https://github.com/dequelabs/axe-core

These links are reference starting points; version and compatibility must be checked against the actual project before installation.

---

### Adoption note

This is **Product Design System v2.0**, a complete cross-functional specification for the current Salon Pro scope. It is **not** an assertion that components, tests, APIs, or security controls already exist. First execution step: run D0 audit against the repository, then apply D1 with no more than three changed files.
