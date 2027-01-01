# Changelog

All notable changes to SalonPro are recorded in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

This repository has **no released version yet**: there is no git tag and no
published release, and `frontend/package.json` (1.1.0) and
`public-site/package.json` (1.0.0) carry independent application versions
rather than a product release number. Everything below is therefore recorded
under `Unreleased`, dated by the commits and implementation logs that produced
it.

### 2026-12-28 — Delivery-readiness wave 1 (freeze branch `chore/freeze-2026-12-27`)

The release path was rebuilt and the CI gates hardened. Thirteen commits, one
fix each, recorded in `docs/reports/2026-12-27-delivery-readiness-audit-ar.md`
§13 and §15.

**Release path**
- `ff7beceb` — The desktop package now builds the UI and the frozen backend.
  Previously `electron-release.yml` ran `npm ci` and `electron-builder`
  without ever building `frontend/dist` (gitignored, so a clean checkout had
  no `index.html` → blank window) and without ever running PyInstaller (so
  `backend/dist/backend.exe` was absent → the app fell back to `python`,
  which is not installed on a salon PC). Adds `tools/release/build-release.ps1`
  (build → freeze → package → assert), `tools/release/assert-package.ps1`
  (11 named assertions), `backend/requirements-build.txt`, and the `release:*`
  npm scripts.
- `3d3798db` — The package assertions now check what the packaged backend
  actually reads. A5/A6 assumed `alembic.ini` and `alembic/env.py` sit next
  to `backend.exe`, but the PyInstaller one-file bundle carries them inside
  the executable; new assertion A9 proves the bundle is a real PyInstaller
  build.
- `814910cf` — The updater stops the backend and waits for it to exit before
  replacing it. Reproduced on the target platform: copying over a running
  `backend.exe` fails with `EBUSY`, which left the UI updated and the backend
  stale. The backend is now copied first, so a failed update leaves a
  consistent install; the failure path cleans up the extracted tree.
- `94c59fd6` — The packaged app provisions the backend secret on first launch.
  `SECRET_KEY` and `FIRST_SUPERUSER_PASSWORD` are required with no default,
  `electron-builder` excludes `**/.env`, and nothing wrote a `.env` at
  runtime, so a packaged install never started its backend. A new
  `electron-first-run-secrets.cjs` generates a secret once, stores it outside
  the package, and refuses to start with an Arabic error dialog if it cannot.
- `e13d4bfd` — Every dynamic value in the bookings print window is escaped
  (XSS, `SYS-039`); a negative test proves the escaping actually catches it.
- `bb16d635` — The dark theme's primary action meets WCAG AA (3.65:1 →
  5.76:1), with a new gate that reads `tokens.css` from disk, resolves the
  `var()` chain and computes the ratio, so the P1 cannot come back.

**Secrets**
- `82900d90` — The shipped example files can no longer be used as live
  credentials: the placeholder values are now rejected by name, not by length,
  and `backend/.env.example` was rewritten to document all 77 variables with
  type, default and purpose. `backend/.env.production.example` was added.
- `743c4dd5` — The secret scanner stopped reporting declared digests and
  git-ignored files as secrets (38 false positives that kept the CI gate red);
  a real secret is still reported.
- `945f57ec` — The digest exemptions were narrowed to what they claim to be:
  a file whose *name* contains "checksums" is no longer exempt in full, a key
  that merely *contains* "digest" no longer exempts the value, and each
  literal on a line is examined separately.
