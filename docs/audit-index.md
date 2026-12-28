# Audit corpus index

Where the audit reports went after `docs/reports/` was emptied.

---

## The question this file answers

The repository previously kept its audit reports under `docs/reports/`. That
directory held **100 files**: 25 Markdown reports, 7 evidence scripts and 68
screenshots. They are no longer in the working tree.

**Where did their content go?** Into the audit directories listed below, which
are now the single home for the audit corpus:

| Directory | Contents | Files |
|---|---|---|
| `AUDIT_V3.1/` | 34 implementation batches, 44 agent reports, 7 page audits, architecture review, modernization roadmap, design system proposal, Electron review, Electron manual checklist, project discovery | 91 |
| `AUDIT_V3.1_HR_INVENTORY/` | HR / inventory / archive suite: 6 page audits, 12 review and implementation documents, live + post-fix evidence (26 images, 6 JSON summaries) | 67 |
| `AUDIT_V3.1_BARBER/` | Barber role suite: 9 page audits, implementation batches, modernization roadmap, project discovery, design mockups | 16 |
| `AUDIT_V3.1_MANAGER_SETTINGS/` | Manager + personal settings suite: 2 page audits, design system proposal, implementation log (9 batches), modernization roadmap, project discovery, design mockups | 14 |
| `PAGE_AUDITS/` | Per-page audits for the ERP pages, dated 2026-12-06 → 2026-12-16 | 18 |
| `MASTER_PROJECT_AUDIT.md` (repo root) | Project-wide read-only audit, 2026-12-15, 12 specialist agents | 1 |

**207 tracked files in total.**

### How the deletion actually happened

The premise given to the author was that the 100 files were "deleted from the
working tree" and visible in `git status` / `git diff --stat -- docs`. That is
not what the repository shows, and the correction matters for anyone trying to
recover the content:

- `git diff --stat -- docs` is **empty**. There are no pending changes under
  `docs/`.
- The deletion is **committed**, in `cf6449e0` (*chore(freeze): snapshot the
  in-flight working tree before the delivery pass*, 2026-12-27) — the same
  commit that tracked the audit corpus.
- To recover a deleted report: `git show cf6449e0^:docs/reports/<file>.md`.
  The pre-deletion tree holds all 100 files (`git ls-tree -r --name-only
  cf6449e0^ -- docs/reports`).

One file was **not** part of the deletion and is still tracked and present:
`docs/reports/2026-12-27-delivery-readiness-audit-ar.md` — the delivery
readiness audit, which is the newest report in the corpus and the record of
the wave-1 and wave-2 fixes.

---

## Mapping: deleted report → successor

Each row names a deleted file under `docs/reports/` and what covers the same
material today. Every one of the 25 Markdown reports appears in exactly one of
the two tables below.

### Reports with a successor

