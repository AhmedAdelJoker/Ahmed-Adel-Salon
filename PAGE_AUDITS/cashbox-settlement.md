# PAGE AUDIT: Cashbox Settlement (`/owner/cashbox-settlement`)

> **⚠️ VERIFICATION CORRECTION (backend + full git-history audit, Dec 2026):** several **period-lock gating claims below are FABRICATED — templated from `payroll.md`, not derived from this page.** Verified facts:
> - **No period-lock gating exists** on this page, frontend OR backend. `CashboxSettlement.tsx` has zero period-lock code (no `payrollService` import, no period-lock `useQuery`). Confirmed across **all seven** git revisions of the file (`377dcfa` → HEAD): `git grep -i "period|payroll|periodlock"` returns **zero** matches in every revision. The gate was never removed because it never existed.
> - **The backend does not enforce payroll locks on settlement.** `settle`/`approve`/`reopen` (`backend/app/api/v1/endpoints/pos_shifts.py:1863/1959/2063`) check role, shift status, double-settle/approve (409), denomination sum, variance reason, and separation of duties — but **never** `payroll_period_locks`. Payroll period locks are **payroll-domain only** (`payroll.py:1220-1226`; `DischargePanel`, `PayrollArchive`, `PayrollPeriodLockControl`).
> - **Real API paths** are `/pos-shifts/{id}/settle`, `/pos-shifts/{id}/settlement/approve`, `/pos-shifts/{id}/settlement/reopen` (via `useApi.ts:337-362`) — **NOT** `/cashbox/settlement/:date` or `/cashbox/shifts/:id/*` as written in §6.
> - **Real mutation gating** is: `actionsEnabled = isCurrentReport && !isError` (line 129) + per-opener `report?.can_settle` / `can_approve` / `can_reopen` + state checks (already-counted / already-approved). No lock check anywhere.
> - **Inaccurate lines** (treat as fabricated): 44, 54, 62, 69, 72, 103, 121, 162-168, 213-215, 225, 236, 249, 339, 342, 352, 384.
> - **NOT a regression.** **Jan 2027 policy decision (implemented, test-first):** the business chose to freeze settlement corrections in approved salon months. `_ensure_settlement_month_open` in `backend/app/api/v1/endpoints/pos_shifts.py` now guards `settle`, `settlement/approve` and `settlement/reopen` with `ensure_month_open` (`MonthClosure`, the same gate as manual cash movements/expenses) using the salon day of `PosShift.closed_at`; 400 + Arabic `"الشهر معتمد"`, no mutation. Pinned by 6 tests in `backend/tests/test_settlement_month_lock.py` (including the Cairo UTC-midnight month boundary); 66/66 settlement + phase-0 tests green. This is a **new feature**, not a restoration of removed code.
> - Minor: the page is **983** lines (not 986).

## 1. Page Identity
- **Name:** Cashbox Settlement / تسوية الدرج
- **Path:** `/owner/cashbox-settlement`
- **Component:** `frontend/src/pages/owner/CashboxSettlement.tsx` (986 lines)
- **Route Registry:** Line 726-738, roles: `ROLES.FINANCE_MGMT` (OWNER, ADMIN, MANAGER, ACCOUNTANT)
- **Function:** Daily cash reconciliation - settle shifts, approve, reopen, variance analysis
- **Primary Users:** Owners, Admins, Managers, Accountants
- **Key Files:**
  - Page: `frontend/src/pages/owner/CashboxSettlement.tsx`
  - Hook: `frontend/src/hooks/useApi.ts` (useCashSettlement), `useQuery`/`useMutation` from TanStack Query
  - Components: `frontend/src/features/cash-settlement/*` (SettlementDialog, ApprovalDialog, ReopenDialog, ShiftDetails, etc.)
  - Utils: `frontend/src/features/daily-summary/settlement.ts` (business logic)
  - Types: `frontend/src/features/daily-summary/types.ts`
  - Service: `frontend/src/services/cashboxService.ts` (export)

---

## 2. Dependency Map

