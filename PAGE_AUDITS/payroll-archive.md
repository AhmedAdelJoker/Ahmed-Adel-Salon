# PAGE AUDIT: Payroll Archive (`/owner/payroll/archive`)

## 1. Page Identity
- **Name:** Payroll Archive / أرشيف الرواتب
- **Path:** `/owner/payroll/archive`
- **Component:** `frontend/src/pages/owner/PayrollArchive.tsx` (1112+ lines)
- **Route Registry:** Line 950-955, roles: `ROLES.FINANCE_MGMT` (OWNER, ADMIN, ACCOUNTANT, MANAGER)
- **Function:** Historical payroll records with advanced filtering, bulk actions, export builder
- **Primary Users:** Owners, Admins, Accountants, Managers
- **Key Files:**
  - Page: `frontend/src/pages/owner/PayrollArchive.tsx` (1112+ lines)
  - Hook: `frontend/src/features/payroll/hooks/usePayrollArchiveFilters.ts`
  - Components: `frontend/src/features/payroll/components/*` (PayrollExportBuilder, PayrollStatusBadge, PayrollCurrencyControl, PayrollDensityControl)
  - Services: `payrollService`, `exportService`, `apiAdapter`
  - Types: Inferred from component

---

## 2. Dependency Map

```
PayrollArchivePage
├── Components (features/payroll)
│   ├── PayrollExportBuilder (advanced export with column selection)
│   ├── PayrollStatusBadge (status chip)
│   ├── PayrollCurrencyControl (currency selector)
│   ├── PayrollDensityControl (row density)
│   └── KpiCard (metric cards - local component)
├── Shared UI
│   ├── ReportShell, TableCard, MetricCard, PremiumCard, SkeletonCard
│   ├── ConfirmDialog, Button, Select, Input, Dialog, Table
│   └── Money (formatted currency)
├── Hooks & State
│   ├── usePayrollArchiveFilters (URL-synced filters)
│   ├── useInfiniteQuery (TanStack Query - keyset pagination)
│   ├── useQuery (period locks)
│   ├── useMutation (delete, bulk delete)
│   ├── Local: sort, selection, detail modal, virtualizer, printing
│   └── URL-synced: filters (year range, month, status, search, limit), sort
├── API/Services
│   ├── payrollService.archive (keyset pagination, server sort, aggregates)
│   ├── payrollService.remove (single delete)
│   ├── payrollService.bulkDeleteArchive (bulk delete)
│   ├── payrollService.periodLocks (compliance)
│   └── exportService (CSV, Excel, PDF)
├── Business Rules
│   ├── Keyset pagination (cursor-based, not offset)
│   ├── Server-side sort + filter (accumulated windows globally sorted)
│   ├── Whole-filter aggregates (KPIs from server, not page-local)
│   ├── Period locks (compliance) - badge + delete gating
│   ├── Bulk delete - owner only, excludes paid records
│   ├── Export builder - filter-only params (no pagination)
│   ├── Virtualization - @tanstack/react-virtual for >150 rows
│   └── Print optimization - disables virtualization
├── Database Tables (inferred)
│   ├── payroll_records (historical, with snapshots)
│   ├── payroll_period_locks (compliance)
│   └── employees (for snapshots)
├── Permissions
│   - Full access: OWNER, ADMIN, ACCOUNTANT, MANAGER
│   - Bulk delete: OWNER only
│   - Delete paid: Blocked (server + UI)
│   - Delete locked: Blocked (server + UI)
└── Tests
    └── frontend/src/test/payrollArchiveUrlState.test.ts (CORRECTION: test exists)
```

---

## 3. Current State (AS-IS)

### Layout Structure
- **Shell:** `ReportShell` with header actions (Export Builder, Print, Back to Payroll)
- **KPI Strip (4 cards):** Total Net, Paid Count + Amount, Average Net, Record Count (+ Cancelled)
- **Status Breakdown** - Clickable chips (Paid, Cancelled, Calculated, Audited) with counts
- **Filter Panel** (`PremiumCard`): Year range (quick current/all), Month, Status, Page size, Search
- **Bulk Actions Bar** (when selection) - Export selected, Bulk delete (owner), Clear selection
- **Table / Cards:**
  - **Desktop:** Virtualized table (@tanstack/react-virtual) with sticky header, checkbox selection, sortable columns
  - **Mobile:** Virtualized cards with same data
