# Page Audit: Owner Dashboard (لوحة القيادة)

## 1. Page Identity
- **Name:** Owner Dashboard / التقارير الإحصائية
- **Path:** `/owner`
- **Function:** Executive dashboard for salon owner/manager showing KPIs, revenue analytics, alerts, and operational summaries
- **Target Users:** Owner, Admin, Manager (role: owner, admin, manager)
- **Related Files:** 
  - Frontend: `frontend/src/pages/OwnerDashboard.tsx`, `frontend/src/components/owner/*`
  - Backend: `backend/app/api/v1/endpoints/owner.py`, `backend/app/services/owner_service.py`
  - API: `/api/v1/owner/*` (dashboard-stats, operating-summary, alerts, owner-cockpit)

## 2. Dependency Map
```
Components → APIs → Services → Tables → Permissions → Tests
OwnerDashboard.tsx → GET /api/v1/owner/dashboard-stats → owner_service.get_dashboard_stats → daily_rollup, invoices, appointments → require_roles("owner", "admin", "manager") → test_owner_operating_summary.py
OwnerDashboard.tsx → GET /api/v1/owner/operating-summary → owner_service.get_operating_summary → invoices, pos_shifts, cashbox → require_roles("owner", "admin", "manager") → test_owner_cockpit_hardening.py
OwnerDashboard.tsx → GET /api/v1/owner/alerts → owner_service.get_alerts → pos_shifts, cashbox_settlements → require_roles("owner", "admin", "manager") → test_owner_alerts.py
```

## 3. Current State (AS-IS)
**Visual Layout:**
- Header: "أهلاً بك، owner touches admin" with period selector (هذا الأسبوع), saved views, export, refresh buttons
- Alert bar: 2 critical alerts (uncollected POS shift from 2026-12-06, 9 pending cashbox settlements with 4,878 EGP variance)
- KPI Cards Row: 
  - إيرادات الفترة: -100% / 0 ج.م
  - صافي الربح: -100% / 0 ج.م  
  - مواعيد الفترة: 1
  - الإشغال: 0%
- Revenue Flow Analysis: Segmented bar chart with dropdown (مناطق/خدمات/مكونات/فريق/وقت)
- Top Revenue Generator Table: "احمد عادل ابراهيم" as top performer
- Cancellation Rate: "مراجعة الحجوزات الملغاة" button
- Best Day in Period: "عرض التقارير التشغيلية" button
- New Customers This Week: "عرض العملاء" button
- Sidebar navigation: Dashboard, POS, Appointments, Customers, Inventory

**Data State:** Shows mostly zero/negative values (-100% revenue, 0 profit, 0% occupancy) indicating either no recent data or calculation issues.

## 4. UI/UX Findings

### Strengths:
- RTL Arabic layout properly implemented
- Clear visual hierarchy with KPI cards at top
- Alert system prominently displayed for actionable items
- Period selector for time-based analysis
- Quick navigation to related modules (reception, POS, customers)
- Dark mode toggle available
- Keyboard shortcuts accessible

### Issues:
1. **Critical - Misleading KPI Values**: Revenue shows "-100% 0 ج.م" and Profit "-100% 0 ج.م" - negative percentage with zero value is mathematically incorrect and confusing
2. **High - Empty State Handling**: "أفضل يوم في الفترة" and "عملاء جدد هذا الأسبوع" show buttons but likely no data
3. **Medium - Alert Density**: Two alerts in header bar may be missed; no severity color coding visible
4. **Medium - Chart Context Missing**: Revenue flow chart shows "مناطق" but no legend, axis labels, or data points visible in snapshot
5. **Low - Top Performer Table**: Only shows one name without metrics (revenue amount, appointment count, etc.)
6. **Low - Saved Views UX**: "عروض محفوظة" dropdown but unclear what views are saved
7. **Accessibility**: No visible focus indicators in snapshot; color contrast for -100% red text on light background needs verification

### RTL Specific:
- Arabic numbers (٠،١،٢) mixed with Western (0،100%) - should be consistent
- Text alignment appears correct for RTL
- Icon placement (chevrons, arrows) needs RTL mirroring verification

