# AGENTS.md — Salon Management Pro

Project instructions for any agent working in this repository. Everything below was
read out of the code; where a code file and a document disagree, **the code wins**.

---

## 1. What this product is

Salon Management Pro is an Arabic-first salon operating system (ERP) sold as a Windows
desktop app for a barbershop, with a separately deployed public booking site. The
repository has three parts, and a change usually belongs to exactly one of them:
**`backend/`** is a FastAPI + SQLAlchemy 2.0 service (`fastapi==0.141.1`,
`sqlalchemy==2.0.35`, `alembic==1.13.3`, `psycopg2-binary`) that owns the domain model,
the money, the scheduling and the auth, running on SQLite by default and PostgreSQL in
CI; **`frontend/`** is a React 18 + TypeScript + Vite + Tailwind application that also
ships as an Electron desktop shell (`electron-main.cjs`, packaged with electron-builder)
and is the ERP's single UI; **`public-site/`** is a separate, lighter Vite + React
marketing/booking site deployed on its own (Netlify/Vercel config), with its own
`lint`/`typecheck`/`test:*` scripts and its own i18n. Roles in the ERP are OWNER,
ADMIN, MANAGER, CASHIER, BARBER and ACCOUNTANT.

---

## 2. Commands that matter

### Dev entry points

| Command | What it does |
| --- | --- |
| `.\run.ps1` | The normal way to work. Starts uvicorn on **:8000** and vite on **:5173**, waits for each to answer, then opens the browser (`run.ps1:57-58`, `:181-186`, `:215-217`). Stop with `.\stop.ps1`. Flags: `-Fresh`, `-Seed`, `-Install`, `-BackendOnly`, `-FrontendOnly`, `-NoBrowser`. |
| `cd backend; python -m uvicorn app.main:app --reload --port 8000` | Backend alone (`README_RUN_PROJECT.md:109`). |
| `cd frontend; npm run dev` | Frontend alone, on :5173 (`README_RUN_PROJECT.md:136`). |

`5173` is the only frontend port and it runs with `--strictPort`, so a clash fails
loudly instead of silently drifting to 5174.

### Gates — run these before you claim anything works

| Gate | Command | Where |
| --- | --- | --- |
| Frontend lint | `npm run lint` | in `frontend/` (`frontend/package.json:22`, `ci.yml:201`) |
| Frontend typecheck | `npm run typecheck` | in `frontend/` (`frontend/package.json:32`, `ci.yml:206`) |
| Frontend tests | `npm run test:run` | in `frontend/` (`frontend/package.json:26`, `ci.yml:223`) |
| Backend tests | `pytest` | in `backend/` (`ci.yml:101`) |
| Migration drift | `alembic check` | in `backend/` (`ci.yml:168`) — hard-fails on any drift between models and migrations |
| Secret scan | `python scripts/scan_secrets.py` | from the repo **root** (`ci.yml:433`) |

Note the working directory: `npm run lint|typecheck|test:run` exist in `frontend/` and
`public-site/`, **not** in the root `package.json` (whose only script is a failing
`test` stub). Running them from the repo root is a no-op error, not a pass.

`scripts/scan_secrets.py` is a fast pre-commit convenience; CI's authoritative SAST
gates are Bandit (`backend/scripts/scan_python_security.py`) and Gitleaks
(`ci.yml:358-368`).

### Desktop release

| Script | Purpose |
| --- | --- |
| `tools/release/build-release.ps1` | Builds UI + frozen backend + package, then asserts the result. `-Phase all\|build\|package`. PowerShell 5.1 compatible. |
| `tools/release/assert-package.ps1` | The single source of truth for "is this package startable". Both the local release script and CI call it; a package that cannot start is rejected rather than shipped. |

### Reports test harness

`backend/scripts/reports_sandbox.py` seeds a throwaway catalogue + deterministic sales
history into a temp SQLite file, then serves a **backend on :18001** and a **frontend
preview build on :5174** pointed at it (`backend/scripts/reports_sandbox.py:12-13`,
`:47-48`). Nothing it writes touches the developer's install or the repository. Use it
to verify a reports/analytics page end-to-end without polluting real data.