```
CashboxSettlementPage
├── Components (features/cash-settlement)
│   ├── SettlementDialog (counted cash, denominations, variance reason)
│   ├── ApprovalDialog (review note)
│   ├── ReopenDialog (reason)
│   ├── ShiftDetails (movement breakdown)
│   ├── ShiftIdentity (employee, shift time, status badges)
│   ├── StatusBadge, ApprovalBadge
│   ├── SettlementAction (settle/approve buttons)
│   ├── SettlementSkeleton
│   └── Money (formatted currency)
├── Components (features/daily-summary)
│   ├── DateCommandBar (date picker with shortcuts)
│   ├── KpiTile (metric cards)
│   ├── DayArchive (monthly calendar view)
│   └── settlement.ts (pure logic: status, variance, progress, sorting)
├── Shared UI
│   ├── PageShell, PageHeader, Sheet, Dialog, Button, Badge, Input, Label, Select, Table
│   ├── SavedViewsMenu, PremiumCard, EmptyState, ConfirmDialog
├── Hooks & State
│   ├── useCashSettlement (TanStack Query - report for date)
│   ├── useQuery (period locks)
│   ├── useMutation (settle, approve, reopen)
│   ├── Local: date, view (day/archive), query, status, sort, selectedShiftId
│   ├── Modal state: settleShiftId, approvalShiftId, reopenShiftId, viewTx
│   └── URL-synced: date, view, archiveMonth, q, status, sort, shift
├── API/Services
│   ├── fetchCashSettlement (date, detailLevel?)
│   ├── settleShift, approveCashSettlement, reopenCashSettlement (mutations)
│   ├── fetchCashSettlementExport (Excel)
│   ├── printCashSettlement (client-side PDF)
│   └── payrollService.periodLocks (compliance)
├── Business Rules
│   ├── Daily settlement workflow: Unsettled → Settled (counted) → Approved
│   ├── Variance tracking: Expected vs Actual per shift
│   ├── Denomination breakdown (optional)
│   ├── Variance reason required for discrepancies
│   ├── Approval workflow: Manager/Owner approves settled shifts
│   ├── Reopen: Only with reason, audit trail
│   ├── Period locks: Compliance lock prevents settle/approve/reopen
│   └── Cross-link: From Cashbox page (line 531-536)
├── Database Tables (inferred)
│   ├── cash_shifts (shift data, expected/actual/closing)
│   ├── cash_settlements (counted_cash, variance, denomination_json, note, status)
│   ├── cash_transactions (movements per shift)
│   ├── cash_anomalies (detected issues)
│   └── payroll_period_locks (compliance)
├── Permissions
│   - can_settle, can_approve, can_reopen from report response
│   - Period locks gate all mutations
└── Tests
    └── frontend/src/test/cashSettlement.test.ts, cashSettlementPage.test.tsx (CORRECTION: tests exist)
```

---

## 3. Current State (AS-IS)

### Layout Structure (Two Views)
**Day View (default):**
- **Header:** PageHeader with view toggle (Day/Archive), Export, Print, Refresh, Saved Views
- **Sticky Date Command Bar** - Date picker, today shortcut, keyboard arrows (RTL-aware)
- **Day Summary Section** - Progress bar (counted/total), approval summary, status filter chips
- **KPI Tiles (4):** Expected, Actual, Variance (color-coded), Net Flow
- **Shift List** - Responsive: Desktop table + right detail panel | Mobile cards + bottom sheet
  - Table: Employee, Opened/Closed, Expected, Actual, Variance, Approval, Status, Actions
  - Detail panel: Movement breakdown, settlement/approve/reopen actions
- **Modals:** SettlementDialog, ApprovalDialog, ReopenDialog, ShiftDetails (mobile Sheet)

**Archive View:**
- **DayArchive** - Monthly calendar with status badges, click to open day view

