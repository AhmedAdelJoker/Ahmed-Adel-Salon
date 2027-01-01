# PAGE AUDIT: Expenses (`/expenses`)

> **✅ BACKEND VERIFICATION UPDATE (Dec 2026 — read-only source audit):**
> The monthly lock **is enforced server-side** on every write path (`ensure_month_open` in
> `expenses/ledger.py:186,506,761,783` (line 371 is a different `_month_is_approved` gate), `expense_edit_requests.py:159,265-266`, and
> `services/expense_recurring.py:221-232` for both scheduler and manual generation with
> `on_locked="raise"`). The earlier "recurring bypasses the lock" note (and the fix location
> before `expense_recurring.py:136`) was **FALSE** and is retracted. Edit-request decisions enforce
> role + maker-checker + two-stage manager→owner separation (`expense_edit_requests.py:239-249`);
> bulk decisions require `require_owner_or_admin` (`ledger.py:297`); invoice upload validates
> extension/size/magic bytes (`ledger.py:557-571`, `core/upload_security.py:154-220`). Create
> sends `idempotency_key` and the backend enforces it (`ledger.py:150-174`), fingerprint-bound against payload mismatch. `PUT /expenses/{id}`
> now also enforces `idempotency_key` via the atomic `expense_owner_updated` audit row
> (`ledger.py:732-766,803-824,857-874`) with no DB migration, and `useExpenseForm.ts` sends a
> stable per-edit key; 5 new tests (`test_expense_update_idempotency.py`) + legacy PUT tests green.

## 1. Page Identity
- **Name:** Expenses (المصروفات)
- **Path:** `/expenses`
- **Component:** `frontend/src/pages/owner/Expenses.tsx`
- **Route Registry:** Line 636-650, roles: `ROLES.FRONT_DESK_ACC` (CASHIER, MANAGER, OWNER, ADMIN, ACCOUNTANT)
- **Function:** تسجيل ومراجعة المصروفات (Expense recording & review)
- **Primary Users:** Cashiers, Managers, Owners, Admins, Accountants
- **Key Files:**
  - Page: `frontend/src/pages/owner/Expenses.tsx` (760 lines)
  - Hook: `frontend/src/features/expenses/hooks/useExpensesData.ts`
  - Components: `frontend/src/features/expenses/components/*`
  - Types: `frontend/src/types/expenses.ts`
  - Service: `frontend/src/services/api.ts` (expense endpoints)

---

## 2. Dependency Map

```
ExpensesPage
├── Components (features/expenses)
│   ├── ExpensesPageHeader
│   ├── ExpensesSummaryCards
│   ├── ExpensesToolbar
│   ├── ExpenseLedger
│   ├── ExpenseFormSections
│   ├── ExpenseDetailsPanel
│   ├── ExpenseApprovalsPanel
│   ├── ExpenseExportDialog
│   ├── ExpenseBudgetsPanel
│   ├── RecurringExpensesPanel
│   └── ExpensesAnalytics
├── Shared UI
│   ├── PremiumCard, Tabs, Dialog, Button, Badge, Pagination
│   ├── ConfirmDialog, EmptyState
│   └── PageShell (via erp-page-container)
├── Hooks & State
│   ├── useExpensesData (central hook - 100+ returned values)
│   ├── useTranslation, useAuth, useNavigate, useSearchParams
│   └── Local state: rejectId, bulkConfirm, exporting, exportOpen
├── API/Services
│   ├── api.ts (expense CRUD, approve/reject, bulk, export, analytics)
│   └── cashboxService (indirect via settlement links)
├── Business Rules
│   ├── Role-based permissions (edit, review, export, owner-direct-edit)
│   ├── Monthly lock (lockedMonths)
│   ├── Edit request workflow (owner direct vs request)
│   ├── Recurring expenses
│   └── Budget management
├── Database Tables (inferred)
│   ├── expenses (core)
│   ├── expense_categories
│   ├── expense_edit_requests
│   ├── expense_budgets
│   ├── recurring_expenses
│   └── users (creators)
├── Permissions
│   - canEditExpense: OWNER, ADMIN, MANAGER, ACCOUNTANT, CASHIER
│   - canReviewEdits: OWNER, ADMIN, MANAGER
│   - canExport: OWNER, ADMIN, MANAGER, ACCOUNTANT
│   - isOwner: OWNER, ADMIN (direct edit vs request)
└── Tests
    ├── frontend/test-results-auth/financial.json (indirect)
    └── frontend/src/test/expensesArchivePage.test.tsx, expensesArchiveFilters.test.ts, financialRegressions.test.tsx (CORRECTION: tests exist)
```