| Deleted report (path) | What replaced it | Where that is now |
|---|---|---|
| `docs/reports/2026-11-29-full-project-audit-ar.md` | Full-project audit, 4 structural gaps (no `tenant_id`, incomplete translation, dual design systems, production readiness) | `MASTER_PROJECT_AUDIT.md` (root, 2026-12-15) + `AUDIT_V3.1/PROJECT_DISCOVERY.md` |
| `docs/reports/2026-11-20-six-pages-audit-ar.md` (`/owner/cashbox`, `/inventory`, `/owner/payroll`, `/expenses`, `/owner/employee-reports`, `/owner/daily-summary`) | Per-page audits for 4 of the 6 pages (2 pages uncovered — see below) | `PAGE_AUDITS/cashbox.md`, `PAGE_AUDITS/payroll.md`, `PAGE_AUDITS/expenses.md`, `AUDIT_V3.1_HR_INVENTORY/PAGE_AUDITS/inventory.md` |
| `docs/reports/2026-11-26-daily-summary-backend-db-review-ar.md` (W0–W4 backend + DB review of `GET /pos-shifts/daily-summary`) | Daily-summary / settlement review | `PAGE_AUDITS/cashbox-settlement.md`; the rollup work is in `AUDIT_V3.1/IMPLEMENTATION_BATCH_28.md` (rollup freshness policy) |
| `docs/reports/2026-12-05-finance-five-pages-audit-ar.md` (`/owner/cashbox`, `/owner/financial`, `/owner/cashbox-settlement`, `/expenses`, `/expenses/archive`) | Per-page audits for the same five pages | `PAGE_AUDITS/cashbox.md`, `PAGE_AUDITS/financial-reports.md`, `PAGE_AUDITS/cashbox-settlement.md`, `PAGE_AUDITS/expenses.md`, `PAGE_AUDITS/expenses-archive.md` |
| `docs/reports/2026-12-05-frontdesk-six-pages-audit-ar.md` (`/pos`, `/reception-board`, `/bookings`, `/schedule`, `/customers`, `/invoices`) | Per-page audits for the front desk | `AUDIT_V3.1/PAGE_AUDITS/pos.md`, `AUDIT_V3.1/PAGE_AUDITS/reception-board.md`, `AUDIT_V3.1/PAGE_AUDITS/customers.md`, `AUDIT_V3.1/PAGE_AUDITS/invoices.md`; `/bookings` and `/schedule` are redirects into `/appointments` and are covered by `AUDIT_V3.1/PAGE_AUDITS/appointments.md` |
| `docs/reports/2026-12-05-owner-settings-pages-audit-ar.md` (`/owner/settings` + 6 other settings pages) | Settings and role-dashboard audits (3 of the 7 pages uncovered — see below) | `AUDIT_V3.1_MANAGER_SETTINGS/PAGE_AUDITS/settings.md`, `AUDIT_V3.1_BARBER/PAGE_AUDITS/personal-settings.md`, `PAGE_AUDITS/activity-logs.md` |
| `docs/reports/2026-12-05-phase0-implementation-ar.md` | The V3.1 implementation rounds that closed the same findings | `AUDIT_V3.1/IMPLEMENTATION_BATCH_*.md` — the payroll, financial-rules and approvals batches |
| `docs/reports/2026-12-05-phase1-implementation-ar.md` | Same round, continued | `AUDIT_V3.1/IMPLEMENTATION_BATCH_*.md` |
| `docs/reports/2026-12-05-phase2-implementation-ar.md` | Same round, continued | `AUDIT_V3.1/IMPLEMENTATION_BATCH_*.md` |
| `docs/reports/2026-12-05-remaining-plan-implementation-ar.md` | The remaining-plan items closed in the same rounds | `AUDIT_V3.1/IMPLEMENTATION_BATCH_*.md` |
| `docs/reports/2026-12-06-final-round-implementation-ar.md` (four remaining items: statutory defaults, activation, heatmap/cohorts, WhatsApp, service charge) | Round-3 payroll/financial-rules work and the archive virtualisation | `AUDIT_V3.1/IMPLEMENTATION_BATCH_34.md`, `AUDIT_V3.1/IMPLEMENTATION_BATCH_35.md` |
| `docs/reports/2026-12-06-remaining-items-implementation-ar.md` | Deferred items closed | `AUDIT_V3.1/AGENT_REPORTS/deferred-migrations.md`, `AUDIT_V3.1/IMPLEMENTATION_BATCH_35.md` |
| `docs/reports/2026-12-06-payroll-tax-review-ar.md` (payroll tax and insurance rates, a worksheet for the accountant) | Payroll page audit and the financial-rules sections for taxes/deductions | `PAGE_AUDITS/payroll.md`, `PAGE_AUDITS/financial-rules.md` |
| `docs/reports/2026-12-06-roles-dashboards-phase0-ar.md` (five role dashboards: `/owner`, `/manager`, `/cashier`, `/barber`, `/accountant`) | Per-role dashboard audits | `PAGE_AUDITS/owner-dashboard.md`, `PAGE_AUDITS/cashier.md`, `PAGE_AUDITS/accountant.md`, `AUDIT_V3.1_MANAGER_SETTINGS/PAGE_AUDITS/manager.md`, `AUDIT_V3.1_BARBER/PAGE_AUDITS/barber-dashboard.md` |
| `docs/reports/2026-12-06-roles-dashboards-phase1-ar.md` | Same round, continued | Same five per-role audits |
| `docs/reports/2026-12-06-roles-dashboards-phase2-ar.md` | Same round, continued | Same five per-role audits |
| `docs/reports/2026-12-06-roles-dashboards-phase3-ar.md` | Same round, continued | Same five per-role audits |
| `docs/reports/2026-12-09-hr-pre-implementation-ar.md` (`/manager/hr`, `/manager/hr/archive`) | HR page audits + the HR/inventory implementation report | `AUDIT_V3.1_HR_INVENTORY/PAGE_AUDITS/manager-hr.md`, `AUDIT_V3.1_HR_INVENTORY/PAGE_AUDITS/manager-hr-archive.md`, `AUDIT_V3.1_HR_INVENTORY/IMPLEMENTATION_REPORT.md` |
| `docs/reports/2026-12-09-inventory-three-pages-pre-implementation-ar.md` (`/inventory`, `/inventory/bundles`, `/inventory/archive`) | Inventory page audit | `AUDIT_V3.1_HR_INVENTORY/PAGE_AUDITS/inventory.md` |
| `docs/reports/2026-12-09-inventory-implementation-ar.md` | The inventory implementation itself | `AUDIT_V3.1_HR_INVENTORY/IMPLEMENTATION_REPORT.md` (batches 1–6) |
| `docs/reports/2026-12-13-appointments-world-class-review-ar.md` | Appointments page audit | `AUDIT_V3.1/PAGE_AUDITS/appointments.md`, `PAGE_AUDITS/appointments.md` |
| `docs/reports/2026-12-13-financial-implementation-ar.md` (`/owner/financial` rebuild) | Financial reports page audit | `PAGE_AUDITS/financial-reports.md` |
| `docs/reports/2026-12-13-payroll-pages-pre-implementation-ar.md` (`/owner/payroll`, `/owner/payroll/archive`) | Payroll page audits | `PAGE_AUDITS/payroll.md`, `PAGE_AUDITS/payroll-archive.md` |
| `docs/reports/2026-12-13-settings-pages-pre-implementation-ar.md` (`/settings`, `/appearance`, `/owner/settings?tab=shop`) | Settings page audits | `AUDIT_V3.1_MANAGER_SETTINGS/PAGE_AUDITS/settings.md`, `AUDIT_V3.1_BARBER/PAGE_AUDITS/personal-settings.md` |