---

## 3. Hard-won conventions — the ones that are easy to break

Each of these exists because something shipped broken. Break them deliberately and
knowingly, never by accident.

### Runtime data lives OUTSIDE the repository

The DB, uploads, generated invoices/receipts, backups and logs must never live inside
the repo. **The resolution order is decided by `backend/app/core/paths.py` — that file
is the reference, not this document and not any other doc.** It is: env override
(`SALON_DATA_DIR` / `SALON_EXTERNAL_DIR` / `EXTERNAL_DATA_DIR`) → portable sibling of
the packaged exe → a sibling folder of the project in dev (`parents[4]`, i.e.
`Downloads\SalonPro_External`) → `Documents\SalonProData` as a fallback
(`paths.py:10-18`, `:39-63`, `:67-72`).

Why it matters: the index was once `parents[3]`, which is the project folder itself,
so the data lived *inside* the repo and was destroyed with it (`paths.py:44-51`).
Likewise a relative `sqlite:///` URL used to resolve against the CWD, which split the
dev backend's DB (`backend/salon_pro.db`) away from the external uploads folder and
from the packaged app's DB — two databases and one uploads folder, which is how a photo
the database still referenced went missing from disk (`paths.py:110-136`). Never
hardcode a path to the data dir; call `get_data_dir()` / `get_db_path()` /
`get_uploads_dir()` / `get_pdf_dir()` / `get_receipt_dir()`.

### Every money path goes through the same calculation path

There is one calculation path for money, and it is `PosCheckoutService.calculate_totals`
(`backend/app/services/pos_checkout_service.py:564`) for direct sales, with
`recompute_invoice_totals` (`backend/app/core/invoice_totals.py:19`) as the shared
recompute used by discount approval (`backend/app/api/v1/endpoints/discount_approvals.py:200-202`).
The direct sale computes loyalty and points discounts, enforces the owner's
cashier-discount cap (`pos_checkout_service.py:583-597`), rejects a disabled payment
instrument (`:560`), computes per-line barber commission (`line_commission_amount`,
`:208-218`, applied at `:512`) and applies VAT (`effective_tax_rate` at `:636`,
`tax_amount` at `:646`).

The **draft submission path currently differs** — `finalize_draft`
(`backend/app/api/v1/endpoints/invoices.py:1837`) adds only the service charge itself
(`invoices.py:1939-1949`), with no VAT layer, no barber commission and no
cashier-discount cap, so a draft and a direct sale can produce different totals for
the same basket. It does mirror the manager-approval gate for an above-limit total
(`invoices.py:1916-1936`), but not the cap itself. That divergence is the open finding
**SYS-001** (`docs/reports/2026-12-27-delivery-readiness-audit-ar.md:44`).

**A change must not add a third path.** Any new way to compute a total, a tax, a
commission or a discount has to route through the existing calculation/validation
service, or SYS-001 grows a sibling instead of being closed.

### Timestamps are naive UTC; the salon timezone is Africa/Cairo

Stored timestamps are **naive UTC** — `utc_now()` / `utc_now_naive()` are the only
things that should hit the database (`backend/app/core/clock.py:66-83`). The salon
timezone is `Africa/Cairo` (`clock.py:29`), overridable via `SALON_TIMEZONE`.

Consumers must convert with `utc_to_salon_naive` / `salon_to_utc_naive`
(`clock.py:215-249`) — the first turns a stored naive-UTC stamp into the salon's
wall-clock reading, the second is its inverse. Do not hand-roll the offset. Comparing
a naive local "today" against a stored UTC column silently drops rows and shifts the
day boundary by the UTC offset — that is how a till report under-reports money and how
a 01:00 sale lands on yesterday (`clock.py:132-172`).

