# PRODUCT.md| Salon Pro Product Requirements & Operating Contract

> **Status:** Proposed v2.0. Existing repository observations are preserved below; new requirements are proposals until approved and verified.
> **Baseline:** Original `PRODUCT.md` retained verbatim below (except heading), followed by explicit v2 contract sections.
> **Owner:** Ahmed Adel Ibrahim Ismail. **Deployment reality:** one salon, Windows/local-first.

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The salon's own team, not the general public:

- **Owner** — full back office: dashboards, financials, payroll, HR, permissions, settings; needs trustworthy numbers and remote oversight.
- **Manager** — daily operations: approvals, attendance, reports, front-of-house oversight.
- **Cashier / front desk** — POS, bookings, schedule, customers, invoices; works fast, under time pressure, often with queues.
- **Barbers** — workstation view: their bookings, clients, earnings, availability; read-mostly, phone-adjacent usage.
- **Accountant** — finance review: reports, invoice adjustment requests, archives.

Customers are not operators. They only touch the product through the public booking/marketing site.

Situation: working on the salon floor or back office, mostly during opening hours, Arabic-speaking, on a Windows PC at the salon; printed paper (invoices, receipts) is part of the job.

## Product Purpose

Salon Pro runs the entire salon in one system: POS and invoicing (with offline queueing and split payments), bookings and schedule, customer records and loyalty, inventory, HR/attendance/payroll, expenses, financial and operational reports, permissions and audit logs — plus a customer-facing public site (booking + marketing) whose content is editable from the same back office.

Success means the salon runs its whole operation — from online booking through chair, till, end-of-day close, and payroll — without leaving the system or stitching together separate tools.

## Positioning

An all-in-one, Arabic-first salon operating system: the complete daily loop — booking → chair → till → payroll → reports — in one place, designed natively for Arabic RTL rather than translated from a foreign product. A neighboring product can copy individual modules; it cannot copy the integrated Arabic-first workflow for a real salon floor, including offline operation on the salon's own machine.

Note (open): the repo indicates this currently serves a single salon (Ahmed Adel Salon, per the repository name) with multi-salon/product generalization as the stated direction. Whether and how it becomes a packaged product for other salons (tenancy, onboarding, licensing) is **not decided** — see Capabilities and Constraints.

## Operating Context

- Front desk / POS during opening hours; barbers at workstations; owner/manager in the back office; accountant for finance.
- Windows desktop at the salon; optional Electron wrapper around the same web build (not a native design language); the public site deploys separately (Netlify/Vercel).
- Printed invoices and receipts; split payments; shifts; manager approval for discounts; offline-first operation with queued invoice replay.
- Business data and uploads live **outside the repository** (`SALON_DATA_DIR` / `Documents/SalonProData`); never committed to git.
- Arabic (ar, RTL) is the default UI language; English (en) is fully supported — `ar` default, both first-class.
- As of Nov 2026 the system runs on seed/demo data; a cutover to a real salon's production data has not happened yet.

## Capabilities and Constraints

Confirmed functionality (from the codebase): POS with offline invoice queue, shifts and sessions, customer typeahead, split payments, manager-approved discounts; bookings and schedule (day/week boards, mini calendar); customers (filters, merge, archive); invoices with archive, month lock and server-side filtering; inventory; HR, attendance, payroll and expenses; financial/operational/employee reports; granular permissions and audit logs; TOTP MFA enforced for owner/admin/manager (7-day grace); Argon2id password hashing; public site with owner-editable catalog (services, barbers, offers, gallery, reviews) and SEO/prerender tooling.

Constraints (confirmed):

- No Docker. Direct run on Windows (`run.ps1`); Python 3.12; Node.js ≥ 20; Vite 8.
- SQLite by default; PostgreSQL optional; schema changes via Alembic migrations.
- Offline operation and real printers/invoices are requirements; internet connectivity is optional, never a prerequisite.
- Business data stays outside the repo; the database and uploads are not version-controlled.
- Security baseline is not to be weakened: Argon2id, TOTP enforcement, audit logging, DB-sourced pricing.
- Bilingual ar/en with ar default and RTL; every new screen must work in both directions.
- WCAG 2.1 AA is the accessibility target (confirmed).
- Backup/restore and data residency are the salon's own machine — plan for local backup, not cloud sync, unless the owner asks.