## 5. Frontend Findings
- **Component Structure**: Appears to use multiple child components (KPICards, RevenueChart, AlertsBar, TopPerformersTable)
- **State Management**: Period selection likely in local state or URL params
- **Data Fetching**: Multiple parallel API calls on load (dashboard-stats, operating-summary, alerts)
- **Performance**: 100 network requests on page load - seems high for a dashboard; possible N+1 or duplicate requests
- **Error Boundaries**: Not visible in snapshot; need to verify error handling for failed API calls
- **Memoization**: Unknown - need to check if KPI cards and chart use React.memo

## 6. Backend Findings
- **API Endpoints**: 
  - `GET /api/v1/owner/dashboard-stats?period=week` - returns KPI data
  - `GET /api/v1/owner/operating-summary?days=14` - returns 14-day trend
  - `GET /api/v1/owner/alerts?limit=4` - returns critical alerts
- **Business Logic**: 
  - Revenue calculation: appears to return 0 with -100% change (bug in calculation)
  - Alert generation: correctly identifies uncollected shifts and pending settlements
  - Period comparison: week-over-week calculation may have divide-by-zero bug
- **Performance**: Multiple queries per endpoint; daily_rollup table should be used for O(1) dashboard loads

## 7. Database Findings
- **Tables Involved**: `daily_rollup`, `invoices`, `pos_shifts`, `cashbox_settlements`, `appointments`, `customers`
- **Indexes**: Need composite indexes on (salon_date, branch_id) for daily_rollup
- **Query Patterns**: 
  - Dashboard stats: single-row lookup from daily_rollup (should be fast)
  - Operating summary: 14-row scan from daily_rollup
  - Alerts: queries on pos_shifts (closed, not collected) and cashbox_settlements (pending approval)
- **Data Integrity**: Negative percentage with zero value suggests division by zero in week-over-week calc

## 8. Security Findings
- **Authorization**: Endpoints protected by `require_roles("owner", "admin", "manager")` - correct
- **Data Exposure**: Dashboard shows financial totals - ensure branch scoping for multi-branch
- **Rate Limiting**: Dashboard endpoints should have stricter rate limits (expensive queries)
- **Audit Trail**: No visible audit logging for dashboard access

## 9. ERP Logic Findings
- **Revenue Recognition**: Dashboard shows 0 revenue but appointments exist (1 appointment in period) - disconnect between appointment completion and revenue recognition
- **POS Shift Collection**: Alert shows shift from 2026-12-06 uncollected (9 days old) - process gap in shift closure workflow
- **Cashbox Settlement**: 9 pending settlements with 4,878 EGP variance - approval bottleneck or process issue
- **Occupancy Calculation**: 0% with 1 appointment suggests occupancy only counts "checked-in" not "booked"

## 10. Redesign Level: **Level 2 | UX Redesign**
**Reason:** Core data display is functional but has critical calculation bugs (-100% on zero), misleading empty states, and poor alert visibility. Information architecture needs restructuring to prioritize actionable insights over raw metrics.

## 11. Design A / Design B

### Design A | Enterprise Professional (SAP Fiori / Dynamics 365 Inspired)
**Layout:**
- **Header Zone**: Page title + period selector + global actions (export, refresh, settings)
- **Alert Strip**: Full-width banner with severity-coded alerts (Critical/Warning/Info), dismissible, with direct action links
- **KPI Grid (4-column desktop, 2-column tablet, 1-column mobile)**:
  - Each KPI: Large value, trend sparkline, period comparison, unit label, drill-down link
  - Fix: Show "—" or "لا توجد بيانات" instead of "-100% 0"
  - Color coding: Green for positive, Red for negative, Gray for neutral
- **Primary Analytics Zone**: 
  - Revenue Trend: Line chart (14 days) with comparison to previous period
  - Occupancy Heatmap: Calendar view showing daily utilization
- **Secondary Analytics Zone** (collapsible):
  - Top Performers: Table with sortable columns (Name, Revenue, Appointments, Avg Ticket, Commission)
  - Revenue Breakdown: Stacked bar (Services vs Products vs Packages)
  - Cancellation Funnel: Visual funnel with rates