`clock.py` also has `salon_now()` for wall-clock "is the salon open right now",
`salon_day_bounds_utc()` for a salon calendar day, `to_salon_wallclock()` for reporting
code, and `as_utc_naive()` for rows that predate the aware columns.

### The UI is Arabic-first and RTL — physical direction utilities are banned

The app ships Arabic (RTL, default) plus a real English (LTR) locale, so a utility
that names a physical side (`ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`,
`border-l`, `border-r`) puts a margin or a border on the wrong edge the moment the
locale flips. Use the **logical** utilities instead: `ms-`, `me-`, `ps-`, `pe-`,
`start-`, `end-`, `border-s-`, `border-e-`.

The guard is `frontend/scripts/audit-rtl.mjs` (`npm run audit:rtl`). **Its current
output over-reports**, so read the report as a to-do list, not as a verdict:
* it prefix-matches, so colour utilities collide with the physical list —
  `border-l` matches `border-line/10`, `border-r` matches `border-red-200`;
* it scans its own test fixtures, so `frontend/src/test/rtl-logical-spacing.test.ts`
  (the top hit, 14) is the audit's own vocabulary, not product code;
* it also flags `left-1/2`, which the script itself documents as a correct centring
  idiom that must not be migrated blindly (`audit-rtl.mjs:47-57`).

Measured on the current tree: **610 physical-direction utilities across 386 files**,
most of them false positives. Fix real hits; do not chase the count to zero.
`npm run codemod:rtl:check` is the migration helper.

### User-facing strings live in the locale files, and ar/en parity is exact

Every user-facing string belongs in `frontend/src/i18n/locales/{ar,en}/` (13 namespace
files per locale: `appearance`, `bookings`, `common`, `customers`, `daily`,
`dashboards`, `invoices`, `owner`, `pos`, `reception`, `routes`, `schedule`). A key
added to `ar` and forgotten in `en` ships the Arabic string inside the English UI —
nothing crashes and typecheck passes.

**ar/en key parity is currently exact and must stay exact.** It is enforced by
`frontend/src/test/i18n.test.ts:61-88` ("has identical key sets in every locale"), which
also rejects empty values, mismatched `{{placeholders}}`, unregistered namespaces and
Arabic leaking into `en` (and vice versa). A change that adds a key must add it to
both locales in the same commit.

### The route registry is the frontend's single source of truth

`frontend/src/app/route-registry.tsx` is the entry point for the frontend: the router,
the sidebar, the mobile bottom bar, the command palette, the header title and the
permission matrix all derive from `APP_ROUTES` (`route-registry.tsx:264-272`). A page
is registered there once and appears everywhere at once, so the menus cannot drift from
the guards. Do not register a page in a second place.

**Every page is lazy-loaded** — the component loaders are `lazy(() => import(...))`
(`route-registry.tsx:179-257`), and a new page follows the same pattern.

### The desktop app provisions its own SECRET_KEY and never rotates it

On first run the Electron shell generates a `SECRET_KEY` (and the owner password) and
writes them to **`<external>/Data/secrets.json`** — next to `salon_pro.db`, outside the
app bundle (`frontend/electron-first-run-secrets.cjs:18-42`, `:114-117`;
`frontend/electron-main.cjs:125`, `:339`, `:411`).

The secret is **never rotated**. `SECRET_KEY` signs every access and refresh token the
backend issues, so rotating it logs the whole installation out and forces a re-login
nobody asked for. It is deliberately not inside the bundle (an update replaces the
bundle wholesale) and not in the repo (machine-specific, absent on the machine the app
is installed on). An operator can override it by dropping their own `secrets.json`
into `<external>/Data` before the first launch.

### The design system reference is `design-system/salon-management-pro/MASTER.md`

The authority chain is `PRODUCT.md` (business rules) → `DESIGN.md` v2.0 (the full
contract) → `design-system/salon-management-pro/MASTER.md` (the retrieval digest) →
`frontend/src/styles/tokens.css` + `frontend/tailwind.config.js` (the actual values)
(`MASTER.md:5`). Per-page overrides live in `design-system/salon-management-pro/pages/`
and override the Master for that page (`MASTER.md:6`; the folder currently holds
`public-site.md` only). The ERP surface is dense, RTL-first, indigo-accented and
dark-leaning; the public site is light and editorial.