- `fb1e5613` — Secret values no longer appear in settings validation errors
  (the owner's password was printed in clear text into `electron.log`).

**CI**
- `dcb63d3d` — Workflow-level `permissions: contents: read`, a concurrency
  group that cancels superseded runs, `timeout-minutes` on every job, and the
  accessibility job wired into the release gate's `needs:` chain.
- `f3213613` — The accessibility workflow got its timeout too.
- `7acf4a45` — The HR hook no longer calls hooks inside `try`/`catch`. The
  lint error was masking a real defect: when `useAuth()` threw, `useQuery()`
  was skipped and React tore down the tree with "Rendered fewer hooks than
  expected".

**Housekeeping**
- `cf6449e0` — The in-flight working tree was snapshotted onto
  `chore/freeze-2026-12-27` before the delivery pass; the audit corpus
  (207 files) was tracked at the same time. See `docs/audit-index.md`.
- `71e7749c` — Removed tracked junk and stray pytest databases: a token-minting
  tool, a Prisma-era lockfile, and 4202 lines.
- `a467dbb1` — Added `AGENTS.md` and activated the project skills.
- `d674848b` — The onboarding fixture writes the hire date the way the column
  stores it (UTC-naive), so the test no longer fails between 22:00 and 24:00
  salon time — a window CI can never reach.
- `2f876ab5`, `47b7d973`, `2a4f63c8`, `80d4f7c6`, `8d1369d6`, `9d2bcb6e` —
  The delivery-readiness audit and its wave-1 and wave-2 results.

**Verified in wave 1** (backend `pytest -q`: 1713 passed, 32 skipped, 0
failed; frontend `vitest run`: 182 files, 1374 tests, all green; `tsc
--noEmit`: 0 errors; secret scan: clean; `npm run test:a11y -- --run`: 17/17).
No desktop package was actually built in this environment: PyInstaller was
not installed, `electron-builder` was not run, and no workflow was executed on
GitHub — the release path is verified structurally, not end to end.

### 2026-12-16 → 2026-12-22 — Audit V3.1 implementation rounds

Thirty-four of the planned thirty-five batches were implemented
(`IMPLEMENTATION_BATCH_15.md` is absent from the sequence; the gap is recorded
in `docs/reports/2026-12-27-delivery-readiness-audit-ar.md`). Each batch is a
small, scoped change with its own verification, recorded in
`AUDIT_V3.1/IMPLEMENTATION_BATCH_*.md`.

- **B1–B14, B16–B29 (2026-12-16)** — Approvals truthfulness (APPR-01/03);
  drawer accuracy after cash refunds (POS-01); the financial-review dead end
  (REC-01/02); optimistic locking and payroll audit integrity (REC-03,
  APPR-02); the UI following the server's rules (REC-04); month-lock
  correctness and discount governance (INV-02, APPR-04); API authorization
  aligned with the UI (CUST-01); booking source and a repaired schema import
  (APPT-01); the public booking race (APPT-03); the cancelled-appointments
  purge (APPT-08); owner dashboard period and drill-down (OWNER-01/02); the
  operating-summary loading state (OWNER-03); PII export limits and audit
  (CUST-05); POS shift ordering and attribution (POS-02/03).
- **B16–B29 (2026-12-16)** — The cashier column checkout action (REC-06); the
  stale invoice PDF after money-changing decisions (INV-05); walk-in realtime
  events on the board (REC-07); the unified customer archive policy
  (CUST-02); the derived refunded amount (INV-03); the ticket → appointment
  link (REC-05, backend then UI then front door); build-green repairs and the
  walk-in type contract; customer rate limits and a single walk-in entry
  point; the approval token bound to its sale (POS-04); separation of duties
  (APPR-05/06); the rollup freshness policy (OWNER-04); honest approval-centre
  counters (APPR-07).
- **B30–B31 (2026-12-19)** — Status surface contrast to WCAG AA, and the
  runtime axe findings on four surfaces.
- **B32–B33 (2026-12-20)** — A live inspection of `/owner` and the
  `button-name` violation, and the move of the JWT from `localStorage` to
  httpOnly cookies.
- **B34 (2026-12-20/21)** — The comprehensive Low/Medium round, secure token
  storage in Electron, and the architecture reports; three deferred
  migrations.
- **B35 (2026-12-21/22)** — Closure of the needs-data items and the remaining
  recommendations (REC-20, APPT-11, CUST-10/11/12, INV-13 with a server-side
  cap, INV-14 money-as-strings, POS-17), with the `custtrgmn20261` revision
  verified on SQLite and PostgreSQL.

Parallel rounds in the same window:
- `AUDIT_V3.1_MANAGER_SETTINGS/IMPLEMENTATION_LOG.md` (2026-12-16) — nine
  batches on the manager dashboard and personal settings, ending with the
  server-side team search and pagination, `/manager` page gating enforced on
  the API, the unique-email database constraint and the automatic 2FA session
  upgrade.
- `AUDIT_V3.1_HR_INVENTORY/IMPLEMENTATION_REPORT.md` (2026-12-17, closed
  2026-12-21) — six batches across HR, inventory and the archive pages:
  security and integrity, translation and accessibility, UX and performance,
  the large items, the touches and extras, and the three optional notes. The
  final backend run recorded 1690 passed, 0 failed, 32 skipped.

### 2026-12-14 → 2026-12-15 — Feature work

- `8194f68c` — Payroll: multi-currency display, archive virtualization, RSA
  file signing keys, accessibility fixes.
- `b65f4d95` — Payroll: live display exchange rates with a cached fallback.
- `a865b59a` — Payroll: signing key tooling, an encrypted backup helper and a
  deployment runbook.
- `85750701`, `7fd0848a`, `0c025b57`, `953719a3`, `ec3996b3`, `766e65b3`,
  `1d62edc5`, `0db1ba5d`, `5f6e6dc1` — Financial rules: before/after values in
  review and restore dialogs, honest copy, history filters and export,
  per-field revert, the URL-synced tab, payroll plugin and currency payload
  fields, and AA contrast on the success badges.
- `daf47f7e`, `63555752`, `fa871fa2` — Settings: the premium redesign with
  React Hook Form and Zod, normalized sections, the audited password path,
  image cleanup and barber preferences wiring.
- `14d6c6b3`, `1328b78c` — Financial reports rebuilt on decomposed money
  truth; the printed net aligned with the operating result.
- `1d0fe1ae` — Cashbox: unified scope, integrity reconciliation, daily
  aggregates and anomaly flags.
- `288d485f` — The production runbook and the payroll signing provisioning
  script.
- `66e04cca` — The PostgreSQL session timezone pinned with commit; e2e finance
  auth in CI.
- `82d3d741` — Cash settlement: the detail, reopen and xlsx endpoints and the
  cycle guards restored after a refactor.
- `3600dd52`, `347d31be`, `a0455a9f`, `f038015e` — The duplicate
  issue-invoice route removed; Playwright visual specs excluded from Vitest
  collection; the missing locale keys completed and the swept payroll exports
  restored; signing settings isolated from the dev `.env`.

### 2026-12-26 — Internationalization and tooling

- `3a52c616` — i18next 23 → 27, react-i18next 18, and a shared `TranslateFn`
  type.
- `030a0e8d` — Financial rules: before/after values in the sensitive-save
  review, with an explicit Undo confirmation.
- `353a7ef1`, `a15e718b` — The agent skills and the design-system MASTER were
  vendored; local unslop state ignored while `config.json` stays tracked.
- `d823b853` — Cashbox and HR: monthly view components, the cashbox hook
  split, and `useHideSalaries`.