Undecided / open:

- Multi-tenant packaging for the future multi-salon product phase: tenancy model, onboarding, licensing/pricing — not decided; current reality is one salon.
- Production cutover with real data: not scheduled/confirmed.
- Binding visual-identity commitments beyond Arabic-first RTL + bilingual: none confirmed; the incumbent gold-accent identity is current state, not a lock.

## Brand Commitments

- Name: **Salon Pro** (صالون برو) — used across the README, `public-site/site.config.json`, and the repository.
- Arabic-first and RTL-native; bilingual ar/en with ar as the default locale (`<html lang="ar" dir="rtl">`).
- Copy stays bilingual in parity — the i18n parity test fails the build if a locale drifts; new strings ship in both languages.
- Incumbent visual identity (near-black/near-white surfaces, gold accent `#D4AF37`, serif display type on the public site) is the current state — recorded as evidence, not as a binding commitment.
- Voice: professional, direct Arabic; no invented claims, offers, or numbers.

## Evidence on Hand

- **Seed/demo data only.** No real customer data, real testimonials, publishable reviews, client logos, or case studies exist yet (confirmed). Future work must not fabricate any of these.
- The codebase itself is the strongest evidence: the full ERP module set, the owner-editable public site, and review reports in `docs/` (POS, Bookings, Schedule — Arabic) documenting known gaps.
- `public-site` ships with demo catalog content (`src/lib/mockCatalog.ts`) and stock/placeholder media; treat all of it as demo until the owner supplies real assets.
- Site identity configuration exists at `public-site/site.config.json` (canonical `https://salon-pro.com`, `ar_EG` Open Graph).
- Absences to respect: no "trusted by" claims, no client counts, no ratings, no press — none exist.

## Product Principles

1. **The whole salon in one place** — every workflow stays inside the system; never push staff to a spreadsheet or a second tool.
2. **Arabic-first, RTL-native** — Arabic is the design's native direction, English a first-class equal; RTL is never a mirrored afterthought.
3. **Works where the salon works** — offline-first on the salon's own Windows machine; paper, printers, cash and walk-ins are first-class citizens.
4. **Trustworthy with money and people** — prices from the database, idempotent operations, audit trails, MFA; integrity over convenience, always.
5. **One salon today, many tomorrow** — keep today's single-salon reality simple and solid; don't build tenancy speculatively, and don't paint into a corner either.

## Accessibility & Inclusion

- Target standard: **WCAG 2.1 AA** (confirmed).
- Arabic RTL and English LTR are both supported; keyboard operation, focus visibility, contrast, touch targets and accessible names must hold in both directions.
- Form labels, error messaging and status announcements must be programmatic, not color-only.
- The repo already carries a11y tooling (vitest a11y suite, playwright a11y config, jsx-a11y lint rules); keep it green and extend it as screens change.

---

# PART II | v2.0 Product Requirements & Operating Contract

## 1. Source of truth, authority, and change control

- **Observed baseline:** The preceding sections describe repository-derived product context as of the original document. They are not a fresh independent code audit.
- **Approved commitments:** The original confirmed constraints remain authoritative until the owner approves a change: Windows/direct run, Python 3.12, Node.js >=20, Vite 8, SQLite default/PostgreSQL optional, Alembic, offline-capable POS, Arabic-first RTL, bilingual parity, Argon2id, TOTP enforcement, audit logs, DB-sourced prices, local data outside Git.
- **Proposed v2 contracts:** The requirements below are **design targets**. A developer or AI agent MUST inspect the current implementation and identify gaps before claiming support.
- **Conflicts:** Preserve the existing product contract first. A proposed design system goal (e.g., WCAG 2.2 AA) does not silently replace the confirmed WCAG 2.1 AA baseline. Log a decision and get approval before changing a commitment.
- **Decision record:** Each policy change records ID, proposal, owner, date, affected modules, compatibility risks, decision and evidence. Do not silently resolve undecided tenancy, licensing, public branding or production cutover.

## 2. Product scope and non-goals

### In scope today

