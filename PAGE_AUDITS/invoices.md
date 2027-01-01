# Page Audit: Invoices (الفواتير)

## 1. Page Identity
- **Name:** Invoices / الفواتير
- **Path:** `/invoices`
- **Function:** Invoice management - listing, filtering, detail view, printing, modification requests, archive
- **Target Users:** Cashier, Accountant, Manager, Owner (roles: cashier, accountant, manager, owner, admin)
- **Related Files:**
  - Frontend: `frontend/src/pages/Invoices.tsx`, `frontend/src/components/invoices/*`
  - Backend: `backend/app/api/v1/endpoints/invoices.py`, `backend/app/services/invoice_service.py`
  - API: `/api/v1/invoices/*`, `/api/v1/invoices/archive`, `/api/v1/invoices/{id}/print`

## 2. Dependency Map
```
Components → APIs → Services → Tables → Permissions → Tests
Invoices.tsx → GET /api/v1/invoices?from=2026-11-16&to=2026-12-15&sort=created_at → invoice_service.list → invoices, invoice_items, payments → require_roles(cashier,accountant,owner,admin) → test_invoices.py
Invoices.tsx → GET /api/v1/invoices/archive → invoice_service.archive → invoices → require_roles(accountant,manager,owner,admin) → test_invoice_archive.py
Invoices.tsx → GET /api/v1/invoices/{id} → invoice_service.get_detail → invoices, invoice_items, payments, customers → require_roles(cashier,accountant,owner,admin) → test_invoice_details.test.tsx
Invoices.tsx → POST /api/v1/invoices/{id}/modification-request → modification_service → invoice_modifications → require_roles(manager,owner,admin) → test_invoice_void_reversal.py
Invoices.tsx → GET /api/v1/saved-views?kind=invoices → saved_views_service → saved_views → require_roles(cashier,accountant,owner,admin) → test_savedViews.py
```

## 3. Current State (AS-IS)
**Visual Layout:**
- **Header Actions**: "عروض محفوظة" (Saved views), "طلبات التعديل" (Modification requests), "الأرشيف" (Archive), "فاتورة جديدة" (New Invoice)
- **Date Range Filter**: 
  - Preset pills: "اليوم", "الأسبوع", "آخر ٣٠ يومًا" (active), "الشهر", "الشهر الماضي"
  - Custom range: "16 نوفمبر — 15 ديسمبر" dropdown with "الفترة السابقة/التالية" navigation
- **Search & Filters**:
  - Search: "ابحث برقم الفاتورة أو اسم العميل..."
  - Payment method: "كل طرق الدفع" dropdown
  - Status: "كل الحالات" dropdown
  - Column visibility: "إظهار أو إخفاء الأعمدة" dropdown
  - Export: "تصدير CSV"
  - Refresh: "تحديث الفواتير"
- **Invoice List (3 invoices visible)**:
  1. INV-20261207-0001 - محمد السيد محمد - نقدي (Cash) [Checkbox, Details, Print, Actions dropdown]
  2. INV-20261126-0002 - احمد عادل ابراهيم - نقدي [Checkbox, Details, Print, Actions]
  3. INV-20261126-0001 - احمد عادل - نقدي [Checkbox, Details, Print, Actions]
- **Pagination**: Page 1 only (prev/next/first/last disabled)
- **Sidebar Navigation**: Dashboard, POS, Appointments, Customers, Inventory

**Data State**: 3 invoices in last 30 days, all cash payments

## 4. UI/UX Findings

### Strengths:
- Comprehensive date filtering (presets + custom range + period navigation)
- Multi-column filtering (payment method, status, search)
- Column visibility toggle - user customization
- Row-level actions: Details, Print, Actions dropdown
- Bulk selection via checkboxes (header + rows)
- CSV export for accounting
- Modification requests separate tab - audit trail
- Archive access for historical data
- RTL layout correct

### Issues:
1. **Critical - No Amount/Total Column Visible**: Invoice list shows only number, customer, payment method - missing **amount**, **date/time**, **status** - core invoice data
2. **High - All Invoices Cash**: No payment method diversity visible; "كل طرق الدفع" filter suggests others exist but not shown
3. **High - Status Column Missing**: "كل الحالات" filter exists but status not displayed in list
4. **Medium - Date Not Visible**: Invoice date only in ID (INV-20261207-0001) - not human-readable
5. **Medium - "New Invoice" Action**: Creates invoice manually - but invoices typically generated from POS/Appointments; unclear use case
6. **Low - Actions Dropdown Contents Unknown**: "إجراءات الفاتورة" - what actions? Void, Refund, Duplicate, Email?
7. **Low - Pagination Disabled**: Only 3 invoices but controls present - confusing
8. **Accessibility**: Checkbox selection needs "Select all" header checkbox; row actions need keyboard access