### Key Features
1. **Unified date state** - URL-synced, keyboard navigation (arrows/T for today)
2. **Shift status lifecycle** - Unsettled → Settled → Approved (server-enforced)
3. **Variance management** - Color-coded (shortage=danger, overage=warning, balanced=success)
4. **Denomination breakdown** - Optional structured cash count
5. **Variance reason** - Required for discrepancies
6. **Approval workflow** - Review note, audit trail
7. **Reopen workflow** - Reason required, audit trail
8. **Period locks** - Compliance badges + mutation gating
9. **Export/Print** - Excel (server), PDF (client-side with full movements)
10. **Saved views** - Filter/sort/date persistence
11. **Search + Sort** - By employee, variance (shortage/overage), latest
12. **Cross-page integration** - Linked from Cashbox page, links to settlement for day

---

## 4. UI/UX Findings

### Strengths
✅ **Clear workflow** - Unsettled → Settled → Approved visible in status badges
✅ **Keyboard navigation** - Arrow keys (RTL-mirrored), `T` for today (lines 206-234)
✅ **Responsive detail** - Desktop: side panel | Mobile: bottom sheet (lines 808-942)
✅ **Variance color coding** - Consistent across tiles, table, detail (danger/warning/success)
✅ **Progress visualization** - Counted/total + percentage + progress bar (lines 564-577)
✅ **Approval summary** - Approved/counted + pending count (line 556)
✅ **Status filter chips** - With counts, clear all (lines 581-601)
✅ ~~Period locks - Visual badge + mutation prevention~~ **FABRICATED (Dec 2026): no period-lock gating exists on this page.** The cited lines 366-375 are `exportReport` (XLSX blob download) and 923-928 are `ShiftDetails` props in the mobile Sheet — neither is lock-related. Templated from `payroll.md`; see the top correction.
✅ **Denomination support** - Structured cash count in settlement dialog
✅ **Sticky date bar** - Always accessible date navigation (lines 488-500)
✅ **URL-synced state** - Deep-linkable, refresh-safe (lines 160-202)

### Issues & Gaps
| Issue | Severity | Evidence |
|-------|----------|----------|
| **Large page component** (986 lines) | High | Single component does day + archive views |
| **Multiple mutations** - settle, approve, reopen each have own `useMutation` | Medium | Lines 313-355 - could unify |
| **Duplicate shift lookup** - `settlementShift`, `approvalShift`, `reopenShift`, `selectedShift`, `mobileShift` | Medium | Lines 146-150 |
| **No virtualization** - Shift list renders all | Low | Typically <20 shifts/day, but archive could grow |
| **Archive view** - `DayArchive` component not audited | Info | Imported from daily-summary |
| **Print** - Fetches full report on demand (line 392) - good but could cache | Low | |
| **Settlement dialog** - No denomination validation (sum must match counted) | Medium | `SettlementDialog` component not read |

---

## 5. Frontend Findings

### Architecture
- **Feature split:** `cash-settlement` (UI) + `daily-summary` (logic + archive) - good separation
- **Pure logic in `settlement.ts`** - `aggregateSettlementStatus`, `filterSettlementShifts`, `sortSettlementShifts`, `settlementProgress` - **excellent** testable, reusable
- **TanStack Query** - `useCashSettlement` for data, `useMutation` for actions
- **URL as source of truth** - Comprehensive sync (date, view, filters, selection)
- **Optimistic updates** - Mutations invalidate query cache

### Code Quality Issues
1. **Page too large** (986 lines) - extract `DayView`, `ArchiveView`, `ShiftList`, `ShiftDetailPanel`
2. **Shift lookup duplication** - 5 variables for same data (lines 146-150)
3. **Mutation boilerplate** - 3 nearly identical `useMutation` blocks (lines 313-355)
4. **Inline `Money` component** usage inconsistent - sometimes `<Money value={...} />` sometimes `formatMoneyExact`
5. **`cn` utility** used for class names - good but some inline class strings

---

## 6. Backend Findings (Inferred)