---

## 3. Current State (AS-IS)

### Layout Structure
- **Header:** `ExpensesPageHeader` with date range, add/export/print/archive/refresh actions
- **KPI Strip:** `ExpensesSummaryCards` with summary metrics + "Review Pending" CTA
- **Tab Bar:** 4 tabs (Ledger, Approvals*, Analytics, Recurring*) - *role-gated
- **Ledger Tab:** Toolbar (filters, search, sort, saved views) → Table (`ExpenseLedger`) → Pagination
- **Approvals Tab:** `ExpenseApprovalsPanel` - edit requests + monthly lock management
- **Analytics Tab:** `ExpensesAnalytics` + `ExpenseBudgetsPanel`
- **Recurring Tab:** `RecurringExpensesPanel`
- **Modals:** Add/Edit expense (sectioned form), View detail, Export dialog, Bulk confirm, Single reject confirm

### Key Features
1. **Multi-tab architecture** with URL-synced tab state (`?tab=`)
2. **Advanced filtering:** search, category, payment method, status, creator, date range, quick ranges
3. **Bulk operations:** multi-select with approve/reject (owner only)
4. **Edit workflow:** Owner direct edit vs request-for-approval for others
5. **Monthly locking:** approve/reopen months
6. **Recurring expenses:** separate management panel
7. **Analytics:** category/payment breakdown, period trends, budgets
8. **Export:** CSV with column selection
9. **Saved views:** filter/tab state persistence
10. **Invoice upload:** attachment support

### Data Flow
- `useExpensesData` hook owns ALL state (100+ values returned)
- Server-side pagination, filtering, sorting
- Optimistic updates for approve/reject
- Real-time-ready (socket context available but not used here)

---

## 4. UI/UX Findings

### Strengths
✅ **Information density appropriate** for ERP daily use - tabular ledger, compact cards
✅ **URL-synced state** - tabs, filters, pagination survive refresh/share
✅ **Role-aware UI** - tabs/actions hidden not just disabled
✅ **Loading skeletons** maintain layout stability (no layout shift)
✅ **Empty states** actionable (add expense, clear filters)
✅ **RTL support** - `dir` handling, logical properties (`ms-`, `me-`)
✅ **Keyboard accessible** - focus rings, ARIA labels, tab navigation
✅ **Bulk selection UX** - persistent selection across pages, summary bar
✅ **Saved views** - power user feature for repeated filter combos

### Issues & Gaps
| Issue | Severity | Evidence |
|-------|----------|----------|
| **Monolithic hook** - `useExpensesData` returns 100+ values, violates single responsibility | High | Lines 76-157: 82 destructured values |
| **No virtualization** - large datasets render all rows (pagination helps but DOM grows) | Medium | `ExpenseLedger` renders full page rows |
| **Inline styles** - `style={{ gap: "0.75rem" }}` on container (line 252) | Low | Mixed CSS-in-JS with Tailwind |
| **Tab overflow** - 4 tabs on mobile wrap awkwardly | Medium | `TabsList` with `flex-wrap` but no scroll hint |
| **Edit reason required only for non-owners** - UX inconsistency | Medium | Lines 655-688: owner bypasses reason field |
| **No column resizing/reordering** in ledger table | Low | Fixed column layout |
| **Analytics tab** - charts could use clearer empty states | Low | `ExpensesAnalytics` component |
| **Print statement** - `printStatement` function but no preview | Low | Line 266, 141 |

---

## 5. Frontend Findings

### Architecture
- **Component decomposition:** Good - feature folder pattern (`features/expenses/components/`)
- **State management:** Over-centralized in `useExpensesData` (god hook)
- **Data fetching:** React Query implied (via hook), server-side pagination
- **Forms:** Controlled inputs, validation in hook, sectioned form (`ExpenseFormSections`)
- **Type Safety:** `types/expenses.ts` defines `ExpenseRecord`, filters, summary types

