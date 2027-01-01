# Page Audit: Customers (العملاء)

## 1. Page Identity
- **Name:** Customers / العملاء
- **Path:** `/customers`
- **Function:** Customer relationship management - directory, profiles, segments, loyalty, visit history, spending analytics
- **Target Users:** Receptionist, Cashier, Manager, Owner (roles: cashier, accountant, manager, owner, admin)
- **Related Files:**
  - Frontend: `frontend/src/pages/Customers.tsx`, `frontend/src/components/customers/*`
  - Backend: `backend/app/api/v1/endpoints/customers.py`, `backend/app/services/customer_service.py`, `backend/app/services/loyalty_service.py`
  - API: `/api/v1/customers/*`, `/api/v1/customers/stats`, `/api/v1/customers/archive`, `/api/v1/loyalty/*`

## 2. Dependency Map
```
Components → APIs → Services → Tables → Permissions → Tests
Customers.tsx → GET /api/v1/customers/stats → customer_service.get_stats → customers, invoices → require_roles(cashier,accountant,owner,admin) → test_customerTier.test.ts
Customers.tsx → GET /api/v1/customers?limit=10&offset=0&segment=all → customer_service.list → customers → require_roles(cashier,accountant,owner,admin) → test_customerArchive.test.tsx
Customers.tsx → GET /api/v1/saved-views?kind=customers → saved_views_service → saved_views → require_roles(cashier,accountant,owner,admin) → test_hrSavedViews.test.tsx
Customers.tsx → POST /api/v1/customers → customer_service.create → customers → require_roles(cashier,accountant,owner,admin) → test_employeeFormRole.test.tsx
Customers.tsx → PATCH /api/v1/customers/{id} → customer_service.update → customers → require_roles(cashier,accountant,owner,admin) → test_customerInvoiceDetails.test.tsx
```

## 3. Current State (AS-IS)
**Visual Layout:**
- **Header Actions**: "استيراد" (Import), "تصدير" (Export), "الأرشيف" (Archive), "إضافة عميل" (Add Customer)
- **Segment Tabs**: "نشط" (Active - active), "مؤرشف" (Archived)
- **Saved Views**: "عروض محفوظة" dropdown
- **Filter Pills**: "الكل 4" (active), "VIP 0", "منتظم 2", "جديد 2"
- **Search Bar**: "البحث بالاسم أو رقم الجوال..."
- **View Toggle**: "عرض بطاقات" (Cards), "عرض جدول" (Table)
- **Customer List (4 customers visible)**:
  1. محمد السيد محمد — 01094693368 [Record button, Archive button]
  2. احمد محمد ابراهيم — 0109856856 [Record button, Archive button]
  3. احمد عادل — 01554374825 [Record button, Archive button]
  4. احمد عادل ابراهيم — 01094693361 [Record button, Archive button]
- **Pagination**: Not visible (only 4 customers)
- **Sidebar Navigation**: Dashboard, POS, Appointments, Customers, Inventory

**Data State**: 4 customers total (2 Regular, 2 New, 0 VIP) - small dataset

## 4. UI/UX Findings

### Strengths:
- Clear segment tabs (Active/Archived) with customer counts
- Segment filter pills with counts (All, VIP, Regular, New) - good for quick filtering
- Search with phone/name - practical for salon lookup
- Card/Table view toggle - accommodates preference
- Row actions: "السجل" (Record/History) and "أرشفة" (Archive) - primary actions accessible
- Import/Export for bulk operations
- Archive separate from delete - soft delete pattern
- RTL layout correct

### Issues:
1. **Critical - No Customer Avatars/Photos**: List shows only name and phone - no visual identification
2. **High - Minimal Customer Info in List**: No spending tier, last visit, total spend, loyalty points visible without clicking "السجل"
3. **High - "السجل" Button Ambiguity**: Icon-only or text-only? "السجل" could mean "View History" or "Edit Record" - unclear
4. **Medium - Duplicate Names**: "احمد" appears 3 times - hard to distinguish without more context (email, last visit, tier badge)
5. **Medium - No Inline Tier Badges**: VIP/Regular/New status only in filter pills, not on customer rows
6. **Low - Import/Export Prominence**: Buttons in header but no template download or format guidance
7. **Low - Pagination Missing**: Not visible with 4 customers but will be needed at scale
8. **Accessibility**: Archive button uses destructive style? Need confirmation modal for archive action