### Reports with no successor

| Deleted report (path) | Why there is no successor |
|---|---|
| `docs/reports/rollup-equivalence-2026-12-13.md` (Daily Rollup vs Operational Report equivalence study) | The executable test survives (`backend/tests/test_rollup_equivalence.py`, and `backend/tests/test_rollup_staleness.py`), but the written equivalence matrix does not. The study was a one-off document and was not re-written. |

**25 Markdown reports mapped: 24 with a successor, 1 without.**

### Page-level gaps inside reports that do have a successor

Two of the deleted reports covered pages that were **not** re-audited. The
reports themselves have successors; these pages do not:

| Page | Covered by (deleted) | Status today |
|---|---|---|
| `/owner/employee-reports` (`frontend/src/pages/owner/EmployeeReports.tsx`) | `docs/reports/2026-11-20-six-pages-audit-ar.md` | No page audit. |
| `/owner/daily-summary` (`frontend/src/pages/owner/DailySummaryReport.tsx`) | `docs/reports/2026-11-20-six-pages-audit-ar.md` | No page audit; the settlement side is covered by `PAGE_AUDITS/cashbox-settlement.md`. |
| `/owner/business-settings` | `docs/reports/2026-12-05-owner-settings-pages-audit-ar.md` | No page audit. |
| `/owner/security-access` | `docs/reports/2026-12-05-owner-settings-pages-audit-ar.md` | No page audit. |
| `/owner/alerts` | `docs/reports/2026-12-05-owner-settings-pages-audit-ar.md` | No page audit; the `/owner/alerts` **endpoint** is covered by `PAGE_AUDITS/owner-dashboard.md`. |

### Evidence and screenshots

