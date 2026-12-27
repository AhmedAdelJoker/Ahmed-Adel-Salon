# PAGE AUDIT: Expenses Archive (`/expenses/archive`)

## 1. Page Identity
- **Name:** Expenses Archive / أرشيف المصروفات
- **Path:** `/expenses/archive` (also `/owner/expenses/archive` redirects here)
- **Component:** `frontend/src/pages/owner/ExpensesArchive.tsx` (207 lines)
- **Route Registry:** Line 914-919, roles: `MANAGEMENT + CASHIER + ACCOUNTANT`
- **Function:** Read-only settled expense ledger (approved only), monthly grid + detail ledger
- **Primary Users:** Managers, Cashiers, Accountants, Owners, Admins
- **Key Files:**
  - Page: `frontend/src/pages/owner/ExpensesArchive.tsx`
  - Hook: `frontend/src/features/expenses/hooks/useExpensesArchive.ts`
  - Components: `frontend/src/features/expenses/components/archive/*` (ArchiveMonthGrid, ArchiveFilters, ArchiveKpiStrip, ArchiveLedger, LockedMonthsStrip)
  - Shared: `ExpenseDetailsPanel` (from main expenses)

---

## 2. Dependency Map

```
ExpensesArchivePage
├── Components (features/expenses/archive)
│   ├── ArchiveMonthGrid (year grid, month cards, click to select)
│   ├── ArchiveFilters (search, category, method, creator, date range, sort)
│   ├── ArchiveKpiStrip (total, count, average, page count)
│   ├── ArchiveLedger (table with pagination, sort, view action)
│   └── LockedMonthsStrip (visual indicator of locked months)
├── Shared Components
│   ├── ExpenseDetailsPanel (view-only, from main expenses)
│   ├── PageHeader, Tabs, Button, Badge, Dialog, DialogContent
│   └── PremiumCard (implied)
├── Hooks & State
│   ├── useExpensesArchive (main hook - all state + actions)
│   └── Local: none (all in hook)
├── API/Services
│   ├── Expenses archive API (list, export, detail)
│   └── Locked months API (for LockedMonthsStrip)
├── Business Rules
│   ├── Read-only (approved expenses only)
│   ├── Monthly locking (visual + filter)
│   ├── Server-side pagination, filtering, sorting
│   └── Export respects all filters
├── Database Tables (inferred)
│   ├── expenses (status = approved)
│   ├── expense_month_locks (period locks)
│   └── users, categories
├── Permissions
│   - Read-only for all allowed roles
│   - No edit/delete/actions
└── Tests
    └── frontend/src/test/expensesArchivePage.test.tsx, expensesArchiveFilters.test.ts (CORRECTION: tests exist)
```

---

## 3. Current State (AS-IS)

### Layout Structure
- **Header:** PageHeader with Export CSV, Export Excel, Print, Back to Expenses
- **Tabs:** Months | Details (Ledger)
- **Months Tab:** `ArchiveMonthGrid` - Year selector, month cards with totals, click → Details tab filtered to month
- **Details Tab:**
  - `ArchiveKpiStrip` - Total amount, count, average, page count
  - `ArchiveFilters` - Full filter bar (search, category, method, creator, date, sort)
  - `LockedMonthsStrip` - Visual locked month indicators
  - `ArchiveLedger` - Paginated table with sort, view detail
- **Detail Dialog:** `ExpenseDetailsPanel` (read-only, from main expenses)

### Key Features
1. **Two-view paradigm** - Month grid for overview, ledger for detail
2. **Read-only** - Explicit badge "للقراءة فقط" (line 122)
3. **Monthly navigation** - Year grid → month cards → filtered ledger
4. **Full filter parity** - Same filters as main expenses (search, category, method, creator, date, sort)
5. **Locked months** - Visual strip showing locked periods
6. **Export** - CSV/Excel with current filters
7. **Print** - Browser print
8. **Server pagination** - 20/page, sort, filter

---

## 4. UI/UX Findings

### Strengths
✅ **Clear separation** - Month grid (exploratory) vs Ledger (analytical)
✅ **Read-only clarity** - Explicit badge, no edit actions
✅ **Month grid** - Visual year/month navigation with totals
✅ **Filter parity** - Same filters as main page
✅ **Locked months strip** - Clear compliance indicator
✅ **Reuses detail panel** - Consistent with main expenses
✅ **Export respects filters** - Not just visible page
✅ **Minimal page code** (207 lines) - Hook + composition

### Issues & Gaps
| Issue | Severity | Evidence |
|-------|----------|----------|
| **No virtualization** - Ledger renders all rows | Low | Typically small (approved only) |
| **Month grid** - `ArchiveMonthGrid` not audited | Info | Imported component |
| **Locked months** - `LockedMonthsStrip` not audited | Info | Imported component |
| **ArchiveFilters** - Component not audited | Info | Imported component |
| **No saved views** - Unlike main expenses | Medium | Main has saved views, archive doesn't |
| **No analytics tab** - Main has analytics/recurring | Low | Archive is read-only ledger |
| **URL sync** - Hook manages but not visible in page | Good | `useExpensesArchive` handles |

---

## 5. Frontend Findings

### Architecture
- **Thin page** (207 lines) - Composes hook + components - **excellent**
- **Hook-centric** - `useExpensesArchive` owns all state/actions
- **Component reuse** - `ExpenseDetailsPanel` from main expenses
- **Feature folder:** `features/expenses/components/archive/`

### Code Quality
- Clean separation
- No god hook in page (hook is separate)
- Tab state in hook (not URL - could be improved)

---

## 6. Backend Findings (Inferred)