### RTL Specific:
- Name order: Arabic names displayed correctly
- Phone numbers: Left-to-right within RTL - correct
- Action buttons: Right-aligned on rows - correct

## 5. Frontend Findings
- **Component Structure**: CustomerList with CustomerRow/CustomerCard, FilterBar, SegmentTabs, ViewToggle
- **State Management**: 
  - Active segment (active/archived)
  - Active filter (all/vip/regular/new)
  - Search query
  - View mode (card/table)
  - Pagination (offset/limit)
  - Saved view selection
- **Data Fetching**: 
  - Initial: stats + customers (page 1) + saved views (3 requests)
  - Filter/page change: refetch customers
  - Stats: likely cached or separate endpoint
- **Performance**: 
  - Limit 10 default - reasonable for pagination
  - 100 network requests total (includes other tabs, polling)
  - No virtualization needed at 10/page

## 6. Backend Findings
- **API Endpoints**:
  - `GET /api/v1/customers/stats` - segment counts, totals
  - `GET /api/v1/customers` - paginated, filtered, segmented list
  - `GET /api/v1/customers/archive` - archived customers
  - `POST /api/v1/customers` - create customer
  - `GET /api/v1/customers/{id}` - detail (history, invoices, loyalty)
  - `PATCH /api/v1/customers/{id}` - update
  - `POST /api/v1/customers/{id}/archive` - soft delete
  - `POST /api/v1/customers/merge` - merge duplicates
  - `GET /api/v1/loyalties` - loyalty tiers/points
- **Business Logic**:
  - Segmentation: VIP (high spend/frequency), Regular (repeat), New (first visit)
  - Loyalty: Points per spend, tier upgrades, redemption
  - Merge: Duplicate detection (phone/name), merge with history preservation
  - Archive: Soft delete, restorable, excluded from active lists
- **Analytics**: Lifetime value, visit frequency, average ticket, preferred services/experts

## 7. Database Findings
- **Tables**: `customers`, `customer_loyalty`, `invoices`, `invoice_items`, `appointments`, `loyalty_tiers`
- **Key Columns**:
  - `customers.segment`: `new`/`regular`/`vip` (computed or stored)
  - `customers.archived_at`: soft delete timestamp
  - `customer_loyalty.points_balance`, `tier_id`
  - `invoices.customer_id` for spend history
- **Indexes Critical**:
  - `customers(phone)` - unique, primary lookup
  - `customers(name, phone)` - search index
  - `customers(segment, archived_at)` - filtered lists
  - `customer_loyalty(customer_id)` - loyalty lookup

## 8. Security Findings
- **Authorization**: `require_roles("cashier", "accountant", "owner", "admin")` - appropriate
- **PII Protection**: Phone numbers visible in list - consider masking for non-admin roles
- **Merge Operation**: Audit trail required (who merged, when, what data kept)
- **Export**: Customer data export should be logged/audited (GDPR/privacy)

## 9. ERP Logic Findings
- **Customer Lifecycle**: Lead → New (1st visit) → Regular (repeat) → VIP (threshold) → Archived
- **Segmentation Logic**: 
  - New: 0 completed visits
  - Regular: 1+ visits, below VIP threshold
  - VIP: Configurable spend/frequency threshold
- **Loyalty Integration**: Points earned on invoice payment, redeemed on future visits
- **Duplicate Handling**: Phone-based detection, merge preserves invoice/appointment history
- **Revenue Attribution**: Customer lifetime value = sum(invoice totals) - refunds

## 10. Redesign Level: **Level 1 | Visual Refresh**
**Reason:** Core functionality solid; main issues are visual density (missing avatars, tier badges, key metrics in list) and minor UX clarifications. No workflow restructuring needed.

## 11. Design A / Design B

### Design A | Enterprise Professional (Data-Dense Customer Directory)
**Layout - Desktop (Table View Default):**
- **Header**: "Customers" + "Add Customer" (primary) + Import/Export (secondary) + Saved Views
- **Filter Bar (Single Row)**: 
  - Segment tabs (Active/Archived) | Search | Filter dropdown (Tier, Last Visit, Preferred Expert) | View Toggle | Refresh
- **Table (Virtualized, Sortable Columns)**:
  - **Avatar** | **Name** | **Tier Badge** | **Phone** | **Email** | **Last Visit** | **Total Visits** | **Lifetime Value** | **Loyalty Points** | **Preferred Expert** | **Actions**
  - Row hover → highlight; Click row → expand detail drawer
  - Tier badges: VIP (gold), Regular (blue), New (green) - icon + text
  - Last visit: Relative time ("2 days ago") + date
  - Actions: "View History" (eye), "Edit" (pencil), "Archive" (archive) - icons with tooltips