| Deleted | Successor |
|---|---|
| `docs/reports/evidence/*.py`, `*.mjs`, `*.json` (7 files: `daily_summary_evidence.py`, `daily_summary_evidence_index_drift.py`, `daily_summary_evidence_queries.py`, `frontdesk-compact-shot.mjs`, `frontdesk-final-capture.json`, `frontdesk-final-capture.mjs`, `hr-2026-12-09-a11y.json`) | **No successor.** None of these files exist on disk today; the scripts are not in the corpus. The HR/inventory suite does carry its own machine-readable evidence in `AUDIT_V3.1_HR_INVENTORY/evidence/` (6 JSON summaries), and the frontdesk page audits carry live-capture evidence inside the audit documents. |
| `docs/reports/screenshots/frontdesk-*.png` (33 files) | **No file-for-file successor.** The frontdesk pages were re-audited (`AUDIT_V3.1/PAGE_AUDITS/`), but the captured PNGs were not carried over. |
| `docs/reports/screenshots/hr-2026-12-09/*.png` (12 files) | `AUDIT_V3.1_HR_INVENTORY/evidence/live/` and `evidence/post-fix/` — 26 images, including HR manager, attendance, inventory and invoice-archive captures. |
| `docs/reports/screenshots/operational-reports-*.jpeg` (11 files) | **No successor.** The operational-reports page has no page audit in the current corpus. |
| `docs/reports/screenshots/ops-*.png` (12 files: cashbox, daily-summary, employee-reports, expenses, inventory, payroll) | **No file-for-file successor.** The pages were re-audited (`PAGE_AUDITS/cashbox.md`, `PAGE_AUDITS/expenses.md`, `PAGE_AUDITS/payroll.md`, `PAGE_AUDITS/financial-reports.md`), but these captures were not carried over. |

**Totals: 25 Markdown reports (24 with a successor, 1 without) + 7 evidence
files (no successor) + 68 screenshots (no successor, except the 12 HR ones).**

---

## The rule going forward

1. **One place.** All audit material lives under the `AUDIT_V3.1*/` and
   `PAGE_AUDITS/` directories. `docs/reports/` is not a second home; it holds
   exactly one file, the delivery-readiness audit, which is the live record of
   the release pass.
2. **Indexed.** This file is the index. A new audit directory is added here
   with its contents and file count; a deleted report is added to the mapping
   table above with its successor, or with an explicit "no successor".
3. **Versioned with the code.** The corpus is committed in the same tree as
   the code it audits, so an audit can always be read against the state it
   describes. A report that outlives the code it reviewed is worth nothing; one
   that is deleted with the code is lost.
4. **Names carry the finding IDs.** Batches are `IMPLEMENTATION_BATCH_<n>.md`
   and every finding keeps its ID (`APPR-01`, `OWNER-04`, `INV-13`) across the
   audit, the batch and the test that verifies it. Note that
   `IMPLEMENTATION_BATCH_15.md` is absent from the sequence — the gap is
   recorded in `docs/reports/2026-12-27-delivery-readiness-audit-ar.md` and
   must not be silently renumbered.

### Tracking state — and why this index matters

The audit corpus **is tracked in git**. `git ls-files` reports 207 files across
`AUDIT_V3.1/`, `AUDIT_V3.1_HR_INVENTORY/`, `AUDIT_V3.1_BARBER/`,
`AUDIT_V3.1_MANAGER_SETTINGS/`, `PAGE_AUDITS/` and `MASTER_PROJECT_AUDIT.md`;
they were added by `cf6449e0` (2026-12-27).

The audit corpus was **untracked** at the time the delivery-readiness audit
was written — the report itself records this
(`docs/reports/2026-12-27-delivery-readiness-audit-ar.md:111`:
`git ls-files` = 0 for every `AUDIT_V3.1*/` and `PAGE_AUDITS/`), and warned
that the deletion of `docs/reports/` would meet "zero replacement". The freeze
commit closed that gap: the corpus is now in the same tree as the code.

**This index is still needed.** Tracking the files makes them recoverable;
it does not make them discoverable. Nothing in the repository pointed at the
audit directories, and `docs/reports/` was emptied without a map. That is the
failure this file exists to prevent — not "the files might be lost", but "the
files were there and nobody could find them".