- **Row Actions:** View details, PDF payslip, Delete (owner, not paid/locked)
- **Detail Dialog:** Full payslip view (not fully shown in truncation)
- **Export Builder Dialog:** Column selection, format, filter preview
- **Confirm Dialogs:** Single delete, Bulk delete

### Key Features
1. **Keyset pagination** - Cursor-based, no offset drift, globally sorted
2. **Server aggregates** - KPIs from whole filtered set (not page-local)
3. **Accumulated windows** - `useInfiniteQuery` with `keepPreviousData`
4. **Virtualization** - >150 rows → @tanstack/react-virtual (desktop + mobile)
5. **Print-aware** - Disables virtualization on print media query
6. **Period locks** - Compliance badges + delete prevention
7. **Bulk actions** - Selection → export/delete, paid-record guard
8. **Export builder** - Advanced column/format selection
9. **Year options dynamic** - From data + current year (not hardcoded)
10. **Multi-currency** - `usePayrollMoney` hook for conversion
11. **Arabic error handling** - Line 355: checks for "مدفوع" in error message

---

## 4. UI/UX Findings

### Strengths
✅ **Keyset pagination** - Correct for large datasets, no offset issues
✅ **Server aggregates** - KPIs never show page-local subtotals as total
✅ **Virtualization** - @tanstack/react-virtual for 60fps large lists
✅ **Print optimization** - Media query disables virtualization for full render
✅ **Period locks** - Visual badge + mutation gating (UI + server)
✅ **Bulk delete guards** - Paid records excluded, locked periods blocked
✅ **Export builder** - Advanced column/format selection
✅ **Dynamic year options** - From data, not hardcoded
✅ **Arabic error handling** - Server returns Arabic, UI handles it
✅ **Accumulated windows** - `keepPreviousData` prevents flicker
✅ **Responsive** - Table (desktop) + Cards (mobile) both virtualized

### Issues & Gaps
| Issue | Severity | Evidence |
|-------|----------|----------|
| **Huge page component** (1112+ lines) | Critical | Single component does everything |
| **Inline KpiCard component** - Defined in page (lines 483-515) | Medium | Should be shared |
| **Inline SortableTh component** - Not shown but used (lines 814-844) | Medium | Should be shared |
| **Inline Field component** - Used in filters (lines 609-699) | Medium | Should be shared |
| **Detail dialog truncated** - Not fully visible in read | Info | Lines 1113+ not read |
| **Virtualization threshold** - 150 rows hardcoded (line 122) | Low | Could be configurable |
| **SortableTh** - Not imported, likely inline | Medium | Lines 814-844 |

---

## 5. Frontend Findings

### Architecture
- **Feature hooks:** `usePayrollArchiveFilters` (URL-synced filters) - good
- **TanStack Query** - `useInfiniteQuery` with keyset pagination - **excellent**
- **Virtualization** - @tanstack/react-virtual - **correctly implemented**
- **Mutations** - `useMutation` for delete/bulk delete with cache invalidation
- **Component decomposition** - Partial (some inline, some shared)

### Code Quality Issues
1. **Page too large** (1112+ lines) - **Must extract:** KPI strip, Filter panel, Table/Card views, Bulk bar, Dialogs
2. **Inline components** - `KpiCard`, `SortableTh`, `Field` defined in page
3. **Duplicate confirm dialogs** - Single delete + Bulk delete (could unify)
4. **Magic number** - `VIRTUALIZE_THRESHOLD = 150` (line 122)
5. **Truncated read** - Detail dialog code not fully visible

---

## 6. Backend Findings (Inferred)

