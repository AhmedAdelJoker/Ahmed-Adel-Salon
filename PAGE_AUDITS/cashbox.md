# PAGE AUDIT: Cashbox (`/owner/cashbox`)

> **⚠️ VERIFICATION UPDATE (backend audit performed after this report was first written):**
> - `balance_after` is **server-computed only** (`crud/core_business.py:347-349`) under a row lock
>   (`with_for_update()` via `lock_cashbox_account`, `crud/core_business.py:169-173`; `core/locking.py:15-18`
>   is only the supports-row-lock predicate). The client schema has no such field.
> - Idempotency: sequential replay returns the original row (200); concurrent same-key loser replays the
>   winner's row on BOTH engines — row-locking via SAVEPOINT (`crud/core_business.py:410-435`), and SQLite
>   via a layered savepoint (outer `SAVEPOINT cbx_idem_outer` pins the transaction so pysqlite's RELEASE
>   cannot commit early; inner `begin_nested` + `except IntegrityError → _replay_row`,
>   `crud/core_business.py:436-461`; endpoint passes `commit=False` at `cashbox.py:522`). Deterministic
>   race test: `tests/test_cashbox_idempotency_race.py`. (SQLite residual fixed Dec 2026; CBX-001 CLOSED.)
> - Void guards all present server-side: already-voided 409, linked document 400, closed month 400,
>   role gate, mandatory reason, atomic audit.
> - Cashbox month approve: role-gated + month-ended + 409 on already-approved. No reopen exists for
>   cashbox months by design ("once approved it never changes"). The `MonthClosure` reopen (invoices/
>   expenses) is owner/admin-only with a 30-day window.
> - Monthly view High findings (from the monthly report audit): statement money rendered with 0 fraction
>   digits (`formatCurrency`) while variance flags at ≥ 0.01; Approve CTA not role-gated in the UI
>   (cashier/accountant get a 403 toast). — **Both fixed (Dec 2026):** see CBX-013/CBX-014.

## 1. Page Identity
- **Name:** Cashbox / خزينة المحل (Financial Command Center)
- **Path:** `/owner/cashbox`
- **Component:** `frontend/src/pages/owner/Cashbox.tsx` (1017 lines)
- **Route Registry:** Line 652-663, roles: `OWNER, ADMIN, CASHIER, ACCOUNTANT`
- **Function:** Daily cash management - deposits, withdrawals, shifts, settlements
- **Primary Users:** Owners, Admins, Cashiers, Accountants
- **Key Files:**
  - Page: `frontend/src/pages/owner/Cashbox.tsx`
  - Hook: `frontend/src/features/cashbox/hooks/useCashbox.ts`, `useCashboxMonthly.ts`
  - Components: `frontend/src/features/cashbox/components/*`
  - Styles: `frontend/src/features/cashbox/styles/cashbox.css`
  - Service: `frontend/src/services/cashboxService.ts`
  - Types: `frontend/src/types/cashbox.ts`

---

## 2. Dependency Map