- Single-salon operations: appointments, staff scheduling, walk-ins, POS/invoices, split payments, offline invoice queue, shifts, cashbox, customers/loyalty, inventory, attendance, payroll, expenses, reports, permissions, audit and owner-editable public booking/marketing site.
- Windows salon workstation, optional Electron shell, local printing, bilingual web UI, local backup/restore.

### Explicit non-goals until approved

- Multi-tenant SaaS architecture, subscription billing, license enforcement, mandatory cloud sync, cloud-only operation, Docker requirement, invented testimonials or production metrics.
- Treating demo catalog, placeholder photos, seed invoices or reviews as real production data.

### Deployment boundary

- Internal app is for salon operators; public website is for customers. Public APIs and assets must not expose back-office permissions or internal records.
- Business data and uploads MUST remain outside the source repository (`SALON_DATA_DIR` or configured local path). Never commit production DB, secrets, customer exports or backups.

## 3. Personas, goals and workflow ownership

| Persona    | Core job                                          | Must see                                             | Must not assume                                |
| ---------- | ------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------- |
| Owner      | Remote oversight, payroll, finance, configuration | Trustworthy consolidated figures, exceptions, audit  | Every action is safe without approval/audit    |
| Manager    | Daily operations, staff, approvals                | Shift state, schedule, approval requests             | Unrestricted access to all payroll or settings |
| Cashier    | Fast booking, checkout, receipts                  | Clear cart, payment, queue, printer and sync status  | Network is always available                    |
| Barber     | Personal schedule and earnings                    | Assigned appointments and authorized earnings        | Access to other employees' private data        |
| Accountant | Reconciliation, reports, archives                 | Traceable documents, adjustments, export controls    | Permission to post/reverse every transaction   |
| Customer   | Public discovery and booking only                 | Services, price/duration, availability, confirmation | Access to staff-only system                    |

**Permissions below are proposed defaults, not a description of current RBAC.** Actual privileges MUST be inventoried from backend enforcement before implementation.

## 4. Capability requirements and acceptance criteria

Each requirement needs: owner, API/data dependencies, authorization, UI states, test ID, status and evidence. `MUST` below denotes a target for release acceptance, not proof it exists today.

| ID         | Capability      | Requirement / acceptance test                                                                                                                             |
| ---------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR-POS-01  | Checkout        | A committed sale has one durable invoice reference and correct backend-calculated totals; double-submit/replay does not duplicate it.                     |
| PR-POS-02  | Split payment   | Sum of validated payment allocations equals total due (or explicitly recorded outstanding balance according to policy); no binary-float money arithmetic. |
| PR-POS-03  | Discounts       | Thresholds/approval policies enforced by backend; denial and audit are visible.                                                                           |
| PR-POS-04  | Printing        | After successful sale, receipt can be reprinted by invoice ID; printer failure never creates a second sale.                                               |
| PR-BKG-01  | Booking         | Slot availability is rechecked at commit; overlapping concurrent requests resolve deterministically and explain conflicts.                                |
| PR-BKG-02  | Reschedule      | Original booking identity and history retained; customer notification follows committed change.                                                           |
| PR-CUS-01  | Customer        | Merge/archive respects permission and preserves invoice/visit history; personal data not leaked in exports.                                               |
| PR-INV-01  | Inventory       | Movement has source, quantity, unit, reason and actor; policy on negative stock is explicit and enforced server-side.                                     |
| PR-CASH-01 | Cashbox         | Opening, movements, reconciliation and closing are auditable; posted movements are reversed/corrected, not silently deleted.                              |
| PR-HR-01   | Attendance      | Schedule and attendance changes are attributable; access scoped by role.                                                                                  |
| PR-PAY-01  | Payroll         | Draft, review, approve and pay states are explicit; formulas and approvals documented; approved payroll is traceable.                                     |
| PR-REP-01  | Reporting       | Every figure declares date range, timezone, currency, calculation basis and freshness; exports match authorized filters.                                  |
| PR-WEB-01  | Public booking  | Mobile and keyboard-accessible flow; no demo review or offer represented as genuine.                                                                      |
| PR-SET-01  | Content editing | Owner changes to services, staff, offers, gallery and business identity are validated and published according to a documented workflow.                   |