---

## 4. SKILLS — the project's skill library

The project's skill library is **`.opencode/skills/`** — **30 skills**, one directory
per skill, each with a `SKILL.md` whose front matter carries `name:` and
`description:`. The runtime loads them from the shared skills directory, which is a
junction onto `.opencode/skills/` — so an edit in the repository takes effect
immediately, and there is exactly one source of truth.

**`using-superpowers` is the entry point.** Start there: it tells the agent to check the
skill list *before* responding to anything, and to invoke a relevant skill before
exploring code or asking a clarifying question.

### Which skill for which task

| Skill | Use it for |
| --- | --- |
| `using-superpowers` | The entry point — check the skill list before any response or action. |
| `writing-plans` | Before touching code for a multi-step change. |
| `brainstorming` | Before designing a feature — deciding what to build, not how. |
| `executing-plans` | Running an existing plan (a written plan is already on hand). |
| `subagent-driven-development` | Implementing a plan task by task, with a fresh reviewer per task. |
| `dispatching-parallel-agents` | Two or more independent problems that can run concurrently. |
| `systematic-debugging` | Any failure, before guessing at a cause. |
| `test-driven-development` | Implementing any feature or bugfix, before writing the implementation. |
| `verification-before-completion` | Before claiming anything works — run the gate, read the output. |
| `requesting-code-review` | Before merging a branch. |
| `receiving-code-review` | When review feedback arrives, before implementing it. |
| `finishing-a-development-branch` | After the work is done — merge, keep, or delete the branch. |
| `using-git-worktrees` | To isolate a batch of work from the current checkout. |
| `unslop-anything` | Finding and fixing AI-generated, template-looking UI. |
| `ui-styling` | Building polished, accessible interfaces with shadcn/ui + Tailwind. |
| `design-system` | Token architecture, component specs, spacing/typography scales. |
| `impeccable` | Auditing, polishing or hardening an existing interface. |
| `ui-ux-pro-max` | UI/UX design intelligence for reviewing or building interfaces. |
| `design` | Comprehensive design work: identity, tokens, logo, corporate artifacts. |
| `brand` | Brand voice, visual identity, messaging, brand consistency. |
| `banner-design` | Banners and other creative assets for ads, heroes and print. |
| `webapp-testing` | Browser verification of a page (Playwright) — screenshots, behaviour, debugging. |
| `writing-skills` | Creating, editing or verifying skills before they ship. |
| `safe-find-skills` | Discovering, comparing and security-reviewing skills before installing one. |
| `mcp-builder` | Building an MCP server. |
| `xlsx` | Spreadsheets (`.xlsx`/`.xlsm`/`.csv`) — read, edit, create, charts, formulas. |
| `pdf` | PDFs — read, extract, fill, generate, OCR. |
| `docx` | Word documents — create, template, edit, repair, convert. |
| `slides` | Presentations. |
| `diagnosing-superpowers` | When a skill-driven session went wrong and you need to know why. |

---

## 5. Before you commit

- [ ] **Run the gates** for what you touched: `npm run lint`, `npm run typecheck`,
      `npm run test:run` (in `frontend/`), `pytest` and `alembic check` (in `backend/`),
      `python scripts/scan_secrets.py` (repo root). Paste the real output — a gate you
      did not run is not a gate that passed.
- [ ] **One fix per commit.** A commit that fixes two things cannot be reverted,
      reviewed or bisected independently.
- [ ] **Write the commit body in this order:**
      1. the symptom, quoted verbatim (the error text, the wrong number);
      2. the cause;
      3. why no existing gate caught it;
      4. the change;
      5. the verification output — the actual transcript;
      6. the lesson, so the same class of defect is caught next time.

Do not write a one-line commit message. The body *is* the deliverable.