```
CashboxPage
├── Components (features/cashbox)
│   ├── CashboxHero (KPI cards)
│   ├── CashboxCharts (trend sparklines)
│   ├── CashboxInsights (anomaly detection)
│   ├── CashboxJournal (transaction table)
│   ├── CashboxMonthlyReport (month view)
│   ├── MonthRail / MonthRailEmpty (month picker)
│   ├── VaultScopeSwitcher (current/archive toggle)
│   ├── FullWidthFilterBar
│   ├── SettlementAction (settle/approve buttons)
│   ├── ShiftDetails / ShiftIdentity
│   ├── ApprovalBadge / StatusBadge
│   └── CashboxSkeleton
├── Shared UI
│   ├── PageShell, PageHeader, Tabs, Dialog, Button, Badge, Select, DropdownMenu
│   ├── SavedViewsMenu, PremiumCard, SkeletonCard, Pagination
│   └── KpiTile, DateCommandBar
├── Hooks & State
│   ├── useCashbox (ledger + overview)
│   ├── useCashboxMonthly (monthly report)
│   ├── Local: modals (cash, void, view), ledgerMonth, ledgerScope, archiveYear
│   └── URL-synced: tab, scope, year, month, period, filters
├── API/Services
│   ├── cashboxService (list, export CSV/Excel, create, void, settle)
│   ├── useApi hooks (settleShift, approveCashSettlement, reopenCashSettlement)
│   └── staticURL (avatar images)
├── Business Rules
│   ├── Role gates: canOperate (cash in/out), canViewSettlement
│   ├── Monthly approval workflow (approve/reopen months)
│   ├── Void restrictions (linked movements, closed months rejected server-side)
│   ├── Anomaly detection (server-computed)
│   └── Settlement integration (cross-link to /owner/cashbox-settlement)
├── Database Tables (inferred)
│   ├── cash_transactions (core)
│   ├── cash_shifts (daily shifts)
│   ├── cash_settlements (daily reconciliation)
│   ├── cash_anomalies (server-detected)
│   └── users, roles
├── Permissions
│   - canOperateCashbox: OWNER, ADMIN, CASHIER
│   - canViewSettlement: OWNER, ADMIN, ACCOUNTANT
│   - can_approve, can_reopen, can_settle from report response
└── Tests
    └── frontend/src/test/cashSettlement.test.ts, cashSettlementPage.test.tsx (CORRECTION: tests exist for the settlement logic & page)
    └── frontend/src/test/cashboxHooks.test.tsx, cashboxJournal.test.tsx, cashboxMonthly.test.ts, cashboxScope.test.ts (cashbox)
```

---

## 3. Current State (AS-IS)

### Layout Structure (3 Tabs)
1. **Overview** - Hero KPIs + Charts + Insights + Recent movements (5 rows)
2. **Ledger** - Month rail (scope switcher) + Filter bar + Full transaction table + Pagination
3. **Monthly** - `CashboxMonthlyReport` with approve/reopen actions, navigation

### Key Features
1. **Unified month scope** - Month rail + monthly report + URL all sync to same `ledgerMonth`
2. **Period filter chips** - All, Day, Week, Month, Year, Custom (URL-synced)
3. **Saved views** - Named filter/tab/month snapshots
4. **Cash in/out modals** - Deposit/withdraw with validation, idempotency key rotation
5. **Void workflow** - Mandatory reason, server rejects linked/closed-month
6. **Anomaly detection** - Server-computed, click to jump to ledger filtered to anomaly
7. **Print/Export** - CSV, Excel (server-side with same filters), PDF receipt per transaction
8. **Monthly approval** - Approve/reopen months, only for authorized roles
9. **Keyboard shortcuts** - Arrow keys navigate days (RTL-aware), `T` for today
10. **Settlement cross-link** - Button to `/owner/cashbox-settlement` for daily reconciliation

### Data Flow
- `useCashbox` returns 40+ values (less god-hook than expenses but still large)
- Server-side pagination (20/page), filtering, sorting
- Optimistic updates for create/void
- `useCashboxMonthly` for monthly report (separate hook - good separation)

---

## 4. UI/UX Findings

### Strengths
✅ **Excellent information architecture** - 3 tabs map to distinct mental models (cockpit, ledger, monthly close)
✅ **Unified scope** - Single month selection drives all tabs (no forked state)
✅ **Month rail** - Visual calendar-style picker with approval badges, empty month toggle
✅ **Anomaly insights** - Actionable, deep-links to evidence
✅ **Idempotency key rotation** - Prevents double-submit on modal retry
✅ **Keyboard navigation** - Arrow keys (RTL-aware), `T` for today
✅ **Saved views** - Power user feature for repeated analyses
✅ **Print/Export parity** - Server applies same filters as UI
✅ **Settlement integration** - Clear cross-link, not buried
✅ **RTL-first** - Logical properties, mirrored shortcuts, Arabic labels