### Code Quality Issues
1. **God Hook** (`useExpensesData`): 100+ return values, mixes:
   - Pagination state
   - Filter state
   - Modal state
   - Form state
   - Bulk selection state
   - Analytics state
   - Edit request state
   - Lock state
   - Mutations (submit, approve, reject, bulk, export, upload)
   → **Status (Dec 2026):** already partly split — `useExpensesData` composes `useExpenseForm`, `useExpenseApprovals`, `useExpenseAnalytics`, `useExpenseExport` behind an unchanged facade. Remaining inline logic (fetch+refs, filters+URL+debounce, selection+bulk) is staged A→C behind the same facade; see EXP-005. The ~89-key return contract is frozen and pinned by `expensesData.test.tsx`.

2. **Large page component** (765 lines) - exceeds recommended 300-400 line limit — **reclassified (Dec 2026): little/no extraction warranted.** A line-by-line map shows the page is ~86 lines of `useExpensesData` destructure + prop wiring to the 13 top-level feature components (10 wired directly by the page); the only chunky inline JSX is the ~109-line add/edit modal. Unlike Payroll (large inline sections), extracting here just moves prop wiring without reducing risk. The data-bearing UI is already delegated. An optional cosmetic `ExpenseFormDialog` extraction (765 → ~650) can follow the wave if desired, but it is zero-value for the hook refactor.

3. **Inline pagination logic** (lines 513-540) - duplicated pattern
   → **Recommendation:** Use shared `Pagination` component consistently

4. **Duplicate confirm dialogs** (bulk + single reject) - could be unified

### Performance
- ✅ Server-side pagination (20/page default)
- ✅ Skeleton loading (no layout shift)
- ⚠️ No virtualization for large pages
- ⚠️ All tab content mounts eagerly (analytics, approvals, recurring)
- ⚠️ `useExpensesData` re-renders entire page on any state change

---

## 6. Backend Findings (Inferred from Frontend)

### API Contracts (from `api.ts` usage)
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/expenses` | GET | Paginated list with filters |
| `/expenses` | POST | Create expense |
| `/expenses/:id` | PUT | Update expense (owner direct) |
| `/expenses/:id/approve` | POST | Approve expense |
| `/expenses/:id/reject` | POST | Reject expense |
| `/expenses/bulk-decide` | POST | Bulk approve/reject |
| `/expenses/:id/edit-request` | POST | Request edit (non-owner) |
| `/expenses/edit-requests/:id/decide` | POST | Decide edit request |
| `/expenses/analytics` | GET | Category/payment/period analytics |
| `/expenses/budgets` | GET/POST | Budget management |
| `/expenses/recurring` | GET/POST | Recurring expenses |
| `/expenses/export` | GET | CSV export |
| `/expenses/:id/invoice` | POST | Upload invoice |

### Business Logic (Frontend-enforced, needs backend validation)
- **Monthly lock:** `lockedMonths` prevents edits to closed periods
- **Edit workflow:** Owner = direct edit; Others = edit request → approval
- **Bulk approve/reject:** Only `pending_audit` status, owner only
- **Budget alerts:** Shown in analytics, not enforced on create

### Gaps to Verify
- [x] Idempotency keys on create/update — EXP-001/008 CLOSED (create fingerprint + `PUT` idempotency; `test_expense_create_idempotency_fingerprint.py`, `test_expense_update_idempotency.py`)
- [x] Server-side validation of monthly lock (not just UI) — `ensure_month_open` on every write (`endpoints/expenses/ledger.py`)
- [x] Audit trail for all mutations — atomic audit on create/update/decisions (`endpoints/expenses/`)
- [ ] Concurrency control (optimistic locking via version/timestamp)
- [ ] Soft delete vs hard delete policy

---

## 7. Database Findings (Inferred)

### Likely Tables
```sql
expenses (
  id, expense_number, category, amount, currency,
  payment_method, status, notes, private_notes,
  invoice_attachment, expense_date, created_by,
  approved_by, approved_at, rejected_by, rejected_at,
  reject_reason, edit_request_id, locked_month,
  recurring_id, budget_id, created_at, updated_at
)