### RTL Specific:
- Invoice ID: INV-20261207-0001 (Latin numbers) - consistent
- Date in ID uses Western format (YYYYMMDD) - OK for sorting
- Column visibility dropdown: "إظهار أو إخفاء الأعمدة" - clear

## 5. Frontend Findings
- **Component Structure**: InvoiceList with InvoiceRow, FilterBar, DateRangePicker, BulkActionsToolbar
- **State Management**: 
  - Date range (from/to presets + custom)
  - Search query
  - Payment method filter
  - Status filter
  - Column visibility preferences
  - Selection state (for bulk actions)
  - Pagination (page, pageSize)
  - Saved view selection
- **Data Fetching**: 
  - Initial: invoices (filtered) + saved views (2 requests)
  - Filter/date/page change: refetch invoices
  - Print/Detail: separate requests per invoice
- **Performance**: 
  - Default date range 30 days - reasonable
  - No virtualization visible but likely <50 invoices/page
  - Column visibility persisted (localStorage?)

## 6. Backend Findings
- **API Endpoints**:
  - `GET /api/v1/invoices` - paginated, filtered, sorted list
  - `GET /api/v1/invoices/archive` - historical invoices
  - `GET /api/v1/invoices/{id}` - detail with items, payments, customer
  - `POST /api/v1/invoices` - create manual invoice (rare)
  - `POST /api/v1/invoices/{id}/print` - generate printable receipt
  - `POST /api/v1/invoices/{id}/modification-request` - void/refund request
  - `GET /api/v1/invoices/stats` - summary for period
- **Business Logic**:
  - Invoice creation: Primarily from POS sales (`POST /pos/sell`) and appointment completion
  - Manual invoice: For walk-in product sales without POS shift
  - Statuses: `draft`/`issued`/`paid`/`partial`/`void`/`refunded`
  - Payments: Multiple methods per invoice (cash + card split)
  - Modification Requests: Maker-Checker (cashier requests → manager approves)
  - Void/Refund: Creates reversal entries, preserves audit trail
- **Accounting Integration**: Each invoice creates journal entries (revenue, tax, receivables)

## 7. Database Findings
- **Tables**: `invoices`, `invoice_items`, `payments`, `invoice_modifications`, `customers`, `pos_shifts`
- **Key Columns**:
  - `invoices.invoice_number` (INV-YYYYMMDD-NNNN), `status`, `total_amount`, `tax_amount`, `discount_amount`, `customer_id`, `pos_shift_id`, `created_at`
  - `invoice_items`: `invoice_id`, `item_type` (service/product/package), `item_id`, `quantity`, `unit_price`, `total`, `employee_id` (for commission)
  - `payments`: `invoice_id`, `method` (cash/card/vodafone/instapay), `amount`, `reference`
- **Indexes Critical**:
  - `invoices(created_at, status)` - date range queries
  - `invoices(customer_id, created_at)` - customer history
  - `invoices(pos_shift_id)` - shift reconciliation
  - `invoice_items(invoice_id)` - detail lookup
  - `payments(invoice_id)` - payment lookup

## 8. Security Findings
- **Authorization**: 
  - List/Detail: `cashier`, `accountant`, `owner`, `admin`
  - Archive: `accountant`, `manager`, `owner`, `admin`
  - Modification Requests: `manager`, `owner`, `admin` (maker-checker)
  - Void/Refund: `manager`, `owner`, `admin`
- **Audit Trail**: `invoice_modifications` table tracks all change requests with requester, approver, reason, before/after
- **Print Security**: Receipt printing should not expose internal IDs
- **CSV Export**: Should be rate-limited and audited (financial data)

## 9. ERP Logic Findings
- **Invoice Lifecycle**: 
  - POS Sale → Invoice `issued` → Payment(s) → `paid` → Shift reconciliation
  - Appointment Completion → Invoice → Payment → `paid`
  - Manual Invoice → Payment → `paid`
- **Modification Workflow**: 
  - Cashier requests void/refund → Manager/Owner approves → Reversal entries created
  - Original invoice preserved; reversal invoice created
- **Tax Compliance**: 
  - Tax calculated per item, stored on invoice_items
  - Invoice total includes tax breakdown
  - Sequential numbering per day (INV-YYYYMMDD-NNNN)
- **Shift Reconciliation**: Invoices grouped by `pos_shift_id` for end-of-shift cashup

## 10. Redesign Level: **Level 1 | Visual Refresh**
**Reason:** Core invoice management is solid; main issue is missing critical columns (amount, date, status) in list view. This is a data density/column configuration fix, not a workflow redesign.