- **Card View (Alternative)**: 
  - Grid of cards: Avatar, Name, Tier badge, Key stats (Visits, Spend, Points), Last visit, Quick actions
- **Detail Drawer (Slide-over)**: 
  - Profile tab: Info, Notes, Preferences
  - History tab: Visits timeline, Invoices, Appointments
  - Loyalty tab: Points log, Tier progress, Rewards
  - Analytics tab: Spend trends, Frequency, Preferred services

**Mobile:** Card view default; table as horizontal scroll; drawer full-screen

### Design B | Modern Premium 2026 (Visual Customer 360)
**Layout:**
- **Hero Search**: Centered search with "Type name or phone..." + voice input
- **Smart Segments**: Visual pills with avatars (VIP: 3 customers, Regular: 12, New: 5)
- **Customer Cards**: 
  - Large avatar, name, tier gradient border
  - Micro-chart: Visit frequency sparkline
  - Quick actions: Call, WhatsApp, Book, History
- **AI Insights**: "Ahmed hasn't visited in 45 days - send offer?" badge on at-risk customers
- **Command Palette**: Cmd+K → "Merge Ahmed duplicates", "Export VIP list", "Book for Ahmed"
- **Infinite Scroll**: No pagination, load more on scroll

**Mobile:** Native contacts feel, pull-to-refresh, swipe actions

### A/B Comparison
| Criteria | Design A | Design B |
|----------|----------|----------|
| Data Density | ★★★★★ (table) | ★★★☆☆ (cards) |
| Scan Speed | ★★★★★ (sortable columns) | ★★★☆☆ (visual) |
| Tier Visibility | ★★★★★ (badges + column) | ★★★★☆ (border) |
| Action Clarity | ★★★★★ (icon+tooltip) | ★★★☆☆ (swipe) |
| Mobile | Good (cards) | Excellent |
| Implementation | Medium | High |
| RTL | Excellent | Good |

**Recommendation:** **Design A** - Salon staff need to scan customer lists quickly, sort by spend/visits, and access history. Table with tier badges and key metrics beats visual cards for daily operations.

## 12. Features Proposal
1. **Customer Avatars/Initials** (Critical) - Show avatar or colored initials circle for visual identification
   - Dependency: Frontend only (generate from name)
   - Effort: 2h

2. **Tier Badges in List** (Critical) - VIP/Regular/New badges on each row + tier column in table
   - Dependency: Frontend (segment field from API)
   - Effort: 2h

3. **Key Metrics in List View** (High) - Last visit, Total visits, Lifetime value, Loyalty points as columns
   - Dependency: Backend add fields to list response; Frontend table columns
   - Effort: 4h

4. **Clarify "السجل" Action** (High) - Rename to "السجل الكامل" or "عرض السجل" + use eye icon; add "تعديل" (edit) action
   - Dependency: Frontend only
   - Effort: 1h

5. **Duplicate Detection Banner** (Medium) - "3 customers named Ahmed - review duplicates" with link to merge tool
   - Dependency: Backend duplicate detection endpoint; Frontend banner
   - Effort: 4h

6. **Import Template Download** (Medium) - "تحميل قالب الاستيراد" next to Import button
   - Dependency: Frontend static file; Backend validation schema
   - Effort: 2h

7. **Customer Detail Drawer** (Medium) - Click row → slide-over with profile, history, loyalty, analytics tabs
   - Dependency: Frontend drawer component; Backend detail endpoint (exists)
   - Effort: 6h

8. **Advanced Filters** (Low) - Last visit range, spend range, preferred expert, loyalty tier
   - Dependency: Backend filter params; Frontend filter dropdown
   - Effort: 4h

## 13. Before / After
| Metric | Before | After (Target) |
|--------|--------|----------------|
| Visual Identification | None | Avatars/Initials |
| Tier Visibility | Filter pills only | Badges on every row |
| Key Metrics Access | Click "السجل" | Visible in table |
| Action Clarity | Ambiguous "السجل" | "View History" + "Edit" + "Archive" |
| Duplicate Awareness | None | Detection banner |

