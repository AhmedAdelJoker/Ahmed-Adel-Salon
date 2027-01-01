# FINANCE MODULE PAGES - CONSOLIDATED AUDIT SUMMARY

## Pages Audited (9 Total)

| # | Page | Path | Component | Lines | Priority |
|---|------|------|-----------|-------|----------|
| 1 | **Expenses** | `/expenses` | `Expenses.tsx` | 760 | P0 - God Hook |
| 2 | **Cashbox** | `/owner/cashbox` | `Cashbox.tsx` | 1,017 | P0 - God Hook + Size |
| 3 | **Payroll** | `/owner/payroll` | `Payroll.tsx` | 890 | P0 - God Hook (150+ values) |
| 4 | **Financial Reports** | `/owner/financial` | `FinancialReports.tsx` | 646 | P1 - Large Hook |
| 5 | **Cashbox Settlement** | `/owner/cashbox-settlement` | `CashboxSettlement.tsx` | 986 | P1 - Size + Duplication |
| 6 | **Financial Rules** | `/owner/financial-rules` | `FinancialRules.tsx` | 512 | **P0 - Critical Backend Security** |
| 7 | **Expenses Archive** | `/expenses/archive` | `ExpensesArchive.tsx` | 207 | P2 - Enhancement |
| 8 | **Payroll Archive** | `/owner/payroll/archive` | `PayrollArchive.tsx` | 1,112+ | **P0 - Component Extraction** |
| 9 | **Operational Reports** | `/owner/reports` | `OperationalReports.tsx` | Not read | TBD |

---

## Dec 2026 Frontend Refactor Wave — Status ✅

Four finance pages were refactored behaviour-preservingly, each with independent QA. The historical tables below remain as the original audit snapshot.

| # | Page | Refactor | Result | Verification |
|---|------|----------|--------|--------------|
| 1 | **Financial Reports** | 3 panels extracted (`ReportsTabPanel`, `TopDaysPanel`, `ExpensesChartPanel`) | `FinancialReports.tsx` 654 → 514 | eslint + tsc + tests; QA PASS |
| 2 | **Cashbox Settlement** | 5 day-view components extracted (no facade hook); CBS-002 reclassified, CBS-003 deferred; fabricated period-lock claims removed from `PAGE_AUDITS/cashbox-settlement.md` | `CashboxSettlement.tsx` 983 → 700 | eslint + tsc + 27 tests (incl. render test); QA clean |
| 3 | **Payroll** | 5 inline sections extracted (PYR-001 reclassified: `usePayroll` already a facade over 8 sub-hooks; PYR-006 virtualization reclassified); tab bar left for a11y | `Payroll.tsx` 890 → 532 | eslint + tsc + 35 tests; QA PASS |
| 4 | **Expenses** | **Test-first**: 27-test characterization suite (26 written against the untouched orchestrator + `g3`), then `useExpensesData` split into `useExpenseBulkActions`, `useExpenseLedgerData`, `useExpenseFilters` behind the byte-identical 89-key facade (EXP-005 closed); page is mostly prop-wiring, no page extraction needed | `useExpensesData.ts` 522 → 222 | eslint + tsc + 27/27 + 53/53 mixed; 2 QA agents PASS / PASS-WITH-NOTES |

Also closed in this wave: **Cashbox** CBX-001 (SQLite idempotency race fix + 2 deterministic tests), CBX-004 (`Cashbox.tsx` 1115 → 750), CBX-005 (`useCashbox` 364 → 149 facade + 3 focused hooks), CBX-007 (lazy tabs), CBX-008 (pure URL-state functions + 8 tests), CBX-011/012.

**Deep-link transience — FIXED (Dec 2026, separate deliberate change):** `useExpenseFilters.ts` seeds `debouncedSearch` from `?q=` and skips the mount debounce pass, so shared `?page=N`/`?q=…` links are honoured on the first fetch (Payroll precedent). `g2` rewritten, `f2` strengthened, `g3` added. **One latent bug remains PINNED by `c2`, NOT fixed:** fallback total over-count on a short last page without `X-Total-Count` (`frontend/src/test/expensesData.test.tsx`, `PAGE_AUDITS/expenses.md` EXP-005).

