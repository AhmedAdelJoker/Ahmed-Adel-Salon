# PAGE AUDIT: Payroll (`/owner/payroll`)

## 1. Page Identity
- **Name:** Payroll / إدارة الرواتب
- **Path:** `/owner/payroll`
- **Component:** `frontend/src/pages/owner/Payroll.tsx` (890 lines)
- **Route Registry:** Line 665-676, roles: `ROLES.FINANCE_MGMT` (OWNER, ADMIN, ACCOUNTANT, MANAGER)
- **Function:** Monthly payroll calculation, payment, advances, discharge sheets
- **Primary Users:** Owners, Admins, Accountants, Managers
- **Key Files:**
  - Page: `frontend/src/pages/owner/Payroll.tsx`
  - Hook: `frontend/src/features/payroll/hooks/usePayroll.ts`, `usePayrollDischarge.ts`
  - Components: `frontend/src/features/payroll/components/*` (PayrollHero, PayrollTable, PayrollInsights, DischargePanel, StaffSnapshot, PayrollModals)
  - Styles: `frontend/src/features/payroll/styles/payroll.css`
  - Types: `frontend/src/types/payroll.ts`
  - Service: `frontend/src/services/payrollService.ts`

---

## 2. Dependency Map

```
PayrollPage
├── Components (features/payroll)
│   ├── PayrollHero (period picker, KPIs, quick actions)
│   ├── PayrollTable (table/grid view, sorting, selection, bulk pay)
│   ├── PayrollInsights (analytics, advance aging, trends)
│   ├── DischargePanel (monthly discharge sheets)
│   ├── StaffSnapshot (per-employee summary)
│   ├── PayrollModals (pay, bulk pay, edit, advance, expected net)
│   ├── PayrollDensityControl, PayrollCurrencyControl, PayrollStatusBadge
│   └── PayrollExportBuilder (archive page)
├── Shared UI
│   ├── ReportShell, Pagination, ConfirmDialog, EmptyState, PremiumCard, SkeletonCard
│   ├── Button, Badge, Select, Dialog, Table, SavedViewsMenu
├── Hooks & State
│   ├── usePayroll (main - 100+ return values)
│   ├── usePayrollDischarge (discharge sheets)
│   ├── usePayrollMoney (currency conversion)
│   ├── Local: belowTab (insights/discharge/staff/advances), scroll handlers
│   └── URL-synced: period, filters, view mode (via saved views)
├── API/Services
│   ├── payrollService (calculate, pay, bulk-pay, advance, archive, export)
│   ├── exportService (CSV, Excel, PDF, transfers)
│   └── apiAdapter (response normalization)
├── Business Rules
│   ├── Monthly calculation (recalculate button)
│   ├── Payment workflow (individual + bulk)
│   ├── Advance management (create, delete, aging)
│   ├── Edit workflow (owner direct, audit trail)
│   ├── Discharge sheets (official monthly record)
│   ├── Period locking (compliance locks)
│   └── Currency conversion (multi-currency payroll)
├── Database Tables (inferred)
│   ├── payroll_records (monthly calculated)
│   ├── payroll_payments (actual payments)
│   ├── payroll_advances (advances against salary)
│   ├── payroll_discharge (official sheets)
│   ├── payroll_period_locks (compliance)
│   └── employees, users
├── Permissions
│   - Full access: OWNER, ADMIN, ACCOUNTANT, MANAGER
│   - Employee filter via URL (?employeeId=) for drill-down
└── Tests
    ├── frontend/test-results-auth/financial.json
    └── frontend/src/test/payrollComponents.test.tsx, payrollMoney.test.ts, payrollUrlState.test.ts, payrollStatusBadge.test.tsx, payrollDensityControl.test.tsx (CORRECTION: tests exist)
```

---

## 3. Current State (AS-IS)