**Release evidence:** a requirement is `Verified` only with a linked automated/manual test and representative data. If an API or schema does not support the requirement, mark `Gap`, not `Done`.

## 5. Core business rules (policy decisions to validate)

### Financial rules

- Backend/database is authoritative for unit price, discount eligibility, tax configuration (if applicable), payment allocation and balance. Frontend estimates are non-authoritative.
- Money is represented using fixed-precision decimal or integer minor units according to currency rules. Define rounding, refund allocation and cancellation treatment in a single finance policy.
- Every posted movement/invoice/refund must have unique reference, actor, timestamp, source, audit trail and idempotency handling where replay is possible.
- Reversals must reference the original transaction and record reason/permission. Never silently edit posted financial history.
- Month locks and shift closures must block prohibited writes on the server, not only hide buttons.

### Booking rules

- Define service duration, buffer, working hours, leave, staff availability, double-booking policy, no-show and cancellation rules.
- Booking creation/reschedule must revalidate conflicts transactionally at commit.

### Inventory rules

- Define units, stock decrement timing (sale vs service consumption), adjustments, low-stock threshold and negative-stock policy.
- Audit stock movement and protect against concurrent stock decrements.

### Payroll rules

- Define commission base (gross/net), returns, tips, deductions, advances, attendance adjustments and pay period boundaries before automating formulas.
- Separate calculation, review, approval and payment permissions.

**Open policy items** are not to be invented. Record proposed rule, alternatives, approver and decision date.

## 6. Offline-first & synchronization contract

**Existing baseline:** offline invoice queueing is documented. The following is a target contract requiring verification against code and Windows deployment.

### State model

`Local draft → Queued (durably stored) → Sending → Server acknowledged → Synced` with explicit `Needs review` / `Retryable error` / `Rejected` branches.

### Requirements

1. **Durability:** queued invoices persist across application restart and power loss within storage guarantees. Verify actual storage mechanism and backup inclusion.
2. **Idempotency:** each logical invoice has stable client operation ID and backend-enforced idempotency key; replay returns the original result.
3. **Ordering:** define whether replay must preserve order per shift/device, especially for inventory and cashbox consequences.
4. **Conflict resolution:** do not silently overwrite prices, inventory, customer records or closed-shift state. Provide review/exception flow.
5. **Timeout ambiguity:** never tell cashier a transaction failed solely because acknowledgement timed out; check status by operation ID.
6. **Visible status:** queued count, last sync, retry status, blocking errors and printer state are visible to authorized staff.
7. **Security:** protect local queue and authentication material; no payment credentials or secrets in logs.
8. **Multi-device:** no assumption of offline cross-device consistency. Document whether one local server or several independent devices are supported.
9. **Recovery:** restore backup and reconcile queue IDs before replay to avoid duplicates.

### Required failure tests

- Kill app before enqueue completes; after enqueue; during send; after server commit but before response.
- Network disconnect/reconnect, repeated replay, duplicate key, changed server price, expired shift, stale permission, disk full, printer unavailable.
- Confirm no lost _acknowledged_ invoice and no duplicate posted invoice under supported conditions.

## 7. Permissions matrix (proposal; verify against backend)

`Allow`, `Conditional` and `Deny` are **illustrative defaults**. They must not override existing RBAC or policy without approval.

| Operation                   | Owner       | Manager     | Cashier     | Barber | Accountant  |
| --------------------------- | ----------- | ----------- | ----------- | ------ | ----------- |
| View consolidated finance   | Allow       | Conditional | Deny        | Deny   | Conditional |
| Create invoice              | Allow       | Allow       | Allow       | Deny   | Deny        |
| Approve restricted discount | Allow       | Conditional | Deny        | Deny   | Deny        |
| Close/reconcile cash shift  | Allow       | Conditional | Conditional | Deny   | Conditional |
| Edit payroll                | Allow       | Conditional | Deny        | Deny   | Conditional |
| View own schedule           | Allow       | Allow       | Conditional | Allow  | Deny        |
| Export customer PII         | Conditional | Conditional | Deny        | Deny   | Deny        |
| Edit business/site settings | Allow       | Conditional | Deny        | Deny   | Deny        |

**Implementation:** permissions checked at API/DB operation boundary; UI gating is only a convenience. Include `403` tests and audit of sensitive exports/approvals. Owner approval is required to finalize this matrix.