**Still open (outside this frontend wave):** backend server-side enforcement (§Critical Findings #4), Payroll Archive / Financial Rules extractions, Operational Reports audit, and the reclassified virtualization findings.

---

## Critical Findings (P0 - Must Fix Before Any Redesign)

### 1. Financial Rules - Backend Security ✅ VERIFIED IMPLEMENTED (corrected)
Backend audit of `backend/app/api/v1/endpoints/financial_rules.py` + `financial_policy.py` + `manager_approval_service.py` confirms the controls exist server-side:
- ✅ Approver verified server-side (single-use, purpose-bound token; second owner/admin only; self-approval rejected)
- ✅ Sensitive keys enforced server-side (`SENSITIVE_RULE_KEYS` + `_sensitive_changed`)
- ✅ Optimistic locking (mandatory `expectedVersion`, atomic CAS, 409 on conflict)
- ✅ Server-side validation (Pydantic + sanitize)
- ✅ Immutable version history + audit log in one transaction

Remaining (minor): approver password held in React state (`FinancialRules.tsx` ~line 313).

### 2. God Hooks Across Finance Pages 🔴 (precise counts from source)
| Page | Hook file (lines) | Destructured values | Impact |
|------|-------------------|---------------------|--------|
| Expenses | `useExpensesData.ts` (737) | 82 | Re-renders, unmaintainable |
| Cashbox | `useCashbox.ts` (339) | 41 | Re-renders, tight coupling |
| Payroll | `usePayroll.ts` (314) | 98 | **Worst surface** - performance killer |
| Financial Reports | `useFinancialReports.ts` (387) | 74 | Re-renders |

### 3. Oversized Page Components 🔴
| Page | Lines | Action |
|------|-------|--------|
| Payroll Archive | 1,112+ | Extract 8+ components |
| Cashbox | 1,017 | Extract 4 tab panels |
| Cashbox Settlement | 986 | Extract 4 views |
| Payroll | 890 | Extract 5 sections |
| Expenses | 760 | Extract 4 tab panels |

### 4. Server-Side Enforcement — VERIFIED (Dec 2026) ✅
Two independent read-only backend audits traced every P0 claim to the live FastAPI routes. **Most original claims were FALSE** (the controls existed and were called):

| Page | Claim | Verified status |
|------|-------|-----------------|
| Expenses | Monthly lock / edit workflow / bulk role / invoice upload | ✅ **IMPLEMENTED** — `ensure_month_open` (`endpoints/expenses/ledger.py:186,506,761,783`; line 371 is the different `_month_is_approved` gate), role + maker-checker (`expense_edit_requests.py:159,265-266`), `require_owner_or_admin` on bulk (`ledger.py:297`), `upload_security.py:154-220`. `expense_recurring.py:222` enforces the lock when the manual generate button passes `on_locked="raise"` (endpoint `recurring.py:113`); the scheduler defaults to `skip` (`expense_recurring.py:189`) by design. The earlier "recurring bypasses the lock" note was false and is retracted. |
| Expenses | Idempotency | ✅ **CLOSED (Dec 2026, test-first)** — create enforced (`ledger.py:150-174,260-298`), fingerprint-bound against payload mismatch (`ledger.py:742-788`); `PUT /expenses/{id}` now carries an optional `idempotency_key` (`schemas/expense.py`) whose completed-response store is the atomic `expense_owner_updated` audit row (`ledger.py:791-825,841-929`): same actor+expense+normalized intent → 200 replay (no second audit/cash swap), different intent → 409, no DB migration; frontend `useExpenseForm.ts` sends a stable per-edit key. 5 new tests + 20 legacy PUT tests green (`test_expense_update_idempotency.py`). Create replay payload mismatch also **FIXED (Dec 2026, test-first)**: `expense_created` audit stores a normalized `request_fingerprint`, different intent on the same key → 409, legacy audits still replay (`test_expense_create_idempotency_fingerprint.py`, 4 tests; 89/89 expenses green). Residual: rare simultaneous same-key PUT race on SQLite (no DB constraint on the audit store). |
| Cashbox | Idempotency / balance / monthly approve / period lock | ✅ **IMPLEMENTED** — CBX-001 SQLite race fixed (`crud/core_business.py:436-465` + `test_cashbox_idempotency_race.py`); `ensure_month_open` checks `MonthClosure`, not `CashboxMonthClosure` on settlement corrections. |
| Payroll | Calculation integrity | ✅ **NARROW GAP CLOSED (Dec 2026, test-first)** — `PUT /payroll/{id}` manual component edits are an intentional feature: server re-derives `net_salary` (net-only mismatch rejected; component change overwrites client net, `payroll.py:1310-1334`), honours period/paid locks (`:1269-1287`) and writes atomic before/after audit (`:1350-1372`), pinned by `test_payroll_management.py:188-216`; `/calculate` remains master-derived. The real gaps were on `POST /payroll` (no net derivation, no audit, spoofable identity) and the write gate admitting accountants to direct figure edits — both fixed (`create_payroll` `:1159-1238` derives net + snapshots from `Employee` + `audit_log_atomic`; POST/PUT use `require_manage_employees`). 5 new tests (`test_payroll_manual_adjustment_governance.py`: 4 red + 1 guard, all green), 76/76 payroll/discharge green. |
| Payroll | Payment idempotency | ✅ **CLOSED (Dec 2026, test-first)** — double payment was already prevented by `_pay_record`'s atomic status claim + unique cash reference (`payroll.py:1525-1628`); added optional `idempotency_key` across `/payroll/{id}/pay`, `/payroll/pay-bulk`, `/payroll/discharges/{id}/pay` via shared `backend/app/core/payroll_idempotency.py` (no migration; intent fingerprint + serialized response stored in the existing atomic payment audit row). Same key + intent → 200 replay of the original result; different intent or cross-endpoint → 409; keyless behaviour unchanged. Frontend generates/rotates keys in `usePayrollMutations.ts`, `usePayrollDischarge.ts`, `payrollService.ts`. 8 new tests (`test_payroll_payment_idempotency.py`); 184/184 focused backend tests green. |
| Payroll | Period lock | ✅ **CLOSED** — the one genuine P0 hole (discharge API rewrote locked periods) was fixed in `payroll_discharge_service.py` (`build_discharge`/`approve_discharge` now call `ensure_payroll_period_open`), pinned by `test_payroll_discharge.py::test_locked_payroll_period_blocks_discharge_build_and_approve` (19/19 discharge + phase-0 correction tests green; 71/71 across payroll/discharge). |
| Payroll | Currency rate | ❌ **FALSE claim** — stored payroll is EGP-only; `/payroll/exchange-rates` is display-only with an official server-side rate. |
| Cashbox Settlement | Role+status / denomination validation | ✅ **IMPLEMENTED** — `pos_shifts.py:1863-2084`, `schemas/pos_shift.py:408-426` + `_normalize_denominations`. |
| Cashbox Settlement | Period lock | ✅ **IMPLEMENTED (Jan 2027, policy decision + test-first)** — `settle`, `settlement/approve`, `settlement/reopen` and `close` (`backend/app/api/v1/endpoints/pos_shifts.py:1902`, `:1988`, `:2101`, `:488`) now call `_ensure_settlement_month_open`, deriving the salon day from `PosShift.closed_at` via `utc_to_salon_naive(as_utc_naive(...))` and reusing `ensure_month_open` (`MonthClosure`): 400 + `"الشهر معتمد"` on a closed month, no mutation of the correction ledger. Uses `MonthClosure` (same gate as cash movements/expenses), not `CashboxMonthClosure` (additive) or `PayrollPeriodLock` (payroll-domain). 7 new tests (`backend/tests/test_settlement_month_lock.py`, including the Cairo UTC-midnight boundary and the `close` path); 78/78 settlement + phase-0 + close-policy tests green. Migration drift also converged by `backend/alembic/versions/driftconv202701_legacy_stamped_drift_cleanup.py` (inspect-first, no-op on clean DBs); `alembic check` = `No new upgrade operations detected.` |

**Accountant read-only alignment (Dec 2026, test-first):** `deps.py:65-68` declares the accountant read/audit only, yet 8 payroll-surface write endpoints still admitted them. All 8 were narrowed to `require_manage_employees` (admin/owner/manager): `/calculate`, `/periods/{y}/{m}/lock`, `/{id}/send-whatsapp` (`payroll.py`), discharge create/approve/cancel (`salary_discharge.py`), and salary-advance create/delete (`salary_advances.py`), while every GET/read/export endpoint stays open (decision endpoints `/audit` and `/cancel` are `require_payroll_decider` = admin/owner-only and were never open to accountants). The frontend derives `canEditPayroll` from `useAuth()` in `Payroll.tsx` and hides all write/recalculate/advance/edit/pay/audit/cancel/WhatsApp controls for accountants across `PayrollHeaderActions`, `PayrollAdvancesPanel`, `PayrollRow`, `PayrollTable` (incl. `TableEmptyState`), and `DischargePanel`/`DischargeSheetCard` (optional `canEditPayroll = true` props preserve all component tests). Guarded by `backend/tests/test_payroll_accountant_readonly.py` (6 tests) + `frontend/src/test/payrollAccountantReadOnly.test.tsx` (3 tests); 173 focused backend + 38 frontend payroll tests green. **Extended (Dec 2026, test-first):** the 5 write routes of `backend/app/api/v1/endpoints/report_schedules.py` (create/update/delete/run-now/run-due, including `payroll_archive` schedules) were also narrowed to `require_manage_employees` while `GET /report-schedules` stays open — pinned by `backend/tests/test_report_schedules_accountant_readonly.py`; 10/10 schedule tests green.

---

## High Priority (P1 - Architecture & Performance)

### Virtualization Needed
- **Payroll** - Main table (100+ employees)
- **Cashbox** - Journal (100s of transactions)
- **Expenses** - Ledger (large datasets)
- **Payroll Archive** - ✅ Already implemented (@tanstack/react-virtual)

### Lazy Tab Loading (corrected)
Radix `TabsContent` already unmounts inactive tabs by default (verified in `components/ui/tabs.tsx` - no `forceMount`).
The real cost is **hook-level eager fetching**: `useExpensesData`, `useCashbox`, `useFinancialReports` fetch data for
every tab (analytics, approvals, monthly) regardless of the visible tab. Optimizing means splitting fetch triggers, not lazy components.

### Component Extraction
Inline components found in:
- Payroll Archive: `KpiCard`, `SortableTh`, `Field`
- Financial Rules: Save dock (44 lines inline)
- Cashbox Settlement: 3 nearly identical mutations

---

## Medium Priority (P2 - UX & Consistency)

### Saved Views Parity
- ✅ Expenses, Cashbox, Payroll, Financial Reports, Cashbox Settlement have saved views
- ❌ Expenses Archive missing saved views
- ❌ Payroll Archive missing saved views

### Cross-Page Integration
| From | To | Status |
|------|-----|--------|
| Cashbox | Cashbox Settlement | ✅ Button in header |
| Expenses | Expenses Archive | ✅ Button in header |
| Payroll | Payroll Archive | ✅ Button in header |
| Financial Reports | Operational Reports | ❓ Not verified |
| Expense Detail | Cashbox Settlement | ❌ Missing (expense date → settlement day) |

### Mobile UX Gaps
- Tab overflow on mobile (Expenses, Cashbox, Financial Reports)
- No horizontal scroll indicator for tab bars
- Density controls missing on some pages

---

## Low Priority (P3 - Polish)

- Inline styles mixed with Tailwind (Expenses, Financial Reports)
- Magic numbers (pageSize: 20, virtualize threshold: 150)
- Approver password in React state (Financial Rules)
- Arabic error handling only in Payroll Archive
- Print preview missing (Expenses, Cashbox)

---

## Redesign Level Recommendations

| Page | Current | Recommended | Rationale |
|------|---------|-------------|-----------|
| Expenses | Level 2 | **Level 2** | God hook split + virtualize + lazy tabs |
| Cashbox | Level 1 | **Level 1** | Visual refresh + extract + virtualize |
| Payroll | Level 2 | **Level 2** | God hook split (critical) + virtualize |
| Financial Reports | Level 1 | **Level 1** | Hook split + lazy tabs |
| Cashbox Settlement | Level 1 | **Level 1** | Extract components + unify mutations |
| Financial Rules | Level 1 | **Level 1 (Backend Hardening)** | **Don't redesign UX** - fix backend security |
| Expenses Archive | Level 1 | **Level 1** | Add saved views + component audits |
| Payroll Archive | Level 1 | **Level 1** | Extract components (1112 lines) |

---

## Design Direction: Enterprise Professional (Design A)

**Consistent across all finance pages:**
- Split-pane desktop (persistent filters/navigation left, data right)
- Virtualized tables with density toggle
- Inline row actions (replace modals for high-frequency ops)
- Persistent KPI strips
- Command palette integration
- Keyboard-first (shortcuts, arrow navigation, RTL-aware)

**Why not Modern Premium (Design B)?**
- Finance users are power users doing daily high-volume work
- Density, speed, keyboard efficiency > visual polish
- Hover-reveal actions hurt discoverability
- Side sheets lose context for cross-referencing

---

## Implementation Roadmap

### Phase 0: Critical Backend Security (Week 1-2)
1. **Financial Rules** - Server approver verification, sensitive enforcement, optimistic locking, validation
2. **All Pages** - Audit API contracts for missing server enforcement (monthly lock, idempotency, period locks)

### Phase 1: Architecture Fixes (Week 2-4)
1. **Split God Hooks** - Expenses, Cashbox, Payroll, Financial Reports
2. **Extract Page Components** - Payroll Archive (1112 lines), Cashbox (1017), Settlement (986), Payroll (890), Expenses (760)
3. **Virtualize Tables** - Payroll, Cashbox, Expenses (Payroll Archive done)

### Phase 2: Lazy Loading & Performance (Week 4-5)
1. **Lazy Tab Panels** - All 5 multi-tab pages
2. **Unify Mutations** - Cashbox Settlement (3 similar), Financial Rules (save patterns)
3. **Shared UI Components** - KpiCard, SortableTh, Field, ConfirmDialog variants

### Phase 3: UX Enhancements (Week 5-6)
1. **Saved Views Parity** - Expenses Archive, Payroll Archive
2. **Cross-Page Links** - Expense date → Settlement day
3. **Inline Actions** - Settle/Approve in drawer (Cashbox Settlement), Pay in row (Payroll)
4. **Command Palette** - Quick actions across finance pages

### Phase 4: Visual Consistency (Week 6-7)
1. **Design System Tokens** - Spacing, colors, typography, elevation
2. **Dark Mode** - Complete coverage
3. **Print Styles** - All pages
4. **Mobile Tab Scroll** - Horizontal scroll with indicator

---

## Approval Gates Required

### Gate 1: Backend Security (Before Any Frontend Work)
- [ ] Financial Rules server approver verification
- [ ] Financial Rules sensitive field enforcement
- [ ] Financial Rules optimistic locking
- [ ] Financial Rules server validation
- [ ] All finance pages: API contract review for missing enforcement

### Gate 2: Architecture (After Hook Splits)
- [ ] God hook split approach approved
- [ ] Component extraction plan approved
- [ ] Virtualization library confirmed (@tanstack/react-virtual)

### Gate 3: Design Direction
- [ ] Design A (Enterprise) confirmed for all finance pages
- [ ] Inline row actions vs modals decided per page
- [ ] Command palette integration scope

### Gate 4: Feature Scope
- [ ] Saved views for archive pages
- [ ] Cross-page links (expense→settlement)
- [ ] Payslip re-generation from archive
- [ ] Simulation mode for Financial Rules
- [ ] Variance tolerance rules for Settlement

---

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| God hook splits break existing functionality | High | High | Feature flags, incremental extraction, comprehensive tests |
| Backend security fixes require DB migrations | Medium | High | Additive migrations only, version columns nullable |
| Virtualization breaks print/accessibility | Medium | Medium | Print media query disables, ARIA roles maintained |
| Lazy tabs break deep links | Low | Medium | URL state preserved, test hash-based deep links |
| Design A density hurts mobile | Medium | Medium | Responsive breakpoint, card fallback on mobile |

---

## Resource Estimates

| Phase | Frontend Days | Backend Days | QA Days |
|-------|---------------|--------------|---------|
| Phase 0: Security | 2 | 10 | 5 |
| Phase 1: Architecture | 15 | 5 | 8 |
| Phase 2: Performance | 8 | 2 | 5 |
| Phase 3: UX | 10 | 3 | 5 |
| Phase 4: Visual | 8 | 0 | 3 |
| **Total** | **43** | **20** | **26** |

---

## Next Steps

1. **Immediate:** Approve Gate 1 (Backend Security) - Financial Rules critical
2. **This Week:** Begin Phase 0 backend work in parallel with Gate 2 preparation
3. **Next Week:** Present Gate 2 (Architecture) with detailed hook split plans
4. **Ongoing:** Component audits for imported components (ArchiveMonthGrid, ForecastTab, etc.)

---

**Document Version:** 1.0
**Date:** 2026-12-17
**Status:** AUDIT COMPLETE - AWAITING GATE 1 APPROVAL