## 11. Design A / Design B

### Design A | Enterprise Professional (Accounting-Grade Invoice Register)
**Layout - Desktop (Table Default):**
- **Header**: "Invoices" + "New Invoice" (secondary) + Modification Requests badge + Archive + Saved Views
- **Filter Bar (Single Row)**: 
  - Date range (presets + custom) | Search | Payment Method | Status | Column Visibility | Export CSV | Refresh
- **Table (Sortable, Virtualized, Column-Resizable)**:
  - **Select** | **#** | **Invoice #** | **Date/Time** | **Customer** | **Status Badge** | **Payment Methods** | **Subtotal** | **Tax** | **Discount** | **Total** | **Shift** | **Actions**
  - Status badges: `paid` (green), `partial` (yellow), `void` (red), `refunded` (gray), `draft` (gray)
  - Payment methods: Icons (💵 Cash, 💳 Card, 📱 Vodafone, ⚡ Instapay) with amounts on hover
  - Row click → Detail drawer (items, payments, customer, audit trail)
  - Actions dropdown: View Details, Print Receipt, Print A4, Request Void, Request Refund, Duplicate, Email Customer
- **Bulk Toolbar (on selection)**: Request Void (multi), Export Selected, Print Batch
- **Detail Drawer (Slide-over, 3 tabs)**:
  - **Invoice**: Header info, Line items table, Payment breakdown, Tax summary
  - **Audit**: Modification requests, Status history, Print log
  - **Linked**: POS Shift, Appointment, Customer profile