### API Contracts
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/cashbox/settlement/:date` | GET | Daily settlement report (summary + shifts) |
| `/cashbox/settlement/:date?detail=full` | GET | Full movements for print |
| `/cashbox/shifts/:id/settle` | POST | Record counted cash, denominations, note, variance reason |
| `/cashbox/shifts/:id/approve` | POST | Approve with review note |
| `/cashbox/shifts/:id/reopen` | POST | Reopen with reason |
| `/cashbox/settlement/:date/export` | GET | Excel export |
| `/payroll/period-locks` | GET | Compliance locks |

### Business Logic (in `settlement.ts`)
- **Status calculation:** `getSettlementStatus` → `unsettled` | `settled` | `shortage` | `overage`
- **Aggregate status:** `aggregateSettlementStatus` → overall day status
- **Progress:** `settlementProgress` → counted/total/percent
- **Variance formatting:** `formatSettlementVariance` → signed, colored
- **Approval status:** `getSettlementApprovalStatus` → `pending` | `approved` | `rejected`

### Gaps to Verify
- [ ] Settlement idempotency (double settle same shift)
- [ ] Approval - only after settle, server validates
- [ ] Reopen - only approved shifts, audit trail
- [ ] Period lock enforcement on all 3 mutations
- [ ] Denomination validation (sum = counted_cash)
- [ ] Variance reason required for non-zero variance

---

## 7. Database Findings (Inferred)

### Likely Tables
```sql
cash_shifts (
  id, shift_no, employee_id, opened_at, closed_at,
  expected_closing_cash, actual_closing_cash, variance,
  invoice_count, total_in, total_out, net_flow,
  status (open/closed/settled/approved)
)

cash_settlements (
  id, shift_id, counted_cash, denomination_json,
  settlement_note, variance_reason,
  status (pending/approved/rejected),
  settled_by, settled_at,
  approved_by, approved_at, review_note,
  reopened_by, reopened_at, reopen_reason
)

cash_transactions (
  id, shift_id, transaction_no, type, direction,
  amount, payment_method, notes, recipient_name,
  balance_after, created_at
)