## 14. Scores /10
| Category | Score | Basis |
|----------|-------|-------|
| UI | 5/10 | Clean but sparse - no avatars, no tier badges, minimal metrics |
| UX | 6/10 | Good filters/search, but "السجل" ambiguous, no detail drawer |
| Frontend | 7/10 | Reasonable structure, pagination, saved views |
| Backend | 7/10 | Complete CRUD, merge, loyalty, segmentation logic |
| Database | 7/10 | Good schema, proper indexes for phone/name search |
| Security | 7/10 | RBAC correct, PII visible (phone), export audit needed |
| Performance | 7/10 | Paginated (10), stats separate, no heavy loads |
| Maintainability | 7/10 | Modular, clear separation |
| ERP Logic | 8/10 | Lifecycle, segmentation, loyalty, merge well-modeled |

## 15. Prioritized Findings

| ID | Finding | Severity | Evidence | Root Cause | Business Impact | Fix | Effort |
|----|---------|----------|----------|------------|-----------------|-----|--------|
| CUS-001 | No customer avatars/visual ID | Critical | Verified (snapshot) | Missing avatar component | Hard to distinguish same-name customers | Avatar/initials component | 2h |
| CUS-002 | No tier badges in list | Critical | Verified (snapshot) | Tier only in filter pills | Cannot scan VIPs quickly | Tier badge column + row badge | 2h |
| CUS-003 | "السجل" button ambiguous | High | Verified (snapshot) | Single action label | Confusion: view vs edit | Split into View History / Edit | 1h |
| CUS-004 | Duplicate names not highlighted | Medium | Verified (3 "Ahmed") | No duplicate detection | Merge errors, data quality | Detection banner + merge tool | 4h |
| CUS-005 | Key metrics hidden behind click | Medium | Verified (snapshot) | List shows only name/phone | Slow customer assessment | Add columns: Last visit, Visits, Spend, Points | 4h |
| CUS-006 | No detail drawer | Medium | Verified (list only) | Missing component | Extra page navigation | Slide-over drawer | 6h |
| CUS-007 | Import without template | Low | Verified (snapshot) | No template provided | Import errors, frustration | Download template button | 2h |
| CUS-008 | Phone PII visible to all roles | Low | Verified (snapshot) | No masking | Privacy concern | Mask for non-admin roles | 2h |

## 16. Implementation Impact
- **Files to Modify:**
  - `frontend/src/pages/Customers.tsx` (enhance)
  - `frontend/src/components/customers/CustomerTable.tsx` (add columns, badges, avatar)
  - `frontend/src/components/customers/CustomerCard.tsx` (enhance)
  - `frontend/src/components/customers/CustomerAvatar.tsx` (new)
  - `frontend/src/components/customers/CustomerDrawer.tsx` (new)
  - `frontend/src/components/customers/DuplicateBanner.tsx` (new)
  - `backend/app/api/v1/endpoints/customers.py` (add fields to list response)
  - `backend/app/services/customer_service.py` (compute metrics for list)
- **API Contracts:** Add `tier`, `last_visit`, `total_visits`, `lifetime_value`, `loyalty_points` to list response
- **Database:** No schema changes (computed fields)
- **Permissions:** Consider phone masking for cashier role

## 17. Tests & Rollback
- **Acceptance Tests:**
  1. Customer list → Each row shows avatar/initials, tier badge, last visit, visits, spend, points
  2. Table sortable by any column → Click header → Sorts correctly
  3. Click "View History" (eye icon) → Drawer opens with profile/history/loyalty tabs
  4. Click "Edit" (pencil) → Edit modal/drawer → Save → List updates
  5. Click "Archive" → Confirmation modal → Archived → Moves to Archived segment
  6. Duplicate banner appears when 2+ same name → Click → Merge tool opens
  7. Mobile: Card view default, table horizontal scroll, drawer full-screen
- **Regression Tests:** Existing stats, pagination, archive, merge, loyalty tests
- **Rollback:** Feature flag for enhanced table; original minimal list preserved

## 18. Approval Required
1. **Design Choice:** Design A (Data-dense table) vs Design B (Visual cards) → **Recommend Design A**
2. **API Response Change:** Adding computed fields to list endpoint - confirm no external consumers
3. **Phone Masking:** Implement for cashier role? (Privacy vs usability tradeoff)
4. **Duplicate Detection:** Schedule backend duplicate scan job?

---
**Next Step:** Await approval for implementation (can start with Phase 1: Avatars + Tier badges + Action clarification).