### Layout Structure
- **Shell:** `ReportShell` with header actions (export, print, transfers, archive, density, saved views, discharge link, advance button, recalculate)
- **Hero:** `PayrollHero` - Period picker (month/year), KPI strip (total, paid%, growth, advances), quick presets
- **Employee Filter Banner:** Shows when drilled to single employee (from dashboard link)
- **Main Table:** `PayrollTable` - Table/Grid view, sortable, selectable, bulk pay, inline actions
- **Pagination:** `Pagination` with size changer
- **Quick Links Strip:** 4 cards (Payroll, Advances, Discharge, Settings)
- **Below-fold Detail Tabs:** Insights | Discharge | Staff | Advances (ARIA tabs pattern with keyboard nav)

### Key Features
1. **Period-aware** - Period picker drives ALL data (hero, table, insights, discharge)
2. **Recalculate** - Triggers server calculation, shows loading state
3. **Multi-view Table** - Dense table + card grid (mobile)
4. **Bulk Pay** - Multi-select → bulk pay modal → confirm
5. **Advance Management** - Create/delete, aging buckets (0-30, 31-60, 61-90, 90+)
6. **Edit Workflow** - Owner direct edit, audit modal with reason
7. **Discharge Sheets** - Official monthly record, printable
8. **Staff Snapshot** - Per-employee aggregation
9. **Insights** - Trends, advance aging, cancellations
10. **Multi-currency** - Currency control, conversion display
11. **Saved Views** - Filter/view/period persistence
12. **Period Locks** - Compliance locks badge + delete gating
13. **WhatsApp Payslip** - Send individual payslip
14. **Print/Export** - CSV, Excel, PDF, Bank transfer file

### Data Flow
- ~~`usePayroll` = **God Hook** (150+ destructured values on lines 53-151)~~ — **resolved (Dec 2026):** `usePayroll` is a thin facade composing 8 focused sub-hooks (`usePayrollPeriod`, `usePayrollFilters`, `usePayrollData`, `usePayrollSelection`, `usePayrollAdvances`, `usePayrollMutations`, `usePayrollPrint`, `usePayrollSystemLinks`); the ~98-value destructure is the unchanged public contract, not monolithic logic.
- Server-side pagination, filtering, sorting
- `usePayrollDischarge` separate hook (good)
- Optimistic updates for pay/advance/edit
- `periodSynced` flag prevents stale data display (line 261)

---

## 4. UI/UX Findings

### Strengths
✅ **Period-first design** - Single period drives everything (no forked state)
✅ **Below-fold tabs** - Insights/Discharge/Staff/Advances don't push table down
✅ **Recalculate pattern** - Explicit user action, loading state, prevents stale data
✅ **Advance aging** - Server buckets + client fallback, color-coded badges
✅ **Bulk pay workflow** - Selection → modal → confirm, with paid-count guard
5. **Period locks** - Visual badge + delete prevention
6. **WhatsApp integration** - Practical for salon context
7. **Multi-currency display** - Currency control + converted values
8. **Saved views** - Power user feature
9. **Keyboard navigation** - ARIA tabs pattern with RTL-aware arrows
10. **Print-optimized** - `printHideHeader`, virtualization disabled on print
11. **Loading state** - "Auditing" skeleton with period badge (lines 275-292)

### Issues & Gaps
| Issue | Severity | Evidence |
|-------|----------|----------|
| ~~**Massive God Hook**~~ - `usePayroll` returns 150+ values | ~~Critical~~ **Resolved** | Facade over 8 sub-hooks (Dec 2026); the destructure is the stable contract |
| ~~**Huge page component**~~ (890 lines) | ~~High~~ **Closed** | 890 → 532 (Dec 2026): 5 inline sections extracted to `features/payroll/components/` |
| **Inline CSS import** - `@import '@/features/payroll/styles/payroll.css'` | Low | Line 47 |
| **Virtualization only in archive** - Main payroll table not virtualized | Medium | `PayrollTable` renders all rows |
| **Advance age calculation** - Client fallback differs from server | Medium | Lines 883-890: `advanceAge` function |
| **Discharge panel** - Owned period separately (now fixed per comment) | Fixed | Line 156-159 comment |
| **Quick links** - Hardcoded 4 cards, not configurable | Low | Lines 563-605 |
| **Employee filter banner** - Only shows when `employeeIdFilter` set | Good | Lines 477-507 |