## 8. API, integration and data contracts

- Define for each module: endpoint, request/response schema, error codes, authentication, authorization, pagination, versioning, idempotency, concurrency and audit.
- Use consistent error handling for `401`, `403`, `404`, `409`, `422`, `429`, `5xx`, timeout and offline; map to bilingual messages without leaking internal details.
- Cross-module updates (POS→inventory, POS→cashbox, booking→checkout, payroll→finance) require documented ownership and transaction/event boundaries. Avoid distributed side effects without retry/reconciliation strategy.
- Print/export jobs use immutable reference IDs and explicit filters; printing failure must not rollback a committed financial transaction unless policy explicitly requires it.
- Database schema changes use Alembic migration review, forward/backward compatibility assessment, backups and test restore.
- SQLite is default and PostgreSQL optional. Do not assume identical concurrency semantics or use database-specific SQL without a compatibility decision.

## 9. Non-functional requirements

| Dimension     | Target / acceptance approach                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| Localization  | Arabic RTL default and English LTR parity, including errors, print, numbers and mixed-script IDs             |
| Accessibility | Existing commitment WCAG 2.1 AA; **proposed uplift** to WCAG 2.2 AA after approval and gap analysis          |
| Performance   | Measure LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 at p75 where field data is available; establish workstation baseline |
| Reliability   | No duplicate posted sale from retry; explicit recovery path for queue and failed printing                    |
| Security      | Maintain Argon2id, existing TOTP MFA policy, audit logging, server-side RBAC, no secrets in Git              |
| Privacy       | Role-scoped PII, sanitized logs, controlled exports and safe media uploads                                   |
| Printing      | Validate receipt width/layout, Arabic fonts, paper cut and reprint on actual Windows printer hardware        |
| Data recovery | Scheduled local backup with restore drill, retention and off-device copy policy approved by owner            |
| Operability   | Structured logs, correlation IDs, actionable health checks, documented local start/restart                   |
| Compatibility | Current supported Windows/browser/Electron configurations identified and tested, not assumed                 |

**Note:** 100% reliability cannot be asserted from tests; report failure modes, residual risk and recovery procedures.

## 10. Production cutover & acceptance gates

Current documented status is seed/demo data only, no confirmed real-data cutover. Do not treat the following as completed.

1. **Data readiness:** identify real-data source, mapping, deduplication, consent/privacy, migration dry-run and reconciliation totals.
2. **Security readiness:** verify role matrix, MFA, backup protection, secret rotation, audit and account recovery.
3. **Financial readiness:** sample invoice/refund/discount/shift/month-lock calculations with expected totals and idempotent replay.
4. **Offline readiness:** simulate disconnect/restart/replay and reconcile queue and invoices.
5. **Printer readiness:** test real Windows printer, Arabic receipt, cash drawer if present, reprint and failure handling.
6. **Backup readiness:** complete restore drill on separate test copy; document RPO/RTO after owner approval.
7. **Operations readiness:** user training, shift procedures, exception handling, support contacts, rollback/contingency plan.
8. **Public website readiness:** remove/demo-label placeholders; use only real approved services, prices, photos and claims.
9. **Release decision:** record owner sign-off, remaining risks and evidence. No implicit launch date.

## 11. Product success metrics (proposed, not measured)

| Metric                                 | Initial target                   | Instrumentation                                          |
| -------------------------------------- | -------------------------------- | -------------------------------------------------------- |
| Duplicate posted invoices from replay  | 0 in controlled failure tests    | Invoice IDs, operation IDs, replay audit                 |
| Lost acknowledged invoices             | 0 in controlled recovery tests   | Reconciliation of local/server references                |
| Booking completion time                | Median <60s for trained operator | Task timing on realistic scenarios                       |
| POS checkout time                      | Median <90s for trained operator | Timed workflow, with printer handling tracked separately |
| Backup restore verification            | 100% of scheduled drills pass    | Restore logs and reconciled counts                       |
| Critical permission bypass             | 0 known at release               | API security tests and manual review                     |
| RTL and bilingual critical regressions | 0 known at release               | Locale parity + visual/keyboard tests                    |