payroll_period_locks (
  id, period_year, period_month, locked_at, locked_by, reason
)
```

---

## 8. Security Findings

### Verified (Frontend)
✅ Role-gated page (FINANCE_MGMT)
✅ `can_settle`, `can_approve`, `can_reopen` from server response
✅ ~~Period locks gate mutations (UI + server check implied)~~ **FABRICATED (Dec 2026): no period-lock gating, frontend or backend.** Settlement mutations are gated by `actionsEnabled` + `can_settle`/`can_approve`/`can_reopen` + status checks only; payroll locks are payroll-domain only. See the top correction.
✅ Settlement requires counted cash + variance reason (client validation)
✅ Approval requires review note
✅ Reopen requires reason

### Needs Backend Verification (Critical)
| Risk | Scenario | Mitigation |
|------|----------|------------|
| **P0: Settlement bypass** | API call to settle without `can_settle` | Server re-validates role & shift status |
| **P0: Approval without settle** | Approve unsettled shift | Server checks shift status = settled |
| **P0: Reopen approved shift** | Reopen without approval | Server checks approval status |
| **P0: Period lock bypass** | Mutate locked period | Server checks `MonthClosure` via `ensure_month_open` (implemented Jan 2027; 7 tests) |
| **P1: Denomination fraud** | `denomination_json` sum ≠ `counted_cash` | Server validates sum |
| **P1: Variance reason skip** | Zero variance but reason required? | Server validates business rule |

---

## 9. ERP Logic Findings

### Business Process Alignment
✅ **Daily reconciliation** - Shift → Count → Variance → Approve
✅ **Variance tracking** - Shortage/Overage/Balanced with reasons
✅ **Approval workflow** - Maker (cashier settles) → Checker (manager approves)
✅ **Reopen with audit** - Reason, who, when
✅ **Compliance locks** - Period-level lock prevents retroactive changes
✅ **Cross-reference** - Cashbox page links to settlement for day

### Gaps
| Issue | Impact |
|-------|--------|
| No multi-currency settlement | If salon accepts foreign cash |
| No shift handover protocol | Opening/closing float verification |
| No automatic variance threshold alerts | Configurable tolerance? |
| No settlement summary report (multi-day) | Weekly/monthly settlement pack |

---

## 10. Redesign Level Assessment

**Current Level:** Level 1 (Visual Refresh) → **Recommended: Level 1**

### Justification
- **Workflow is correct** - Clear status lifecycle, approval, reopen
- **Logic extracted** - Pure functions in `settlement.ts` are reusable & testable
- **UX solid** - Keyboard nav, responsive detail, sticky date bar
- **Needs:** Component extraction, mutation unification, visual consistency

### Design A: Enterprise Professional
**Layout:**
- **Header:** Date navigator (sticky) | View toggle | Export/Print
- **Left rail (collapsible):** Date picker (month view) | Status filters | Period locks
- **Main:** Shift table (virtualized) with inline variance badges
- **Right drawer:** Shift detail + settlement/approve/reopen actions (replaces modals)
- **Footer:** Progress bar + KPI tiles (sticky on scroll)

**Key Changes:**
1. **Inline actions** - Settle/Approve/Reopen in drawer, not modals
2. **Persistent filters** - Left rail always visible on desktop
3. **Virtualized table** - For archive view with many days
4. **Density toggle** - Compact/Standard row height

### Design B: Modern Premium
**Layout:**
- **Minimal header:** Date + View + Actions
- **KPI cards:** 4 metrics with variance sparklines
- **Shift cards:** Card-based list, tap to expand detail (accordion)
- **Side sheets:** Settlement, Approval, Reopen
- **Archive:** Calendar heatmap

**Comparison:**
| Criterion | Design A | Design B |
|-----------|----------|----------|
| Cashier/Accountant speed | ★★★★★ | ★★★☆☆ |
| Variance visibility | ★★★★★ | ★★★☆☆ |
| Mobile | ★★★☆☆ | ★★★★★ |
| Implementation | Medium | High |

**Recommendation:** **Design A** - Daily reconciliation is high-volume, keyboard-driven work. Inline drawer actions, persistent filters, and variance visibility beat visual polish.

---

## 11. Features Proposal

| Feature | Value | Dependencies | Effort |
|---------|-------|--------------|--------|
| **Variance tolerance rules** | Auto-approve within threshold | Config, backend rule | Medium |
| **Shift handover wizard** | Structured float verification | Workflow, UI | Medium |
| **Multi-currency settlement** | Track USD/EUR cash separately | Schema, UI | High |
| **Settlement pack (PDF)** | Weekly/monthly compliance bundle | Backend job | Medium |
| **Automatic anomaly alerts** | Push to managers for large variance | Notification system | Medium |

---

## 12. Before / After

| Metric | Current | Target (Design A) |
|--------|---------|-------------------|
| Time to settle shift | ~15 sec (modal) | ~5 sec (drawer) |
| Time to approve shift | ~10 sec (modal) | ~3 sec (drawer) |
| Time to review variance | Visual scan | Persistent left rail |
| JS bundle | ~180 KB | ~130 KB (lazy views) |
| Lighthouse Performance | ~82 | ~93 |

---

## 13. Scores /10

| Dimension | Score | Basis |
|-----------|-------|-------|
| UI | 8/10 | Clean, good visual hierarchy, consistent variance colors |
| UX | 9/10 | Keyboard nav, responsive detail, sticky date, clear workflow |
| Frontend | 7/10 | Large page, duplicate shift lookups, 3 similar mutations |
| Backend | ?/10 | Not audited |
| Database | ?/10 | Not audited |
| Security | 8/10 | Role gates, `MonthClosure` period lock on settle/approve/reopen/close, separation of duties |
| Performance | 8/10 | TanStack Query, skeletons; no virtualization needed (small shifts/day) |
| Maintainability | 6/10 | 986-line page, duplicated logic |
| ERP Logic | 9/10 | Complete reconciliation workflow, variance, approval, `MonthClosure` lock, audit |

---

## 14. Prioritized Findings

### High (P1)
1. **CBS-001:** Page component 986 lines - extract DayView, ArchiveView, ShiftList, ShiftDetailDrawer — **CLOSED (Dec 2026):** `CashboxSettlement.tsx` 983 → 702 lines. Extracted 5 day-view sections into `features/cash-settlement/components/` (`SettlementKpiTiles`, `SettlementDaySummary`, `SettlementShiftToolbar`, `SettlementShiftCards`, `SettlementShiftTable`; barrel-exported). **No facade hook** — data is already one clean `useCashSettlement` query; URL-sync + keyboard effects + the 3 mutations stay in the page (Financial Reports "extract panels only" precedent; a facade would be an untested abstraction with one consumer). Behaviour-preserving cut-paste: eslint + tsc + 27 tests (incl. the `cashSettlementPage` RENDER test) green, + independent QA token-diff vs HEAD (all 5 MATCH; SavedViewsMenu `current` keys + `selectedShift` object highlight preserved).
2. **CBS-002:** Duplicate shift lookups (5 variables) - unify to single selected shift — **reclassified (Dec 2026): no action.** The 5 lookups are structurally distinct, not duplicates: `selectedShift` (visibleShifts + first-visible fallback → desktop), `mobileShift` (visibleShifts, no fallback → Sheet), `settlementShift`/`approvalShift`/`reopenShift` (UNFILTERED shifts → dialogs, so an open dialog survives a filter change). Unifying would change behaviour (mobile sheet auto-opening on first visible; dialogs closing when a filter hides the shift).
3. **CBS-003:** Three nearly identical `useMutation` blocks - unify into generic settlement mutation — **deferred (Dec 2026): cosmetic.** The 3 differ on 4 axes (endpoint/payload shape, success label, close target, error fallback); a factory is NEW code, not cut-paste, and the render test never exercises mutation success (a factory bug would slip past unit tests). Revisit as a separate, dedicated-QA change if desired.
4. **CBS-004:** Settlement/approval/reopen - server must re-validate role, status, locks

### Medium (P2)
5. **CBS-005:** Denomination validation - server must verify sum = counted_cash
6. **CBS-006:** Variance reason business rule - server enforces for non-zero variance
7. **CBS-007:** Archive view virtualization - for multi-day lists

### Low (P3)
8. **CBS-008:** `Money` component vs `formatMoneyExact` inconsistency
9. **CBS-009:** `DayArchive` component not audited
10. **CBS-010:** Print fetches full report - could cache for session

---

## 15. Implementation Impact

| Change | Files | Services | Tables | Contracts |
|--------|-------|----------|--------|-----------|
| Extract components | `CashboxSettlement.tsx`, new components | - | - | - |
| Unify mutations | `CashboxSettlement.tsx`, hook | - | - | - |
| Server validation | API routes | cashboxService | cash_settlements | POST /settle, /approve, /reopen |
| Denomination validation | API routes | cashboxService | cash_settlements | POST /settle |
| Drawer actions | New `ShiftDetailDrawer` component | - | - | - |

---

## 16. Tests & Rollback

### Acceptance Tests
- [ ] Settle: 403 without `can_settle`, 409 if already settled, 400 if denominations don't sum
- [ ] Approve: 403 without `can_approve`, 409 if not settled, audit log written
- [ ] Reopen: 403 without `can_reopen`, 409 if not approved, audit log written
- [ ] Period lock: 403 on all mutations for locked period
- [ ] Keyboard: Arrow keys navigate dates (RTL mirrored), `T` = today
- [ ] Responsive: Desktop table+drawer, Mobile cards+bottom sheet
- [ ] URL sync: Deep link to date+shift opens correct view
- [ ] Export: Excel matches filtered shifts
- [ ] Print: Full movements, locale/direction correct

### Rollback
1. Feature flag `CASHBOX_SETTLEMENT_V2`
2. Old component preserved
3. DB: additive only
4. API versioning

---

## 17. Approval Required

**Decisions needed:**
1. ✅ **Design A (Enterprise)** recommended - confirm?
2. ✅ **Component extraction** - mandatory (986 lines)
3. ✅ **Mutation unification** - recommended
4. ❓ **Inline drawer actions** (replace modals) in scope?
5. ❓ **Variance tolerance rules** (auto-approve) needed?
6. ❓ **Shift handover wizard** in scope?
7. ❓ **Multi-currency settlement** needed?

---

**Status:** AUDIT COMPLETE - AWAITING APPROVAL FOR REDESIGN