---

## 5. Frontend Findings

### Architecture
- **Feature folder:** `features/payroll/` with hooks, components, styles
- **Hook separation:** `usePayroll` (main) + `usePayrollDischarge` + `usePayrollMoney` - partial
- **Component decomposition:** Good - 8+ focused components
- **State management:** Hook-centric, URL-synced via saved views
- **Forms:** Modals via `PayrollModals` component (centralized)

### Code Quality Issues
1. ~~**God Hook `usePayroll`** - 150+ return values mixing~~ — **resolved (Dec 2026):** already split into 8 focused sub-hooks behind an unchanged facade (`usePayrollPeriod`, `usePayrollFilters`, `usePayrollData`, `usePayrollSelection`, `usePayrollAdvances`, `usePayrollMutations`, `usePayrollPrint`, `usePayrollSystemLinks`). The page's ~98-value destructure is the public contract, not the problem.

2. ~~**Page too large** (890 lines)~~ — **closed (Dec 2026):** 890 → 532. Extracted 5 inline sections into `features/payroll/components/` (barrel-exported, payroll convention = internal `useTranslation`): `PayrollSkeleton`, `EmployeeFilterBanner`, `PayrollQuickLinks`, `PayrollHeaderActions` (16 props, incl. the render-local `exportParams`), `PayrollAdvancesPanel` (ledger + `advanceAge`). Behaviour-preserving cut-paste; the URL-sync/hashchange effects, keyboard tab-nav, both ConfirmDialogs, and the `PayrollTable`/`PayrollModals`/`PayrollHero` call sites stay in the page. Tab bar (~40 lines) intentionally left (a11y-pinned by `payroll-a11y.spec.ts`).

3. **Duplicate confirm dialogs** - cancel, advance delete, bulk delete (archive)

4. **Magic strings** - `payroll.months.m${n}` translation keys (line 150)

5. **Virtualization missing** on main table (only in archive)

---

## 6. Backend Findings (Inferred)

### API Contracts
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/payroll/calculate` | POST | Recalculate month |
| `/payroll` | GET | Paginated records with filters |
| `/payroll/summary` | GET | Hero KPIs |
| `/payroll/insights` | GET | Analytics, advance aging |
| `/payroll/:id/pay` | POST | Record payment |
| `/payroll/bulk-pay` | POST | Bulk payment |
| `/payroll/advances` | GET/POST | List/create advances |
| `/payroll/advances/:id` | DELETE | Delete advance |
| `/payroll/discharge` | GET | Discharge sheets |
| `/payroll/expected-net` | GET | Expected net for employee |
| `/payroll/export/csv` | GET | CSV export |
| `/payroll/export/excel` | GET | Excel export |
| `/payroll/export/transfers` | GET | Bank transfer file |
| `/payroll/:id/pdf` | GET | Payslip PDF |
| `/payroll/period-locks` | GET | Compliance locks |

### Business Logic
- **Calculation:** Server-side, idempotent (recalculate safe)
- **Payment:** Individual + bulk, status transitions
- **Advances:** Deducted from net, aging computed server-side
- **Edits:** Owner direct, audit trail required
- **Locks:** Compliance period locks prevent modifications
- **Currency:** Multi-currency payroll with conversion

### Gaps to Verify
- [ ] Calculation idempotency (recalculate multiple times = same result)
- [x] Payment idempotency (double-click bulk pay) — PYR-003 CLOSED (`backend/app/core/payroll_idempotency.py`; `test_payroll_payment_idempotency.py`)
- [ ] Advance aging - server authoritative, client fallback only
- [x] Period lock enforcement on all mutations — PYR-004 CLOSED (`ensure_payroll_period_open` on discharge build/approve/pay; `test_payroll_discharge.py`)
- [x] Audit trail for all changes (who, when, what, why) — atomic before/after audit on `create_payroll`, `PUT /payroll/{id}` and payment replay (`payroll.py`)

---

## 7. Database Findings (Inferred)

### Likely Tables
```sql
payroll_records (
  id, employee_id, period_year, period_month,
  base_salary, allowances, deductions, gross, net_salary,
  status (calculated/paid/cancelled/audited),
  payment_method, payment_date, payment_ref,
  calculated_at, calculated_by, paid_at, paid_by,
  currency, exchange_rate, net_salary_base_currency
)