- **Quick Actions Footer**: "Open Shift", "New Appointment", "View Customers", "Run Report"

**Mobile:** Stacked cards, swipeable charts, bottom sheet for quick actions

### Design B | Modern Premium 2026 (SaaS Executive Dashboard)
**Layout:**
- **Hero Section**: Gradient background with 3 hero metrics (Revenue, Profit, Occupancy) in large typography
- **Smart Alert Cards**: Floating cards with micro-interactions, auto-dismiss after action
- **Interactive KPI Cards**: Hover/tap to expand into mini-chart + variance decomposition
- **Unified Analytics Canvas**: Single scrollable area with:
  - Revenue waterfall chart (starting balance → services → products → discounts → net)
  - Real-time occupancy gauge (circular progress)
  - AI Insight Cards: "Revenue down 12% vs last week - driven by 3 fewer walk-ins"
- **Collaborative Layer**: Annotation pins on charts, shareable snapshot links
- **Command Palette**: Cmd+K for instant navigation to any metric detail

**Mobile:** Progressive disclosure - hero metrics always visible, charts in accordion sections

### A/B Comparison
| Criteria | Design A | Design B |
|----------|----------|----------|
| Clarity | ★★★★★ | ★★★★☆ |
| Task Steps (check revenue) | 1 click | 0 clicks (hero) |
| Data Density | High | Medium |
| Performance (est.) | Fast (static charts) | Medium (interactive) |
| Extensibility | High (modular grid) | Medium (canvas) |
| Implementation Cost | Medium | High |
| RTL Suitability | Excellent | Good |

**Recommendation:** **Design A** - Better fits ERP daily-use requirements, lower risk, faster implementation, excellent RTL support. Design B's premium interactions add cost without proportional productivity gain for owner/manager daily workflow.

## 12. Features Proposal
1. **Fixed KPI Calculations** (Critical) - Fix divide-by-zero in period comparison; show "N/A" or "—" when baseline is zero
   - Dependency: Backend `owner_service.py` calculation logic
   - Effort: 2h

2. **Severity-Coded Alert System** (High) - Color-coded alert strip with direct action buttons
   - Dependency: Frontend AlertBanner component + backend alert severity field
   - Effort: 4h

3. **Drill-Down Navigation** (High) - Click KPI → filtered detail page (e.g., click Revenue → Invoices page filtered to period)
   - Dependency: Router params + saved views integration
   - Effort: 6h

4. **Occupancy Heatmap Calendar** (Medium) - Visual calendar showing daily booking density
   - Dependency: New backend endpoint `/api/v1/owner/occupancy-heatmap?month=YYYY-MM`
   - Effort: 8h

5. **Export Dashboard Snapshot** (Medium) - PDF/Excel export of current view with charts
   - Dependency: PDF generation service (already exists for reports)
   - Effort: 4h

6. **Real-time Updates via WebSocket** (Low) - Push updates for alerts and KPIs
   - Dependency: WebSocket infrastructure (exists), new subscription endpoints
   - Effort: 12h

## 13. Before / After
| Metric | Before | After (Target) |
|--------|--------|----------------|
| KPI Accuracy | Broken (-100% on 0) | Correct (N/A or %) |
| Alert Visibility | Low (header bar) | High (dedicated strip) |
| Time to Insight | ~30 sec (multiple clicks) | ~5 sec (hero + drill) |
| Mobile Usability | Poor (horizontal scroll) | Good (stacked cards) |
| Data Freshness | Manual refresh | Auto + manual |

## 14. Scores /10
| Category | Score | Basis |
|----------|-------|-------|
| UI | 5/10 | Functional but misleading KPIs, poor empty states |
| UX | 4/10 | Critical data bugs, low alert visibility, no drill-down |
| Frontend | 6/10 | Component structure OK, but 100 requests indicates issues |
| Backend | 5/10 | Calculation bugs, missing daily_rollup optimization |
| Database | 6/10 | Schema supports needs, missing composite indexes |
| Security | 7/10 | RBAC correct, missing rate limits on expensive endpoints |
| Performance | 4/10 | 100 requests on load, no caching strategy visible |
| Maintainability | 6/10 | Modular components but tight coupling to API shape |
| ERP Logic | 4/10 | Revenue/occupancy disconnect, stale alerts indicate process gaps |