expense_categories (id, code, name_ar, name_en, is_active)
expense_edit_requests (id, expense_id, requested_by, requested_changes, reason, status, decided_by, decided_at)
expense_budgets (id, category, month, year, amount, alert_threshold)
recurring_expenses (id, category, amount, frequency, start_date, end_date, next_due_date, is_active)
```

### Indexing Needs (Inferred)
- `expenses (status, expense_date)` - for filtered lists
- `expenses (created_by, expense_date)` - for creator filter
- `expenses (locked_month)` - for monthly lock queries
- `expense_edit_requests (status, expense_id)` - for approvals panel

### Data Integrity
- [ ] FK: `expenses.created_by → users.id`
- [ ] FK: `expenses.category → expense_categories.code`
- [ ] CHECK: `amount > 0`
- [ ] CHECK: `status IN ('draft', 'pending_audit', 'approved', 'rejected')`
- [ ] UNIQUE: `expense_number` (per year/month?)

---

## 8. Security Findings

### Verified (Frontend)
✅ Role-based UI gating (tabs, buttons, actions)
✅ Owner-only bulk operations
✅ Edit request workflow prevents unauthorized direct edits
✅ Monthly lock UI prevents editing closed periods

### Needs Backend Verification (Critical)
> **Dec 2026 verification:** the risks in this historical table were checked against the live backend and are **already implemented** (mass assignment blocked by Pydantic schemas; `ensure_month_open` on every write; role gates on edit requests and bulk decisions). See §14 EXP-001..004 for evidence — do not read these rows as open P0s.
| Risk | Scenario | Mitigation Needed |
|------|----------|-------------------|
| **P0: Mass assignment** | Attacker sends `approved_by`, `approved_at` in create/update | Server must ignore/validate these fields |
| **P0: Monthly lock bypass** | Direct API call to update locked-month expense | Server must enforce lock on every write |
| **P1: Edit request escalation** | Non-owner submits edit request with `is_owner: true` | Server validates requester role |
| **P1: Bulk operation without auth** | Bulk approve/reject without owner check | Server re-validates role per item |
| **P2: Invoice upload** | Malicious file upload | Validate MIME, size, scan, store outside webroot |
| **P2: Export data leakage** | Export includes unauthorized columns | Server filters columns by role |

### OWASP Mapping
- **A01: Broken Access Control** - Monthly lock, edit workflow need server enforcement
- **A03: Injection** - Search/filter params need parameterized queries
- **A04: Insecure Design** - Edit request workflow is good design pattern
- **A05: Security Misconfiguration** - File upload needs hardening
- **A07: Identification Failures** - No MFA on sensitive financial actions

---

## 9. ERP Logic Findings

### Business Process Alignment
✅ **Expense lifecycle:** Draft → Pending Audit → Approved/Rejected
✅ **Monthly closing:** Lock/unlock months, approve/reopen
✅ **Audit trail:** Edit requests with reason, approver, timestamp
✅ **Recurring expenses:** Automation for rent, subscriptions
✅ **Budgets:** Category/month budgets with alerts
✅ **Multi-currency:** `formatCurrency` used, currency context available

### Gaps/Risks
| Issue | Business Impact | Root Cause |
|-------|-----------------|------------|
| No expense-project/cost-center linking | Can't allocate to projects/departments | Schema missing dimensions |
| No expense approval hierarchy | Single-level (owner/manager) only | Business rule not modeled |
| Recurring expense generation | Manual trigger? No scheduler visible | Backend job not confirmed |
| Budget enforcement | Alert-only, not blocking | Design choice - verify with owner |
| VAT/tax handling | Not visible in expense form | May be in financial rules |

---

## 10. Redesign Level Assessment

**Current Level:** Level 2 (UX Redesign needed) → **Recommended: Level 2**

### Justification
- **Structure is sound** - tab architecture, URL state, role gating work well
- **Visual refresh needed** - consistent with design system tokens, spacing
- **UX improvements:** Split god hook, virtualize table, lazy-load tabs, improve mobile tabs
- **No full re-architecture needed** - feature set is complete and logical

### Design A: Enterprise Professional (SAP Fiori / Dynamics 365 inspired)
**Layout:**
- Persistent header with global search + quick actions
- Left rail: Filter panel (collapsible) | Main: Ledger table (full height)
- Right drawer: Detail view (replaces modal)
- Bottom bar: Bulk actions (when selection active)
- Tabs → Segmented control in header

**Key Changes:**
1. **Split-pane layout** - filters always visible on desktop, drawer on mobile
2. **Virtualized table** - react-virtual for 1000+ rows
3. **Inline row editing** - for owners (direct edit without modal)
4. **Command palette integration** - quick actions (new expense, export, etc.)
5. **Density toggle** - compact/cozy/comfortable row heights

### Design B: Modern Premium 2026 (SaaS / Linear / Notion inspired)
**Layout:**
- Minimal header with breadcrumb + period selector
- Card-based KPI strip (4 metrics)
- Tabbed content with smooth transitions
- Ledger as "data grid" with inline actions on hover
- Floating action button (FAB) for new expense
- Side sheet for detail/edit (slides from right)

**Key Changes:**
1. **Card-based metrics** with sparklines
2. **Hover-reveal row actions** (view, edit, approve)
3. **Keyboard-first** - command palette (⌘K) for all actions
4. **Dark mode** optimized
5. **Collaborative features** - comments on expenses, @mentions

### Comparison
| Criterion | Design A (Enterprise) | Design B (Modern) |
|-----------|----------------------|-------------------|
| Data density | ★★★★★ | ★★★☆☆ |
| Task steps (add expense) | 2 clicks | 1 click (FAB) |
| Mobile usability | ★★★☆☆ | ★★★★★ |
| Power user efficiency | ★★★★★ | ★★★☆☆ |
| Implementation effort | Medium | High |
| Accessibility | ★★★★★ | ★★★★☆ |
| RTL support | Native | Needs care |

**Recommendation:** **Design A** - This is a daily-work ERP page for finance staff. Density, keyboard efficiency, and clear workflows matter more than visual polish. Design B's hover-reveal actions hurt discoverability for infrequent users.

---

## 11. Features Proposal

| Feature | Operational Value | Dependencies | Effort |
|---------|------------------|--------------|--------|
| **Cost center / project allocation** | Enable P&L by department | Backend schema, API, form field | High |
| **Multi-level approval workflow** | Match corporate policy | Backend workflow engine, UI | High |
| **Recurring expense scheduler** | Automate rent, subscriptions | Backend cron, notification | Medium |
| **Budget enforcement (hard/soft)** | Prevent overspend | Backend validation, UI alerts | Medium |
| **Expense templates** | Speed up repetitive entry | Frontend only (localStorage/backend) | Low |
| **Duplicate detection** | Prevent double-entry | Backend fuzzy match, UI warning | Medium |
| **Mobile receipt capture** | Field expense entry | Camera API, upload, OCR | High |
| **Audit log viewer** | Compliance | Backend audit table, UI panel | Medium |

---

## 12. Before / After

| Metric | Current (Est.) | Target (Design A) |
|--------|----------------|-------------------|
| Time to add expense | ~15 sec (modal) | ~8 sec (inline/FAB) |
| Time to bulk approve 10 items | ~10 sec | ~5 sec (persistent selection) |
| Time to find expense (filter) | ~20 sec | ~10 sec (persistent filter panel) |
| JS bundle (page) | ~180 KB | ~120 KB (lazy tabs) |
| DOM nodes (ledger, 20 rows) | ~800 | ~400 (virtualized) |
| Lighthouse Performance | ~75 | ~90+ |
| Accessibility (axe) | ~92% | 100% |

---

## 13. Scores /10

| Dimension | Score | Basis |
|-----------|-------|-------|
| UI | 7/10 | Functional, consistent, but dense; mixed spacing tokens |
| UX | 7/10 | Good workflow, URL state, but god hook causes re-renders; mobile tabs weak |
| Frontend | 6/10 | God hook, large component, no virtualization, eager tab mount |
| Backend | ?/10 | Not audited - inferred contracts only |
| Database | ?/10 | Not audited - inferred schema only |
| Security | 5/10 | Frontend gates only; critical server enforcement gaps |
| Performance | 6/10 | Server pagination good; no virtualization, eager mounts, god hook |
| Maintainability | 5/10 | God hook, 760-line page, tight coupling |
| ERP Logic | 7/10 | Complete lifecycle, monthly lock, recurring, budgets |

---

## 14. Prioritized Findings

### Critical (P0)
1. **EXP-001:** Monthly lock not enforced on backend — **FALSE (Dec 2026 verification): IMPLEMENTED** on create/update/approve/reject/bulk/edit-requests/recurring via `ensure_month_open` (`endpoints/expenses/ledger.py:186,371,506,761,783`; `expense_edit_requests.py:159,265-266`; `services/expense_recurring.py:221-232`). DELETE is hard-disabled 403 (`ledger.py:805-824`). The earlier P3 on `business_date` was **FIXED (Dec 2026, test-first)**: `create_expense` now derives `business_date = utc_to_salon_naive(raw_expense_date).date()` (aware → salon tz, naive → UTC → salon day; omitted → aware `utc_now()`, never naive `salon_now()`), pinned by 6 tests in `backend/tests/test_expense_business_date_salon_day.py` (incl. a discriminating aware UTC-5 case and a late-Cairo-evening omitted-date case); 85/85 expenses tests green.
2. **EXP-002:** Edit request workflow not validated server-side — **FALSE: IMPLEMENTED** (`expense_edit_requests.py:140-219,222-359`: role gate, owner/admin excluded from requesting, `normalize_expense_values(..., allow_private=False)`, self-review + two-stage manager→owner separation, month lock on source + destination, atomic claim + audit).
3. **EXP-003:** Bulk approve/reject lacks server-side role re-validation — **FALSE: IMPLEMENTED** (`ledger.py:292-342`: `require_owner_or_admin`, 1–100 id validation, per-item status + `approve_expense`/`reject_expense` inheriting lock/SoD/audit; `test_expense_bulk_decisions.py`).
4. **EXP-004:** Invoice upload lacks validation/sanitization — **FALSE: IMPLEMENTED** (`ledger.py:557-571`, `core/upload_security.py:154-220`: extension allowlist, 10 MB cap, magic-byte MIME sniff, UUID-hex filename, authenticated download with path check; `test_upload_security.py` 15 tests). Old EXP-008 (idempotency) is **CLOSED (Dec 2026)**: create + `PUT /expenses/{id}` both enforce `idempotency_key`; 5 new tests in `backend/tests/test_expense_update_idempotency.py`. Residual P3 `create replay ignores payload mismatch` — **FIXED (Dec 2026, test-first):** `expense_created` audit now stores a normalized `request_fingerprint` (`ledger.py:_expense_create_fingerprint`), and same-key replays with a different intent return 409 `"مفتاح عدم التكرار مستخدم بطلب مختلف"` while equivalent retries (e.g. `250` vs `"250.00"`, same instant in another offset) still return 201; legacy audits without a fingerprint still replay. 4 new tests in `backend/tests/test_expense_create_idempotency_fingerprint.py`; 89/89 expenses tests green.

### High (P1)
5. **EXP-005:** God hook (`useExpensesData`) - 100+ values, performance & maintainability — **CLOSED (Dec 2026), test-first.** Stage 0 (the safety net) is **DONE**: `frontend/src/test/expensesData.test.tsx` (26 characterization tests written against the untouched orchestrator + `g3` added with the deep-link fix — 27 total) pins the **89-key return contract**, the fetch pipeline (list `date_from/date_to` vs summary `from_date/to_date` vocabularies, `X-Total-Count`/`X-Page-Size` headers + served-size paging, the `fetchRequestIdRef` race guard, the `hasLoadedOnceRef` skeleton gate, the reversed-range validation branch), the URL sync (11 params + foreign-param preservation), the 400 ms debounce, quick-range math, the bulk-decision vocabulary, saved-view/clear, catalog seeding and the derived chart/total values. The orchestrator already composes 4 sub-hooks (`useExpenseAnalytics`/`useExpenseExport`/`useExpenseApprovals`/`useExpenseForm`); the remaining inline logic was extracted behind the **unchanged 89-key facade** (Payroll precedent): **Stage A** `useExpenseBulkActions` (selection+bulk) → **Stage B** `useExpenseLedgerData` (fetch+2 refs+seeding as one indivisible unit) → **Stage C** `useExpenseFilters` (states+debounce+presets+first-render URL reads). **Result: 522 → 222 lines (−57%)**, 7 focused sub-hooks total; the 89-key return is byte-identical in names and exact order, effect order is unchanged, and two independent QA agents returned PASS / PASS-WITH-NOTES (verbatim block comparison, 26-test integrity, boundary conventions). A `setAnalyticsMonthRef` bridge breaks the `reportingParams ↔ analyticsMonth` hook cycle; `savedViewPayload` stays in the facade because it depends on `analyticsMonth`. **Deep-link transience — FIXED in a separate, deliberate change (Dec 2026):** `useExpenseFilters.ts` now seeds `debouncedSearch` from `?q=` (Payroll precedent) and skips the mount debounce pass via a one-shot arming ref, so `?page=N` is honoured and `?q=` is applied on the very first fetch (no transient unfiltered request). `g2` was rewritten to pin the fixed behaviour, `f2` strengthened, and `g3` added (27 tests total; 27/27 + 53/53 mixed green, eslint + tsc clean). **One latent bug remains PINNED by test `c2`, NOT fixed** (a behaviour-preserving refactor must not change it silently — decide separately): *fallback total over-count* — no `X-Total-Count` header + short last page → `items + (page-1)*PAGE_SIZE` over-counts.
6. **EXP-006:** No virtualization - DOM bloat on large pages
7. **EXP-007:** Eager mounting of all tab panels - wasted work
8. **EXP-008:** No idempotency on create/update — **CLOSED (Dec 2026):** both `POST /expenses` and `PUT /expenses/{id}` now accept/enforce `idempotency_key` (update key stored in the atomic `expense_owner_updated` audit description + normalized payload fingerprint; 200 replay / 409 conflict; no migration; frontend sends a stable per-edit key). Residual: rare simultaneous same-key SQLite PUT race on the update path (no DB constraint on the audit store); create replay is now fingerprint-bound.

### Medium (P2)
9. **EXP-009:** Mobile tab UX - wrapping, no scroll indicator
10. **EXP-010:** Inline styles mixed with Tailwind
11. **EXP-011:** No column resize/reorder in ledger
12. **EXP-012:** Owner bypasses edit reason - inconsistent audit trail

### Low (P3)
13. **EXP-013:** Print statement lacks preview
14. **EXP-014:** Analytics empty states could be clearer
15. **EXP-015:** No expense templates for repetitive entries

---

## 15. Implementation Impact

| Change | Files Affected | Services | Tables | Contracts |
|--------|----------------|----------|--------|-----------|
| Split god hook | `useExpensesData.ts`, `Expenses.tsx`, 5+ components | - | - | - |
| Virtualize table | `ExpenseLedger.tsx`, new `VirtualizedExpenseLedger` | - | - | - |
| Lazy tab panels | `Expenses.tsx`, dynamic imports | - | - | - |
| Backend monthly lock | API routes, middleware | expenseService | expenses | PUT/POST /expenses |
| Backend edit workflow | API routes | expenseService | expense_edit_requests | POST /edit-request |
| Idempotency keys | API routes, `useExpensesData` | expenseService | expenses (add key col) | All mutations |
| File upload hardening | API routes, storage config | expenseService | expenses (attachment) | POST /:id/invoice |

---

## 16. Tests & Rollback

### Acceptance Tests Needed
- [x] Monthly lock enforced on API (400 on locked month edit via `ensure_month_open`, not 403)
- [ ] Non-owner cannot direct-edit (403, must use edit request)
- [ ] Bulk approve requires owner role (403 for manager)
- [ ] Idempotent create: same key → same expense, no duplicate
- [ ] File upload: rejects .exe, >10MB, non-image/pdf
- [ ] Virtualized table: 500 rows, scroll performance <16ms/frame
- [ ] Lazy tabs: analytics/approvals/recurring chunks load on click
- [ ] RTL: all layouts mirror correctly, no overflow
- [ ] Keyboard: tab navigation, shortcuts (⌘K, arrows in table)

### Rollback Plan
1. Feature flag `EXPENSES_V2` controls new hook/components
2. Old `useExpensesData` preserved as `useExpensesDataLegacy`
3. Database migrations: additive only (idempotency_key column, nullable)
4. API versioning: new endpoints under `/api/v2/expenses`

---

## 17. Approval Required

**Decisions needed before implementation:**
1. ✅ **Design direction:** Design A (Enterprise) recommended - confirm?
2. ❓ **Cost centers:** Add project/department dimension to expenses? (Schema change)
3. ❓ **Approval workflow:** Multi-level (manager → owner) or keep single-level?
4. ❓ **Budget enforcement:** Hard block or soft alert on overspend?
5. ❓ **Recurring scheduler:** Backend cron job or manual trigger?
6. ❓ **File storage:** Local filesystem, S3-compatible, or database BLOB?

---

**Status:** AUDIT COMPLETE - AWAITING APPROVAL FOR REDESIGN

**Next Step:** Upon approval, create `PRE-IMPLEMENTATION REPORT` for Phase 1 (God hook split + virtualization + backend security fixes)