Metrics must have owner, denominator, measurement period and baseline before used for product claims.

## 12. Roadmap and dependencies

### Phase A: Single-salon excellence (current focus)

- Confirm actual implementation; close P0 correctness/security gaps; stabilize POS/offline, cashbox, booking, printer, backups and data integrity.
- Unify Design System and accessible Arabic/English workflows without disrupting operators.
- Execute real-device and restore drills before production cutover.

### Phase B: Multi-salon readiness (discovery only)

- Evaluate business case, branch hierarchy, data isolation, onboarding, backup model and licensing requirements.
- Keep interfaces modular but **do not** introduce tenancy until explicitly approved.

### Phase C: Commercial SaaS (future decision)

- If approved, specify tenant isolation, subscriptions, migrations, support, hosting, SLAs and compliance before building.

## 13. Multi-agent engineering operating rules

- **Read this file first** alongside `DESIGN.md`, design-system specs and actual code. The repository is evidence of implementation; this file defines intended product direction and constraints.
- **Chief Orchestrator** coordinates architecture, frontend, backend, database, finance, UX, security, QA, accessibility, integrations and DevOps reviews.
- Use real subagents only if the environment supports them. Otherwise simulate independent review _roles_ sequentially without false claims.
- **Audit first:** read-only discovery, evidence with file paths/lines/tests, risk ranking, no unapproved code edits.
- **Pre-implementation report:** issue IDs, root cause, proposed changes, exact files, API/data impact, alternatives, risks, tests and rollback.
- **Approval gate:** wait for explicit owner approval before modifying application code, dependencies or migrations.
- **Implementation:** scoped, backwards-compatible where possible, no fixed arbitrary file-count cap; all files and reasons declared in approved report.
- **Independent QA:** run relevant tests, verify diffs and data/permission safety; report tests not run honestly.
- **Post-implementation report:** changed files, results, regressions, residual risks, recommended next step; stop until next approval.
- **Conflict rule:** do not change confirmed product constraints merely because a generic best practice suggests Docker, cloud hosting, SaaS tenancy or a different stack.

## 14. Open decisions register

| ID      | Decision needed                                 | Current status | Owner / next action                       |
| ------- | ----------------------------------------------- | -------------- | ----------------------------------------- |
| DEC-001 | Multi-salon tenancy and commercial model        | Undecided      | Owner business decision                   |
| DEC-002 | Production cutover date and migration approach  | Not confirmed  | Owner + engineering readiness review      |
| DEC-003 | Brand identity beyond Arabic-first              | Not locked     | Owner + design review                     |
| DEC-004 | Upgrade WCAG 2.1 AA → 2.2 AA                    | Proposed only  | Accessibility gap assessment and approval |
| DEC-005 | Exact permissions and approval thresholds       | Must verify    | Audit backend and approve matrix          |
| DEC-006 | Offline multi-device topology/conflict policy   | Must verify    | Architecture/operations decision          |
| DEC-007 | Backup frequency, retention, RPO/RTO            | Must define    | Owner + DevOps restore test               |
| DEC-008 | Inventory negative-stock and consumption policy | Must define    | Owner + inventory/finance review          |
| DEC-009 | Payroll commission and adjustment rules         | Must define    | Owner + payroll/accounting review         |
| DEC-010 | Currency, tax and rounding policies             | Must verify    | Owner + accountant + backend review       |

## 15. Definition of done for any product requirement

- [ ] Requirement and owner identified, no ambiguous business policy.
- [ ] Frontend/backend/database boundaries documented.
- [ ] API authorization and validation verified, including failure/conflict paths.
- [ ] Offline/replay behavior assessed if the flow can run without connectivity.
- [ ] Arabic/English, RTL/LTR, keyboard and relevant mobile layouts tested.
- [ ] Financial/PII/audit effects assessed and tested where relevant.
- [ ] Printing/export and real hardware checked if affected.
- [ ] Automated/manual evidence attached, no invented pass status.
- [ ] Backup/migration/rollback impact reviewed.
- [ ] Owner-approved change report and post-implementation report completed.

---

**Version note:** v2.0 extends the original product description into an actionable requirements and operating contract. Original facts and open questions remain visible; proposed policies are explicitly distinguished from verified implementation.