## 15. Prioritized Findings

| ID | Finding | Severity | Evidence Status | Root Cause | Business Impact | Fix | Effort |
|----|---------|----------|-----------------|------------|-----------------|-----|--------|
| OWN-001 | KPI shows -100% on zero revenue | Critical | Verified (snapshot) | Divide by zero in week-over-week calc | Owner sees false alarm, loses trust | Fix calculation, show N/A | 2h |
| OWN-002 | 100 network requests on load | High | Verified (network count) | Possible N+1, duplicate fetches, no request deduplication | Slow load, server load | Implement request deduplication, React Query cache | 4h |
| OWN-003 | Alerts buried in header bar | High | Verified (snapshot) | UI design prioritizes KPIs over alerts | Missed uncollected shifts (9 days old!) | Dedicated alert strip with severity | 4h |
| OWN-004 | Revenue/Appointment disconnect | High | Verified (1 appt, 0 revenue) | Appointment completion not triggering revenue recognition | Financial underreporting | Fix appointment→invoice flow | 8h |
| OWN-005 | No drill-down from KPIs | Medium | Verified (snapshot) | Missing navigation integration | Extra clicks to investigate | Add onClick handlers to KPI cards | 3h |
| OWN-006 | Missing composite indexes on daily_rollup | Medium | Likely (schema review) | Schema evolution without index review | Slow dashboard queries at scale | Add (salon_date, branch_id) index | 1h |
| OWN-007 | Arabic/Western number mixing | Low | Verified (snapshot) | Inconsistent number formatting | Cognitive load for Arabic users | Unified Intl.NumberFormat('ar-EG') | 2h |
| OWN-008 | No rate limiting on dashboard endpoints | Low | Verified (config) | Missing rate limit config | Potential DoS via expensive queries | Add SETTINGS_WRITE_RATE_LIMIT | 1h |

## 16. Implementation Impact
- **Files to Modify:**
  - `frontend/src/pages/OwnerDashboard.tsx`
  - `frontend/src/components/owner/KPICard.tsx`
  - `frontend/src/components/owner/AlertStrip.tsx` (new)
  - `backend/app/services/owner_service.py`
  - `backend/app/api/v1/endpoints/owner.py`
  - `backend/alembic/versions/XXX_add_daily_rollup_indexes.py`
- **API Contracts:** Add `severity` field to alerts response; fix KPI response shape
- **Database:** New index on `daily_rollup(salon_date, branch_id)`
- **Permissions:** No changes needed

## 17. Tests & Rollback
- **Acceptance Tests:**
  1. Dashboard loads with zero data → KPIs show "—" not "-100%"
  2. Dashboard loads with data → KPIs show correct values and trends
  3. Critical alert (uncollected shift >7 days) → Red alert strip with "Collect Now" button
  4. Click Revenue KPI → Navigates to Invoices page filtered to period
  5. Mobile viewport → Stacked layout, no horizontal scroll
  6. RTL → Numbers in Arabic-Indic, icons mirrored
- **Regression Tests:** Existing dashboard stats, operating summary, alerts endpoint tests
- **Rollback:** Revert frontend page component; backend calculation fix is backward compatible (adds null check)

## 18. Approval Required
1. **Design Choice:** Approve Design A (Enterprise) vs Design B (Premium) → **Recommend Design A**
2. **Scope Confirmation:** Fix KPI calculations + Alert strip + Drill-down (Phase 1) vs Full redesign (Phase 2)
3. **API Contract Change:** Adding `severity` to alerts response - confirm no external consumers
4. **Index Migration:** Schedule `daily_rollup` index creation during low-traffic window

---
**Next Step:** Await approval to proceed with Phase 1 implementation (KPI fixes, Alert strip, Drill-down navigation).