### API Contracts
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/expenses/archive` | GET | Paginated approved expenses with filters |
| `/expenses/archive/months` | GET | Monthly totals for grid |
| `/expenses/archive/export` | GET | CSV/Excel export |
| `/expenses/archive/locked-months` | GET | Locked period indicators |

### Business Logic
- **Approved only** - Status filter hardcoded to approved
- **Monthly aggregates** - Pre-computed for grid
- **Locks** - Visual only (read-only page)

---

## 7. Database Findings (Inferred)
- Same as main expenses, filtered to `status = 'approved'`
- `expense_month_locks` for locked months strip

---

## 8. Security Findings

### Verified
✅ Read-only - No mutations
✅ Role-gated (same as main expenses)
✅ No sensitive actions

### Low Risk
- Export data leakage - Same as main expenses

---

## 9. ERP Logic Findings

### Alignment
✅ **Settled money ledger** - Approved expenses only
✅ **Monthly view** - Matches accounting periods
✅ **Lock awareness** - Visual compliance
✅ **Audit ready** - Export + print

### Gaps
| Issue | Impact |
|-------|--------|
| No cross-reference to cashbox settlement | Settlement shows expense movements |
| No expense-project allocation in archive | If added to main |

---

## 10. Redesign Level Assessment

**Current Level:** Level 1 (Visual Refresh) → **Recommended: Level 1**

### Justification
- **Page is thin** (207 lines) - well composed
- **Hook does heavy lifting** - appropriate
- **UX complete** - Month grid + Ledger + Filters + Export
- **Needs:** Visual consistency, saved views parity, component audits

### Design A: Enterprise Professional (Keep + Enhance)
**Layout:** Keep current two-tab structure
**Enhancements:**
1. **Saved views** - Add to match main expenses
2. **Virtualized ledger** - For large approved datasets
3. **Month grid improvements** - Sparklines, variance badges
4. **Cross-links** - "View in Cashbox Settlement" for expense date

### Design B: Modern Premium
**Layout:**
- **Single view** - Month cards expand inline to show ledger
- **Side drawer** - Filters (replaces top bar)
- **Floating export** - Quick export button

**Comparison:**
| Criterion | Design A | Design B |
|-----------|----------|----------|
| Accountant workflow | ★★★★★ | ★★★☆☆ |
| Data density | ★★★★★ | ★★★☆☆ |
| Implementation | Low | Medium |

**Recommendation:** **Design A** - Archive is for auditing/review. Two-tab exploratory→analytical flow works. Add saved views, keep density.

---

## 11. Features Proposal

| Feature | Value | Dependencies | Effort |
|---------|-------|--------------|--------|
| **Saved views** | Match main expenses parity | Hook + UI | Low |
| **Cross-link to settlement** | Expense date → settlement day | URL pattern | Low |
| **Variance vs budget** | Show budget variance in month grid | Budget data | Medium |
| **Annual summary** | Year totals in grid | Aggregation | Low |

---

## 12. Before / After

| Metric | Current | Target |
|--------|---------|--------|
| Saved views | ❌ | ✅ |
| Month grid density | Basic | Sparklines + variance |
| Cross-references | None | Settlement link |

---

## 13. Scores /10

| Dimension | Score | Basis |
|-----------|-------|-------|
| UI | 8/10 | Clean, consistent, read-only clear |
| UX | 8/10 | Month grid → ledger flow, filters, locked months |
| Frontend | 9/10 | Thin page, hook-centric, component reuse |
| Backend | ?/10 | Not audited |
| Database | ?/10 | Not audited |
| Security | 9/10 | Read-only, no mutations, role-gated |
| Performance | 8/10 | Server pagination, small dataset |
| Maintainability | 9/10 | 207 lines, clear separation |
| ERP Logic | 8/10 | Approved-only, monthly, lock-aware |

---

## 14. Prioritized Findings

### Medium (P2)
1. **EXA-001:** Add saved views (parity with main expenses)
2. **EXA-002:** Audit `ArchiveMonthGrid`, `ArchiveFilters`, `ArchiveLedger`, `LockedMonthsStrip` components
3. **EXA-003:** Cross-link to cashbox settlement for expense date

### Low (P3)
4. **EXA-004:** Virtualization for ledger (future-proof)
5. **EXA-005:** Budget variance in month grid

---

## 15. Implementation Impact

| Change | Files | Services | Tables | Contracts |
|--------|-------|----------|--------|-----------|
| Saved views | `useExpensesArchive.ts`, `ExpensesArchive.tsx` | expensesService | - | GET /archive (add view params) |
| Cross-link settlement | `ArchiveLedger.tsx`, `ExpenseDetailsPanel` | - | - | URL pattern |
| Component audits | 4 component files | - | - | - |

---

## 16. Tests & Rollback

### Acceptance Tests
- [ ] Month grid: Click month → Details tab filtered to month
- [ ] Filters: All main expense filters work identically
- [ ] Export: CSV/Excel respects all filters
- [ ] Locked months: Strip shows correct locked periods
- [ ] Read-only: No edit/delete actions anywhere
- [ ] Detail dialog: Shows same data as main expenses

### Rollback
1. Feature flag `EXPENSES_ARCHIVE_V2`
2. Old hook preserved
3. No DB changes

---

## 17. Approval Required

**Decisions needed:**
1. ✅ **Design A (Keep + Enhance)** recommended - confirm?
2. ✅ **Saved views parity** - recommended
3. ❓ **Cross-link to settlement** in scope?
4. ❓ **Budget variance in month grid** in scope?
5. ❓ **Component audits** - separate task or included?

---

**Status:** AUDIT COMPLETE - AWAITING APPROVAL FOR ENHANCEMENTS