payroll_payments (
  id, payroll_record_id, amount, method, date, reference,
  created_by, created_at
)

payroll_advances (
  id, employee_id, amount, advance_date, description,
  deducted_from_payroll_id, status, created_by, created_at
)

payroll_discharge (
  id, period_year, period_month, employee_id,
  total_net_salary, status, approved_at, approved_by
)

payroll_period_locks (
  id, period_year, period_month, locked_at, locked_by, reason
)
```

### Indexing Needs
- `payroll_records (period_year, period_month, employee_id)` - primary query
- `payroll_records (status, period_year, period_month)` - for filters
- `payroll_advances (employee_id, status, advance_date)` - for aging
- `payroll_period_locks (period_year, period_month)` - for lock checks

---

## 8. Security Findings

### Verified (Frontend)
✅ Role-gated page (FINANCE_MGMT only)
✅ Period locks prevent delete (UI + server check on delete)
✅ Bulk pay guards paid records (UI disables, server should reject)
✅ Advance delete: paid check (line 355 - Arabic error message handling)
✅ Edit workflow: owner direct vs audit trail

### Needs Backend Verification (Critical)
| Risk | Scenario | Mitigation |
|------|----------|------------|
> **Dec 2026 verification:** double payment is prevented by atomic claim + unique cash reference and payment idempotency keys were added (PYR-003 CLOSED); period lock on all mutations including discharges was closed (PYR-004). See §14 for evidence — do not read these rows as open P0s.
| **P0: Payroll calculation manipulation** | API call with modified `base_salary`/`allowances` | Server recomputes from employee master data |
| **P0: Double payment** | Bulk pay submitted twice | Idempotency key on payment endpoints |
| **P0: Period lock bypass** | Direct API to pay cancelled record in locked period | Server re-checks lock on every mutation |
| **P1: Advance aging manipulation** | Client `age_days` trusted | Server computes age, client fallback only |
| **P1: Currency conversion** | Modified `exchange_rate` in payment | Server uses official rate at payment date |
| **P2: Payslip PDF** - PII exposure | Unauthorized access to `/payroll/:id/pdf` | Tokenized/signed URLs, role check |

### OWASP Mapping
- **A01: Broken Access Control** - Period locks, payment, calculation need server enforcement
- **A04: Insecure Design** - Calculation should be server-only, not client-influenced
- **A07: Identification Failures** - No MFA on payroll payment

---

## 9. ERP Logic Findings

### Business Process Alignment
✅ **Monthly cycle:** Calculate → Review → Pay → Discharge → Lock
✅ **Advance management:** Create → Age → Deduct → Delete (if not paid)
✅ **Multi-currency:** Base currency + display currency with conversion
✅ **Compliance locks:** Period locks for audit compliance
✅ **Discharge sheets:** Official monthly record
✅ **Bank transfer file:** Export for banking

### Gaps/Risks
| Issue | Business Impact |
|-------|-----------------|
| No overtime/bonus tracking | Separate from base salary? |
| No tax/social security breakdown | May be in financial rules |
| No leave/absence integration | Attendance separate |
| No loan management (beyond advances) | Longer-term deductions |
| No multi-salon payroll | Single entity assumed |

---

## 10. Redesign Level Assessment

**Current Level:** Level 2 (UX Redesign) → **Recommended: Level 2**

### Justification
- **God hook** and **large component** need architectural split
- **Virtualization** needed for scalability
- **Period-first UX** is excellent - keep
- **Below-fold tabs** pattern is good - keep
- **Visual refresh** to match design system

### Design A: Enterprise Professional
**Layout:**
- **Top bar:** Period picker (prominent) | Recalculate | Quick actions
- **Left rail (collapsible):** Employee filter tree | Advance aging summary | Period locks
- **Main:** Virtualized payroll table (density toggle) with inline pay/edit actions
- **Bottom drawer (replaces below-fold tabs):** Insights | Discharge | Staff | Advances
- **FAB:** New advance | Bulk pay (when selection)

**Key Changes:**
1. **Split-pane** - Persistent context (filters, locks, aging) on left
2. **Virtualized table** - 1000+ employees, 60fps
3. **Inline row actions** - Pay, edit, payslip, advance on hover
4. **Density + currency** controls in table toolbar
5. **Command palette** - All actions searchable

### Design B: Modern Premium
**Layout:**
- **Minimal header:** Period + Recalculate + Currency
- **KPI cards:** 4 metrics with sparklines
- **Table:** Card-based on mobile, dense table on desktop
- **Side sheets:** Pay modal, advance modal, edit modal
- **Tabs:** Insights/Discharge/Staff/Advances as top-level tabs (not below-fold)

**Comparison:**
| Criterion | Design A | Design B |
|-----------|----------|----------|
| Accountant efficiency | ★★★★★ | ★★★☆☆ |
| Data density | ★★★★★ | ★★★☆☆ |
| Mobile | ★★★☆☆ | ★★★★★ |
| Implementation | Medium | High |

**Recommendation:** **Design A** - Accountants process payroll monthly for 50-200+ employees. Density, keyboard speed, and persistent context (locks, aging, filters) are critical.

---

## 11. Features Proposal

| Feature | Value | Dependencies | Effort |
|---------|-------|--------------|--------|
| **Overtime/bonus tracking** | Separate from base salary | Schema, calculation engine | High |
| **Tax/SS breakdown** | Per-employee deduction detail | Financial rules integration | Medium |
| **Leave integration** | Auto-deduct from salary | Attendance module | High |
| **Loan management** | Multi-month deductions | Schema, amortization | Medium |
| **Payslip template editor** | Customizable PDF | PDF generator, UI | Medium |
| **Payroll comparison** | Month-over-month variance | Analytics, UI | Low |
| **Auto-calculate schedule** | Cron job for calculation | Backend scheduler | Medium |

---

## 12. Before / After

| Metric | Current | Target (Design A) |
|--------|---------|-------------------|
| Time to bulk pay 50 employees | ~30 sec | ~10 sec |
| Time to find advance >90 days | ~15 sec (filter) | ~3 sec (aging badge) |
| Time to verify period lock | Visual scan | Persistent left rail |
| JS bundle (page) | ~250 KB | ~180 KB (lazy tabs/drawer) |
| DOM nodes (table, 100 rows) | ~2000 | ~600 (virtualized) |
| Lighthouse Performance | ~72 | ~90 |

---

## 13. Scores /10

| Dimension | Score | Basis |
|-----------|-------|-------|
| UI | 7/10 | Functional, good hierarchy, but dense modals |
| UX | 8/10 | Period-first, below-fold tabs, bulk pay, aging, locks |
| Frontend | 5/10 | **God hook (150+ values), 890-line page, no virtualization** |
| Backend | ?/10 | Not audited |
| Database | ?/10 | Not audited |
| Security | 5/10 | Frontend gates; calculation, payment, locks need server enforcement |
| Performance | 6/10 | Server pagination; no virtualization, god hook re-renders |
| Maintainability | 4/10 | **God hook, huge page, tight coupling** |
| ERP Logic | 8/10 | Complete cycle, advances, discharge, locks, multi-currency |

---

## 14. Prioritized Findings

### Critical (P0)
1. **PYR-001:** God Hook `usePayroll` - 150+ return values, unmaintainable, performance killer — **resolved (Dec 2026):** `usePayroll` is already a thin facade over 8 focused sub-hooks (period/filters/data/selection/advances/mutations/print/systemLinks) with an unchanged return contract. The "150+ values" is the stable public API the page destructures, not monolithic logic; no further split warranted (reclassified like CBX-006/CBS-002).
2. **PYR-002:** Payroll calculation accepts client-influenced values — **narrow gap CLOSED (Dec 2026, test-first).** `PUT /payroll/{id}` manual adjustment of the five components is an **intentional feature** (explicit edit form `PayrollModals.tsx:149-279`, `usePayrollMutations.ts:234-246` omits `net_salary`; `payroll.py:1310-1334` re-derives `net_salary` from components — a net-only update that disagrees is rejected, while a component change silently overwrites a client `net_salary`; period/paid locks `:1269-1287`, atomic before/after audit `:1350-1372`; pinned by `test_payroll_management.py:188-216`). `/calculate` (`payroll.py:459-553`) remains the master-derived path and intentionally skips calculated/audited slips (`:497-499`). The **real narrow gaps** were: `POST /payroll` (was `:1159-1189`, now `:1159-1238`) did not derive/validate `net_salary`, wrote no atomic audit, and accepted spoofed identity snapshots; and `require_owner_manager_or_accountant` admitted accountants to direct figure writes. Both fixed: `create_payroll` now derives `net`, snapshots name/role from `Employee`, and writes `audit_log_atomic` in the same transaction as the insert/flush; POST and PUT use `require_manage_employees` (admin/owner/manager) while GET keeps read access. The residual accountant write holes on `/calculate`, `/periods/{y}/{m}/lock`, `/{id}/send-whatsapp`, discharge create/approve/cancel and salary-advance create/delete were **also aligned (Dec 2026, test-first)** to `require_manage_employees` per `deps.py:65-68`, with `canEditPayroll` gating frontend write controls (`backend/tests/test_payroll_accountant_readonly.py` + `frontend/src/test/payrollAccountantReadOnly.test.tsx`). 5 test-first cases in `backend/tests/test_payroll_manual_adjustment_governance.py` (4 red + 1 characterization guard, all 5 green); 76/76 payroll/discharge tests green.
3. **PYR-003:** No idempotency on payment endpoints — **CLOSED (Dec 2026, test-first).** Double-payment risk was FALSE (`_pay_record`, `payroll.py:1525-1628`, atomic status claim + unique live cash reference). Added optional `idempotency_key` to `/payroll/{id}/pay`, `/payroll/pay-bulk`, `/payroll/discharges/{id}/pay` via `backend/app/core/payroll_idempotency.py` (audit-row intent fingerprint + stored serialized response, no migration): same key+intent → 200 replay, different intent/cross-action → 409, keyless → unchanged 400 on double pay. Frontend key rotation in `usePayrollMutations.ts` / `usePayrollDischarge.ts` / `payrollService.ts`; 8 new tests in `backend/tests/test_payroll_payment_idempotency.py`.
4. **PYR-004:** Period lock not enforced server-side on all mutations — **CLOSED (Dec 2026):** the one real hole was `POST /payroll/discharges` and `.../{id}/approve` (`salary_discharge.py`), which wrote `payroll_records` without a lock check. `payroll_discharge_service.py` `build_discharge`/`approve_discharge` now call `payroll_service.ensure_payroll_period_open(db, year, month)` (ValueError → 400 via both endpoints). Test-first fix: `backend/tests/test_payroll_discharge.py::test_locked_payroll_period_blocks_discharge_build_and_approve` (red before fix: rebuild returned 201 → 400 after); 19/19 discharge + phase-0 correction tests green; 71/71 across all payroll/discharge tests green. All other payroll write paths already called the lock guard.

### High (P1)
5. **PYR-005:** Page component 890 lines - extract hero, table, tabs, modals — **CLOSED (Dec 2026):** hero/table/modals/insights/discharge/staff were already extracted components; this pass extracted the 5 remaining inline sections (skeleton, employee-filter banner, quick-links, header actions, advances ledger) into `features/payroll/components/` (barrel-exported). **890 → 532 lines (−40%).** Behaviour-preserving cut-paste verified by eslint + tsc + 35 payroll tests; tab bar left in place (a11y-pinned). No facade hook (data layer already split; a facade would be an untested abstraction with one consumer — Financial Reports/Settlement precedent).
6. **PYR-006:** No virtualization on main payroll table — **reclassified (Dec 2026): not worth doing.** The table is capped at 30 rows by project policy (`tablePagination.ts`: TABLE_MAX_ROWS = 30; `PAGE_SIZES = [10, 20, 25, 30]`), one page replaces the last, and below 1024px the default view is the card grid. Virtualization here would add measurement/print/RTL complexity to save a dozen off-screen rows. Revisit only if the page-size policy grows past ~100 or the table starts accumulating rows like the archive.
7. **PYR-007:** Advance aging - server authoritative needed, client fallback only
8. **PYR-008:** Currency conversion rate — **FALSE claim (Dec 2026 verification):** `PayrollRecord` has no `currency`/`exchange_rate` columns; stored payroll is EGP-only and no client rate reaches any accounting endpoint. `GET /payroll/exchange-rates` is display-only and already uses the official `open.er-api.com` rate with 6 h cache + policy fallback (`services/exchange_rates.py:64-102`).

### Medium (P2)
9. **PYR-009:** Inline CSS import
10. **PYR-010:** Duplicate confirm dialogs (cancel, advance delete)
11. **PYR-011:** Quick links hardcoded - make configurable
12. **PYR-012:** Magic translation keys for months

### Low (P3)
13. **PYR-013:** WhatsApp payslip - deep link handling?
14. **PYR-014:** Print optimization - virtualization disabled on print (good)

---

## 15. Implementation Impact

| Change | Files | Services | Tables | Contracts |
|--------|-------|----------|--------|-----------|
| Split god hook | `usePayroll.ts`, `Payroll.tsx`, 8+ components | - | - | - |
| Virtualize table | `PayrollTable.tsx`, new virtualized version | - | - | - |
| Extract components | `Payroll.tsx` → `PayrollHero`, `PayrollTable`, `PayrollTabs`, `PayrollModals` | - | - | - |
| Server calc enforcement | API routes | payrollService | payroll_records | POST /calculate |
| Idempotency keys | API routes, `usePayroll` | payrollService | payroll_payments (add key) | POST /pay, /bulk-pay |
| Server lock check | API routes | payrollService | payroll_period_locks | All mutations |
| Server aging | API routes | payrollService | payroll_advances | GET /insights |

---

## 16. Tests & Rollback

### Acceptance Tests
- [ ] Recalculate: idempotent, same result, server recomputes from master
- [x] Bulk pay: idempotent key prevents double payment (`test_payroll_payment_idempotency.py`)
- [x] Period lock: 400 on discharge build/approve/pay and pay/edit/delete in locked period (`ensure_payroll_period_open` uses 400, not 403)
- [ ] Advance aging: server buckets match UI, client fallback only for old data
- [ ] Currency: payment uses server official rate, not client value
- [ ] Virtualized table: 200 employees, 60fps scroll, print renders all
- [ ] Below-fold tabs: keyboard nav (arrows, Home/End), RTL mirrored
- [ ] Edit audit: owner direct, non-owner creates request with reason

### Rollback
1. Feature flag `PAYROLL_V2`
2. Old `usePayroll` preserved as `usePayrollLegacy`
3. DB: additive columns (idempotency_key)
4. API versioning for new validation

---

## 17. Approval Required

**Decisions needed:**
1. ✅ **Design A (Enterprise)** recommended - confirm?
2. ✅ **Split god hook** - mandatory (architecture)
3. ✅ **Virtualize table** - mandatory (performance)
4. ❓ **Overtime/bonus** tracking in scope?
5. ❓ **Tax/SS breakdown** - separate or in financial rules?
6. ❓ **Payslip template editor** needed?
7. ❓ **Auto-calculate scheduler** (cron) in scope?

---

**Status:** AUDIT COMPLETE - AWAITING APPROVAL FOR REDESIGN