### Issues & Gaps
| Issue | Severity | Evidence |
|-------|----------|----------|
| **Large page component** (1017 lines) - multiple responsibilities | High | Lines 85-986 single component |
| **God hook `useCashbox`** - 40+ return values | Medium | Could split: `useCashboxLedger`, `useCashboxOverview`, `useCashboxActions` |
| **Duplicate month state** - `ledgerMonth` + `monthly.selected` + URL | Medium | Lines 94-105, 165-169, 171-187 - sync complexity |
| **Inline CSS import** - `@import '@/features/cashbox/styles/cashbox.css'` | Low | Line 3 - breaks CSS isolation |
| **No virtualization** - Journal renders all rows | Reclassified (Dec 2026) | `CashboxJournal` renders its capped page (≤20 ledger / 5 overview) — see CBX-006 |
| **Void dialog** - No character counter for reason (min 3 chars) | Low | Line 873-882 |
| **Monthly report** - `CashboxMonthlyReport` not shown (imported but component not read) | Info | Need to audit that component separately |
| **Settlement link** - Only visible if `canViewSettlement` (line 531) | Good | Role-gated correctly |

---

## 5. Frontend Findings

### Architecture
- **Feature folder:** `features/cashbox/` with hooks, components, utils, styles
- **Hook separation:** `useCashbox` (ledger/overview) + `useCashboxMonthly` (monthly) - good
- **Component decomposition:** Good - 15+ focused components
- **State management:** URL as source of truth for tab/scope/month/filters
- **Forms:** Controlled modals with inline validation (Phase 2 field errors)

### Code Quality Issues
1. **Page too large** (1017 lines) - should extract tab panels
2. **Multiple `useEffect` for URL sync** (lines 171-202, 209-223, 228-233) - could unify
3. **Inline money formatting** - `printMoney` in print function (line 361) vs `formatMoneyExact` elsewhere
4. **Transaction error component** referenced but not imported (`TransactionError`, `LedgerLoading` at lines 674, 676)
5. **Magic numbers** - `pageSize: 20` hardcoded (line 157)

### Performance
- ✅ Server pagination (20/page)
- ✅ Skeleton loading (`CashboxSkeleton`)
- ✅ `useDeferredValue` not used but `deferredQuery` in settlement page
- ✅ No virtualization needed for journal — server-paginated at 20/page (≤5 on overview); see CBX-006 reclassification
- ⚠️ All 3 tab panels mount eagerly (overview charts, ledger table, monthly report)
- ⚠️ `useCashbox` re-renders on any state change

---

## 6. Backend Findings (Inferred)

### API Contracts
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/cashbox` | GET | Paginated transactions with filters |
| `/cashbox/monthly` | GET | Monthly report data |
| `/cashbox/summary` | GET | Hero KPIs + drawer + insights |
| `/cashbox/trend` | GET | Chart sparklines |
| `/cashbox/insights` | GET | Anomaly detection |
| `/cashbox/transactions` | POST | Create deposit/withdrawal |
| `/cashbox/transactions/:id/void` | POST | Void with reason |
| `/cashbox/settle` | POST | Settle shift |
| `/cashbox/approve` | POST | Approve month |
| `/cashbox/reopen` | POST | Reopen month |
| `/cashbox/export/csv` | GET | CSV export |
| `/cashbox/export/excel` | GET | Excel export |

### Business Logic (Frontend-enforced)
- **Idempotency:** `rotateCashCreateKey()` on modal open (line 388)
- **Void rules:** Server rejects linked movements & closed months (line 187-188)
- **Monthly approval:** Only `can_approve`/`can_reopen` from server response
- **Settlement:** Cross-page, separate endpoint

### Gaps to Verify
- [ ] Idempotency key validated server-side (not just client rotation)
- [ ] Monthly approval audit trail (who, when, why)
- [ ] Concurrent settlement prevention (optimistic locking)
- [ ] Anomaly detection algorithm transparency
- [ ] Cash balance consistency (transaction + shift + settlement)

---

## 7. Database Findings (Inferred)

### Likely Tables
```sql
cash_transactions (
  id, transaction_no, type, direction, amount, currency,
  payment_method, notes, recipient_name, reference_no,
  balance_after, shift_id, settled, settled_at, settled_by,
  voided, voided_at, voided_by, void_reason,
  created_by, created_at, transaction_date
)