**Mobile:** Card view with key fields (Invoice #, Date, Customer, Total, Status); drawer full-screen

### Design B | Modern Premium 2026 (Financial Dashboard)
**Layout:**
- **Summary Cards**: Total Invoices, Total Revenue, Avg Ticket, Outstanding (partial) - period comparison
- **Smart Filters**: Natural language ("Unpaid invoices > 1000 EGP last week")
- **Interactive Table**: 
  - Sparkline column: Revenue trend per customer
  - Drill-down: Click customer → their invoice history
  - Inline status transition: Paid → Partial → Void (with confirmation)
- **AI Insights**: "3 invoices pending payment > 7 days", "Cash ratio 95% - consider card push"
- **Command Palette**: Cmd+K → "Void INV-123", "Email INV-456 to customer", "Export December VAT"

**Mobile:** Card stack, swipe actions, voice search

### A/B Comparison
| Criteria | Design A | Design B |
|----------|----------|----------|
| Data Completeness | ★★★★★ (all columns) | ★★★☆☆ (progressive) |
| Accounting Workflow | ★★★★★ (audit, bulk) | ★★★☆☆ (simplified) |
| Scan Speed | ★★★★★ (sortable columns) | ★★★☆☆ (visual) |
| Mobile | Good | Excellent |
| Implementation | Medium | High |
| RTL | Excellent | Good |

**Recommendation:** **Design A** - Accountants and cashiers need complete tabular data with sorting, status badges, and audit access. Design B's insights are valuable but secondary to core register functionality.

## 12. Features Proposal
1. **Add Missing Critical Columns** (Critical) - Amount, Date/Time, Status, Payment breakdown in list
   - Dependency: Backend add fields to list response; Frontend table columns
   - Effort: 3h

2. **Status Badges with Color + Icon** (Critical) - Visual status at a glance
   - Dependency: Frontend badge component
   - Effort: 2h

3. **Payment Method Icons + Amounts** (High) - Show split payments (Cash 50, Card 50) on hover
   - Dependency: Backend include payment breakdown in list; Frontend tooltip
   - Effort: 3h

4. **Invoice Detail Drawer** (High) - Click row → slide-over with items, payments, audit trail
   - Dependency: Frontend drawer; Backend detail endpoint (exists)
   - Effort: 5h

5. **Human-Readable Date Column** (Medium) - "7 Dec 2026, 14:30" instead of ID-encoded date
   - Dependency: Frontend formatting
   - Effort: 1h

6. **Bulk Void/Refund Request** (Medium) - Multi-select → Request modification for multiple
   - Dependency: Backend bulk modification endpoint; Frontend bulk toolbar
   - Effort: 6h

7. **Column Visibility Persistence** (Low) - Save user's column preferences to localStorage/backend
   - Dependency: Frontend localStorage or saved_views integration
   - Effort: 2h

8. **VAT/Tax Report Export** (Low) - Specialized export for tax filing
   - Dependency: Backend tax report endpoint; Frontend button
   - Effort: 4h

## 13. Before / After
| Metric | Before | After (Target) |
|--------|--------|----------------|
| Visible Columns | 3 (ID, Customer, Payment) | 10+ (Date, Status, Amounts, Shift) |
| Status Visibility | Filter only | Badge on every row |
| Amount Visibility | None | Subtotal, Tax, Discount, Total |
| Detail Access | Separate page | Slide-over drawer |
| Payment Breakdown | None | Icons + amounts on hover |

## 14. Scores /10
| Category | Score | Basis |
|----------|-------|-------|
| UI | 4/10 | Missing critical columns (amount, date, status) |
| UX | 5/10 | Good filters but list lacks actionable data |
| Frontend | 6/10 | Good filter state, column visibility, bulk selection |
| Backend | 7/10 | Complete API, maker-checker, audit trail, tax compliance |
| Database | 7/10 | Proper schema, indexes needed on created_at+status |
| Security | 8/10 | Maker-checker, audit trail, role-based modification |
| Performance | 7/10 | Paginated, filtered, reasonable date range default |
| Maintainability | 7/10 | Clean separation, modification workflow isolated |
| ERP Logic | 8/10 | Lifecycle, tax, shift reconciliation, audit trail solid |

## 15. Prioritized Findings

| ID | Finding | Severity | Evidence | Root Cause | Business Impact | Fix | Effort |
|----|---------|----------|----------|------------|-----------------|-----|--------|
| INV-001 | No amount/total in invoice list | Critical | Verified (snapshot) | Column config missing | Cannot verify amounts at glance | Add amount columns | 3h |
| INV-002 | No status column visible | Critical | Verified (filter exists, column missing) | Column config missing | Status unknown without detail view | Add status badge column | 2h |
| INV-003 | No date column (only in ID) | High | Verified (ID has date) | Column config missing | Hard to sort/filter by date | Add formatted date column | 1h |
| INV-004 | Payment method breakdown missing | High | Verified (all cash) | List doesn't include payments | Cannot see split payments | Add payment icons + hover amounts | 3h |
| INV-005 | No detail drawer | Medium | Verified (separate page) | Missing component | Extra navigation for details | Slide-over drawer | 5h |
| INV-006 | "New Invoice" use case unclear | Medium | Verified (button exists) | Manual invoice rare | Confusion for cashiers | Move to Actions dropdown | 1h |
| INV-007 | Missing composite indexes | Medium | Likely | Schema evolution | Slow date-range queries | Add indexes on invoices | 1h |
| INV-008 | Pagination controls always visible | Low | Verified (disabled) | No conditional render | Visual clutter | Hide when single page | 1h |

## 16. Implementation Impact
- **Files to Modify:**
  - `frontend/src/pages/Invoices.tsx` (enhance table)
  - `frontend/src/components/invoices/InvoiceTable.tsx` (add columns, badges)
  - `frontend/src/components/invoices/InvoiceDrawer.tsx` (new)
  - `frontend/src/components/invoices/StatusBadge.tsx` (new)
  - `frontend/src/components/invoices/PaymentMethodIcons.tsx` (new)
  - `backend/app/api/v1/endpoints/invoices.py` (add fields to list response)
  - `backend/app/services/invoice_service.py` (include payments in list query)
  - `backend/alembic/versions/XXX_invoice_indexes.py`
- **API Contracts:** Add `total_amount`, `status`, `formatted_date`, `payment_methods` to list response
- **Database:** New indexes on `invoices(created_at, status)`, `invoices(customer_id, created_at)`
- **Permissions:** No changes

## 17. Tests & Rollback
- **Acceptance Tests:**
  1. Invoice list → Shows Date, Invoice #, Customer, Status badge, Payment icons, Subtotal, Tax, Discount, Total, Shift
  2. Status badges → Colored (green paid, yellow partial, red void, gray refunded)
  3. Hover payment icons → Tooltip shows "Cash: 100, Card: 50"
  4. Click row → Drawer opens with Items, Payments, Audit tabs
  5. Sort by Date → Descending by default → Click header → Toggles
  6. Multi-select → Bulk toolbar → Request Void → Creates modification requests
  7. Mobile: Card view with key fields, drawer full-screen
- **Regression Tests:** Existing list, archive, modification, print, void/reversal tests
- **Rollback:** Feature flag for enhanced table; original minimal columns preserved

## 18. Approval Required
1. **Design Choice:** Design A (Accounting table) vs Design B (Financial dashboard) → **Recommend Design A**
2. **API Response Change:** Adding computed fields to list endpoint - confirm no external consumers
3. **"New Invoice" Placement:** Move to Actions dropdown vs keep in header
4. **Index Migration:** Schedule invoices indexes during low traffic

---
**Next Step:** Await approval for implementation (Phase 1: Critical columns + Status badges + Date column).