### API Contracts
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/payroll/archive` | GET | Keyset pagination: `cursor`, `limit`, `sort`, filters |
| `/payroll/archive/:id` | DELETE | Single delete (blocks paid/locked) |
| `/payroll/archive/bulk-delete` | POST | Bulk delete (owner only, blocks paid/locked) |
| `/payroll/period-locks` | GET | Compliance locks |
| `/exports/payroll/*` | GET | CSV, Excel, PDF, Transfers |

### Business Logic
- **Keyset pagination** - Cursor replaces offset, stable sort
- **Server aggregates** - `filtered_net_total`, `filtered_paid_total`, etc. in response
- **Sort fields:** `period`, `net_salary`, `employee_name_snapshot`, `status`
- **Lock enforcement** - Server rejects delete on locked period
- **Paid protection** - Server rejects delete on paid status (Arabic error)

### Gaps to Verify
- [ ] Keyset cursor stability across filter changes
- [ ] Aggregate accuracy - whole filter vs accumulated
- [ ] Bulk delete transactionality (all-or-nothing)
- [ ] Export builder - server respects column selection

---

## 7. Database Findings (Inferred)

### Likely Tables
```sql
payroll_records (
  id, employee_id, period_year, period_month,
  base_salary, allowances, deductions, gross, net_salary,
  status, payment_method, payment_date, payment_ref,
  employee_name_snapshot, role_snapshot,
  currency, exchange_rate, net_salary_base_currency,
  created_at, updated_at
)

payroll_period_locks (
  id, period_year, period_month, locked_at, locked_by, reason
)
```

### Indexing Needs
- `payroll_records (period_year, period_month, status)` - for archive query
- `payroll_records (employee_id, period_year, period_month)` - for employee drill
- `payroll_period_locks (period_year, period_month)` - unique

---

## 8. Security Findings

### Verified (Frontend)
✅ Role-gated page (FINANCE_MGMT)
✅ Bulk delete: Owner only (UI + server)
✅ Delete paid: Blocked (UI + server checks Arabic error)
✅ Delete locked: Blocked (UI + server)
✅ Period locks: Visual + mutation gating

### Needs Backend Verification
| Risk | Scenario | Mitigation |
|------|----------|------------|
| **P1: Bulk delete partial failure** | Some IDs fail, others succeed | Transaction or compensating logic |
| **P1: Export builder column injection** | Malicious column list | Server validates columns |
| **P1: Keyset cursor manipulation** | Cursor from different filter | Server validates cursor belongs to filter |

---

## 9. ERP Logic Findings

### Alignment
✅ **Historical record** - Immutable snapshot (employee_name_snapshot, role_snapshot)
✅ **Compliance locks** - Period-level protection
✅ **Audit trail** - Status transitions preserved
✅ **Multi-currency** - Base currency + display conversion
✅ **Export compliance** - Filter-only params (no pagination leak)

### Gaps
| Issue | Impact |
|-------|--------|
| No payslip re-generation from archive | If template changes |
| No archive-only fields | e.g., adjustment notes |

---

## 10. Redesign Level Assessment

**Current Level:** Level 1 (Visual Refresh) → **Recommended: Level 1**

### Justification
- **Architecture excellent** - Keyset pagination, server aggregates, virtualization, print-aware
- **UX mature** - Bulk actions, export builder, locks, dynamic years
- **Needs:** Component extraction (1112 lines), shared inline components

### Design A: Enterprise Professional (Keep + Extract)
**Layout:** Keep current - it's purpose-built for payroll audit
**Changes:**
1. **Extract components** - KPI strip, Filter panel, Table view, Card view, Bulk bar, Dialogs
2. **Shared components** - `KpiCard`, `SortableTh`, `Field` → shared UI
3. **Virtualization config** - Make threshold configurable
4. **Export builder** - Already good, keep

### Design B: Modern Premium
**Layout:**
- **Collapsible filter sidebar** - Persistent on desktop
- **Unified table/cards** - Single responsive component
- **Command palette** - Quick actions (export, delete, view)

**Comparison:**
| Criterion | Design A | Design B |
|-----------|----------|----------|
| Auditor workflow | ★★★★★ | ★★★☆☆ |
| Data density | ★★★★★ | ★★★☆☆ |
| Implementation | Low (extract) | High |

**Recommendation:** **Design A** - Payroll archive is for compliance/audit. Current density, server aggregates, and virtualization are correct. Just extract components.

---

## 11. Features Proposal

| Feature | Value | Dependencies | Effort |
|---------|-------|--------------|--------|
| **Payslip re-generation** | Current template on historical data | PDF engine, template versioning | Medium |
| **Archive adjustments** | Correction notes on historical records | Schema, audit trail | Medium |
| **Scheduled exports** | Automated compliance delivery | Backend scheduler | Medium |
| **Variance highlighting** | Month-over-month net changes | Analytics, UI | Low |

---

## 12. Before / After

| Metric | Current | Target |
|--------|---------|--------|
| Page lines | 1112+ | ~300 (extracted) |
| Inline components | 3+ | 0 (shared) |
| Virtualization threshold | Hardcoded 150 | Configurable |
| Shared UI components | Partial | Complete |

---

## 13. Scores /10

| Dimension | Score | Basis |
|-----------|-------|-------|
| UI | 8/10 | Clean, dense, good visual hierarchy |
| UX | 9/10 | Keyset pagination, server aggregates, virtualization, locks, bulk actions, export builder |
| Frontend | 7/10 | **1112-line page, inline components**; otherwise excellent patterns |
| Backend | ?/10 | Not audited |
| Database | ?/10 | Not audited |
| Security | 8/10 | Role gates, paid/lock guards, bulk delete owner-only |
| Performance | 9/10 | Keyset pagination, virtualization, accumulated windows, print-aware |
| Maintainability | 5/10 | **1112 lines, inline components** |
| ERP Logic | 9/10 | Snapshots, locks, compliance, multi-currency, audit-ready exports |

---

## 14. Prioritized Findings

### Critical (P0)
1. **PYA-001:** Page component 1112+ lines - **Must extract** into focused components

### High (P1)
2. **PYA-002:** Inline `KpiCard`, `SortableTh`, `Field` components - move to shared UI
3. **PYA-003:** Detail dialog code not fully visible - complete audit needed

### Medium (P2)
4. **PYA-004:** `VIRTUALIZE_THRESHOLD` hardcoded - make configurable
5. **PYA-005:** Duplicate confirm dialogs (single + bulk delete) - unify
6. **PYA-006:** Bulk delete transactionality - verify server all-or-nothing

### Low (P3)
7. **PYA-007:** Export builder column validation - server-side
8. **PYA-008:** Payslip re-generation from archive - feature request

---

## 15. Implementation Impact

| Change | Files | Services | Tables | Contracts |
|--------|-------|----------|--------|-----------|
| Extract components | `PayrollArchive.tsx`, new components in `features/payroll/components/archive/` | - | - | - |
| Shared UI components | `KpiCard`, `SortableTh`, `Field` → `components/shared/` | - | - | - |
| Configurable threshold | `PayrollArchive.tsx`, constant | - | - | - |
| Unified confirm dialog | `PayrollArchive.tsx`, shared `ConfirmDialog` variant | - | - | - |
| Bulk delete transaction | API route | payrollService | payroll_records | POST /bulk-delete |

---

## 16. Tests & Rollback

### Acceptance Tests
- [ ] Keyset pagination: Filter change → cursor resets, aggregates update
- [ ] Server aggregates: KPIs match whole filtered set, not page
- [ ] Virtualization: 500 rows → 60fps scroll, print renders all
- [ ] Period locks: Delete → 403 for locked period, badge shows
- [ ] Paid protection: Delete paid → 403, UI disables
- [ ] Bulk delete: Owner only, paid excluded, locked excluded
- [ ] Export builder: Columns respected, filters applied, no pagination
- [ ] Dynamic years: From data + current year, no hardcoded
- [ ] Arabic errors: "مدفوع" → "لا يمكن رفض راتب مدفوع"

### Rollback
1. Feature flag `PAYROLL_ARCHIVE_V2`
2. Old component preserved
3. No DB changes (keyset pagination already in API)
4. API versioning for any new endpoints

---

## 17. Approval Required

**Decisions needed:**
1. ✅ **Design A (Keep + Extract)** recommended - confirm?
2. ✅ **Component extraction** - mandatory (1112 lines)
3. ✅ **Shared UI components** - mandatory (KpiCard, SortableTh, Field)
4. ❓ **Payslip re-generation** in scope?
5. ❓ **Archive adjustments** in scope?
6. ❓ **Scheduled exports** in scope?

---

**Status:** AUDIT COMPLETE - AWAITING APPROVAL FOR COMPONENT EXTRACTION