cash_shifts (
  id, shift_no, opened_at, closed_at, opened_by, closed_by,
  expected_closing_cash, actual_closing_cash, variance,
  status, invoice_count, total_in, total_out, net_flow
)

cash_settlements (
  id, settlement_date, shift_id, counted_cash, variance,
  settlement_note, status, approved_by, approved_at
)

cash_anomalies (
  id, detected_at, anomaly_type, severity, transaction_nos,
  details, reviewed, reviewed_by, reviewed_at
)
```

### Indexing Needs
- `cash_transactions (shift_id, direction)` - for shift summaries
- `cash_transactions (created_at, direction)` - for trend charts
- `cash_transactions (voided, created_at)` - for voided filter
- `cash_shifts (opened_at)` - for monthly report
- `cash_settlements (settlement_date, status)` - for settlement page

---

## 8. Security Findings

### Verified (Frontend)
✅ Role-gated actions (cash in/out, settlement view, approve/reopen)
✅ Void requires reason (min 3 chars client-side)
✅ Server rejects void on linked/closed-month (line 187-188 comment)
✅ Monthly approve/reopen gated by `can_approve`/`can_reopen` from server

### Needs Backend Verification (Critical)
| Risk | Scenario | Mitigation Needed |
|------|----------|-------------------|
| **P0: Balance manipulation** | Direct API call to create transaction with arbitrary `balance_after` | Server must compute balance, ignore client value — **CLOSED (Dec 2026):** server computes it under vault row lock; client schema has no such field (CBX-002). |
| **P0: Double deposit** | User clicks deposit twice fast - idempotency key rotation only client | Server must validate idempotency key — **PARTIAL (Dec 2026):** server dedup + unique constraint prevent double-booking; concurrent loser replays winner except SQLite path may 500 (CBX-001). |
| **P0: Monthly close bypass** | API call to approve month without `can_approve` | Server re-checks role & permissions — **CLOSED (Dec 2026):** approve re-checks role + month-ended, 409 on re-approve; no cashbox reopen exists (CBX-003). |
| **P1: Void escalation** | Void approved month via API | Server checks `settled`/`approved` status — **CLOSED (Dec 2026):** guards verified server-side (`cashbox.py:565-566,581,597-610`). |
| **P1: Anomaly data leak** | Insights expose other users' transactions | Server filters by permission |

### OWASP Mapping
- **A01: Broken Access Control** - Monthly approve/reopen, void need server enforcement
- **A04: Insecure Design** - Idempotency key pattern is good but needs server validation
- **A07: Identification Failures** - No MFA on cash operations

---

## 9. ERP Logic Findings

### Business Process Alignment
✅ **Daily cash cycle:** Shifts → Transactions → Settlement → Monthly close
✅ **Variance tracking:** Expected vs Actual per shift, aggregate per day
✅ **Approval workflow:** Monthly approve/reopen with audit trail
✅ **Anomaly detection:** Automated flagging of discrepancies
✅ **Cross-reference:** Settlement page for detailed reconciliation

### Gaps/Risks
| Issue | Business Impact |
|-------|-----------------|
| No multi-currency cashbox | If salon accepts USD/EUR alongside local |
| No cash handover protocol | Shift change - who verifies float? |
| No petty cash sub-ledger | Small expenses mixed with main cash |
| Settlement-print only on demand | No automatic daily settlement PDF archive |

---

## 10. Redesign Level Assessment

**Current Level:** Level 1 (Visual Refresh) → **Recommended: Level 1**

### Justification
- **Architecture is solid** - tab separation, unified scope, URL state, component decomposition
- **UX is mature** - keyboard shortcuts, anomaly insights, month rail, saved views
- **Needs:** Visual consistency with design system, virtualization, lazy tabs, minor mobile improvements

### Design A: Enterprise Professional
**Layout:**
- Persistent left rail: Month picker (rail) + Filters (collapsible)
- Main: Tabbed content with sticky header (period chips + actions)
- Overview: 4 KPI cards + 2-chart grid + Insights panel (responsive stack)
- Ledger: Virtualized table with inline row actions (settle/approve/void on hover)
- Monthly: Horizontal month cards with approve/reopen inline

**Key Changes:**
1. **Split-pane desktop** - Month rail always visible (collapsible)
2. **Virtualized journal** - react-vindow for 1000+ rows
3. **Inline row actions** - No modal for settle/approve (direct in row)
4. **Density toggle** - Compact/Standard row height
5. **Command palette** - Quick actions (new deposit, export, jump to date)

### Design B: Modern Premium
**Layout:**
- Minimal header with period selector + FAB (deposit/withdraw)
- Overview: Metric cards with sparklines, anomaly cards as "toasts"
- Ledger: Card-based on mobile, table on desktop - hover actions
- Monthly: Timeline view with status badges
- Side sheets for modals (deposit, void, settle)

**Comparison:**
| Criterion | Design A | Design B |
|-----------|----------|----------|
| Cashier efficiency | ★★★★★ | ★★★☆☆ |
| Owner review | ★★★★☆ | ★★★★★ |
| Mobile | ★★★☆☆ | ★★★★★ |
| Implementation | Medium | High |

**Recommendation:** **Design A** - Cashiers use this daily for high-volume data entry. Density, keyboard speed, and always-visible month context matter more than visual polish.

---

## 11. Features Proposal

| Feature | Value | Dependencies | Effort |
|---------|-------|--------------|--------|
| **Shift handover wizard** | Structured shift change verification | Backend workflow, UI | Medium |
| **Petty cash sub-ledger** | Separate small expenses | Schema, API, UI tab | Medium |
| **Auto-settlement rules** | Auto-approve zero-variance shifts | Backend rules engine | High |
| **Multi-currency cashbox** | Track USD/EUR separately | Schema, API, UI | High |
| **Daily settlement PDF auto-gen** | Compliance archive | Backend job, storage | Medium |
| **Cash float tracking** | Opening/closing float per shift | Schema (add to shifts) | Low |

---

## 12. Before / After

| Metric | Current | Target (Design A) |
|--------|---------|-------------------|
| Time to deposit | ~8 sec (modal) | ~5 sec (inline/FAB) |
| Time to settle shift | ~10 sec (modal) | ~3 sec (inline) |
| Time to monthly approve | ~5 sec | ~2 sec (inline) |
| JS bundle (page) | ~220 KB | ~150 KB (lazy tabs) |
| DOM nodes (ledger, 50 rows) | ~1200 | ~500 (virtualized) |
| Lighthouse Performance | ~78 | ~92 |

---

## 13. Scores /10

| Dimension | Score | Basis |
|-----------|-------|-------|
| UI | 8/10 | Clean, consistent, good visual hierarchy |
| UX | 9/10 | Excellent workflow, keyboard shortcuts, unified scope, anomaly insights |
| Frontend | 7/10 | Large page, god hook, no virtualization, eager tabs |
| Backend | ?/10 | Not audited |
| Database | ?/10 | Not audited |
| Security | 6/10 | Frontend gates good; idempotency & balance need server enforcement |
| Performance | 7/10 | Server pagination, skeletons; no virtualization, eager mounts |
| Maintainability | 6/10 | 1017-line page, multiple URL sync effects |
| ERP Logic | 9/10 | Complete daily cycle, variance, approval, anomalies, settlement link |

---

## 14. Prioritized Findings

### Critical (P0)
1. **CBX-001:** Idempotency key not validated server-side - duplicate deposit risk — **CLOSED (Dec 2026):** server dedups by (creator, key) with DB unique backstop (`crud/core_business.py:279-291`; `models/cash_transaction.py:66-70`). Concurrent same-key loser returns the winner's row on BOTH engines: row-locking via SAVEPOINT (`core_business.py:422-435`), and SQLite via a layered savepoint — outer `SAVEPOINT cbx_idem_outer` pins the transaction so pysqlite's RELEASE cannot commit early, inner `begin_nested` + `except IntegrityError → _replay_row` (`core_business.py:436-461`). Deterministic race test `backend/tests/test_cashbox_idempotency_race.py` (endpoint + CRUD companion, 2 passed); phase0+pos-concurrency (11) and `-k cashbox` (35) green.
2. **CBX-002:** `balance_after` accepted from client - balance manipulation risk — **CLOSED (Dec 2026):** no client field (`schemas/core_business.py:49-58`); server-computed from the locked vault row (`crud/core_business.py:347-349,373`).
3. **CBX-003:** Monthly approve/reopen not re-validated server-side — **CLOSED (Dec 2026):** approve is role-gated (admin/owner/manager), month-ended-only, 409 if already approved (`cashbox.py:198,209-214`; `cashbox_monthly_service.py:462-471`); no cashbox reopen exists by design.

### High (P1)
4. **CBX-004:** Page component too large (1017 lines) - extract tab panels — **CLOSED (Dec 2026):** `Cashbox.tsx` 1115 → 750 lines. Extracted `JournalStates`, `dialogs/VoidTransactionDialog`, `dialogs/ViewTransactionDialog`, `dialogs/CashEntryDialog`, `CashboxOverviewTab`, `CashboxLedgerTab` (barrel-exported; page imports only via `@/features/cashbox`). Behaviour-preserving cut-paste, verified per stage (eslint + tsc + 19 cashbox tests) and by three independent QA agents.
5. **CBX-005:** God hook `useCashbox` - split into focused hooks — **CLOSED (Dec 2026):** `useCashbox.ts` 364 → 149-line facade composing `useCashboxOverview`, `useCashboxLedger`, `useCashboxActions`. Public 41-key contract, query keys, effects and invalidations byte-identical; `cashboxHooks.test.tsx` passes unmodified. QA: token-level diff vs HEAD, no findings.
6. **CBX-006:** No virtualization for journal table — **reclassified (Dec 2026): not worth doing.** `CashboxJournal` maps all of its `rows` prop with no internal cap, but the cap is enforced upstream and is airtight: server-side pagination at `pageSize: 20` (`Cashbox.tsx` → `useCashboxLedger` sends `{ limit: 20, page }` to `GET /cashbox/transactions`; backend clamps `limit` to ≤500 even for direct API calls). Ledger renders ≤20 rows (previous page replaced via `keepPreviousData`, never accumulated); overview renders `slice(0, 5)`. No show-all/infinite-scroll path exists (export is a file download, not DOM). Virtualization would add measurement/RTL complexity to save a dozen off-screen rows. Revisit only if the page-size policy grows past ~100. Same class as PYR-006 (payroll capped at 30/page).
7. **CBX-007:** Eager mounting of all 3 tab panels — **CLOSED (Dec 2026):** panels lazy-load on first activation via feature-internal `components/lazyTabs.tsx` (`LazyCashboxOverviewTab`/`LazyCashboxLedgerTab`/`LazyCashboxMonthlyReport`, barrel-exported) wrapped in per-tab `<Suspense>` with `LedgerLoading` fallback. Page hooks + months-list query stay eager (the ledger rail reads them on every tab); dialogs stay static. Note: Radix already unmounted inactive panels, so this splits chunks rather than changing mount semantics; a failed chunk bubbles to the root error boundary (same exposure as route chunks).
7. **CBX-008:** Multiple URL sync `useEffect`s - unify — **CLOSED (Dec 2026):** the two effects' rules extracted to pure, unit-tested `utils/cashboxUrlState.ts` (`hydrateCashboxUrl` / `serializeCashboxUrl` + the moved `PERIOD_OPTIONS`); the effects keep their mount-only / continuous-write split and identical dep arrays + `replace:true`. The stale `from/to` retention quirk (outside the custom preset) is preserved and pinned by test. 8 new tests; 29/29 cashbox tests green.

### Medium (P2)
9. **CBX-009:** Inline CSS import breaks isolation — **reclassified (Dec 2026): documented reservation, not a defect.** Page-level feature-CSS import is the established convention (cf. `payroll.css`: "each page's CSS is code-split with its route, exactly like the cashbox feature styles"); `cashbox.css` holds only namespaced `cb-*` single-class selectors. Moving it to the barrel would drag the stylesheet into unrelated consumers/tests. Revisit if a `cb-*` component is reused outside the Cashbox route.
10. **CBX-010:** Missing imports (`TransactionError`, `LedgerLoading`) — **inaccurate as written (Dec 2026):** both were page-local functions (not missing); extracted to `components/JournalStates.tsx` in CBX-004 stage 1.
11. **CBX-011:** Hardcoded `pageSize: 20` — **CLOSED (Dec 2026):** named `CASHBOX_PAGE_SIZE` exported from `useCashbox` (via barrel `export *`); hook default and the page's single call site both use it. Value/query key unchanged (20).
12. **CBX-012:** Void dialog - no character counter for reason — **CLOSED (Dec 2026):** live `{{count}} / 3` counter under the reason field (`cashbox.voidReasonCount`, en+ar), wired via `aria-describedby`, danger-styled at 1–2 trimmed chars; min-3 disable semantics unchanged.

### Low (P3)
13. **CBX-013:** `printMoney` vs `formatMoneyExact` inconsistency — **CLOSED (Dec 2026), scoped fix:** the split is intentional by surface (print = 0dp `printMoney`; compact screen = `formatCurrency`; monthly statement screen = 2dp `formatMoneyExact`), except the monthly PRINT sheet, which printed the statement at 0dp. `monthlyPrint.ts` now renders all 7 money sites via `formatMoneyExact` so print matches screen cent-for-cent. Global `printMoney` and `printSelectedMovements` untouched.
14. **CBX-014:** Monthly report component not audited (separate file) — **CLOSED (Dec 2026):** audited and split (`CashboxMonthlyReport` 782 → 251 lines into `components/monthly/*`); its two Highs fixed (statement money at 2 decimals via `formatMoneyExact`; Approve CTA role-gated). Residual print alignment tracked under CBX-013.

---

## 15. Implementation Impact

| Change | Files | Services | Tables | Contracts |
|--------|-------|----------|--------|-----------|
| Split page/hook | `Cashbox.tsx`, `useCashbox.ts`, new hooks | - | - | - |
| Virtualize journal | `CashboxJournal.tsx` | - | - | - |
| Lazy tabs | `Cashbox.tsx`, dynamic imports | - | - | - |
| Server idempotency | API routes, `cashboxService` | cashboxService | cash_transactions (add key) | POST /transactions |
| Server balance calc | API routes | cashboxService | cash_transactions | POST /transactions |
| Server approve check | API routes | cashboxService | cash_shifts | POST /approve, /reopen |

---

## 16. Tests & Rollback

### Acceptance Tests
- [ ] Idempotent deposit: same key → single transaction
- [ ] Balance computed server-side: client `balance_after` ignored
- [ ] Monthly approve: 403 for non-authorized, audit log written
- [ ] Void: 409 for linked movement, 403 for closed month
- [ ] Virtualized journal: 500 rows, 60fps scroll
- [ ] Lazy tabs: overview/ledger/monthly chunks load on click
- [ ] RTL: month rail, shortcuts (arrows mirrored), labels
- [ ] Keyboard: Arrow keys navigate days, `T` = today

### Rollback
1. Feature flag `CASHBOX_V2`
2. Old components preserved
3. DB: additive columns only (idempotency_key)
4. API versioning for new validation endpoints

---

## 17. Approval Required

**Decisions needed:**
1. ✅ **Design A (Enterprise)** recommended - confirm?
2. ❓ **Inline row actions** for settle/approve/void? (Replaces modals)
3. ❓ **Shift handover** wizard in scope?
4. ❓ **Petty cash** sub-ledger needed?
5. ❓ **Auto-settlement** rules for zero-variance?

---

**Status:** AUDIT COMPLETE - AWAITING APPROVAL FOR REDESIGN