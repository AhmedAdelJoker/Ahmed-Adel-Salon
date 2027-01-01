# Project Discovery Report - Salon Management Pro ERP

## 1. Project Overview
- **Project Name:** Salon Management Pro ERP
- **Type:** Salon/Barbershop Management System (not UPVC manufacturing as mentioned in audit prompt)
- **Architecture:** React (Frontend) + FastAPI/Python (Backend) + SQLite/PostgreSQL (Database)
- **Language:** Arabic RTL primary, English secondary
- **Deployment:** Local development (localhost:5173 frontend, localhost:8000 backend)
- **Authentication:** JWT with refresh tokens, mandatory 2FA for owner/admin/manager roles

## 2. Technology Stack

### Frontend
- **Framework:** React 18+ with TypeScript
- **Build Tool:** Vite 5+ (strictPort: 5173)
- **Styling:** Custom CSS with design tokens (`frontend/src/styles/tokens.css`), Tailwind-like utilities
- **State Management:** React Context + Hooks (no Redux/Zustand visible)
- **Data Fetching:** Custom API client (likely Axios-based)
- **Routing:** React Router v6
- **Testing:** Vitest + React Testing Library
- **UI Components:** Custom component library (shadcn/ui inspired)
- **Real-time:** WebSocket for notifications

### Backend
- **Framework:** FastAPI (Python 3.12+)
- **ORM:** SQLAlchemy 2.0 (async)
- **Database:** SQLite (dev) / PostgreSQL (prod) with Alembic migrations
- **Authentication:** JWT (Argon2id password hashing), TOTP 2FA
- **Task Queue:** APScheduler (background jobs)
- **Real-time:** WebSocket manager (single-process or Redis-backed)
- **Validation:** Pydantic v2
- **Testing:** Pytest with extensive test suite (200+ test files)

### Infrastructure
- **Process Management:** Custom `run.ps1` / `stop.ps1` scripts
- **Database Migrations:** Alembic (auto-run on startup via `migrate_on_startup`)
- **Seeding:** `seed_data()` on startup (creates admin + demo data)
- **File Storage:** Local filesystem with organized upload directories
- **Logging:** Structured logging with request IDs

## 3. Module/Page Inventory

| Page | Path | Primary Users | Status |
|------|------|---------------|--------|
| Owner Dashboard | `/owner` | Owner, Admin, Manager | ✅ Audited |
| POS (Point of Sale) | `/pos` | Cashier, Manager, Owner | ✅ Audited |
| Reception Board | `/reception-board` | Receptionist, Cashier, Barber | ✅ Audited |
| Appointments | `/appointments` | Receptionist, Cashier, Barber, Manager | ✅ Audited |
| Customers | `/customers` | Receptionist, Cashier, Accountant, Manager | ✅ Audited |
| Invoices | `/invoices` | Cashier, Accountant, Manager, Owner | ✅ Audited |
| Approvals Center | `/approvals` | Manager, Owner, Admin, Accountant | ✅ Audited |

**Additional Pages Discovered (from navigation):**
- Inventory (`/inventory` or `/warehouse`)
- Settings (`/settings`)
- Reports/Analytics
- HR/Employee Management
- Payroll
- Expenses
- Loyalty
- Public Site (separate `public-site` folder)

## 4. User Roles & Permissions

| Role | Arabic | Permissions Scope |
|------|--------|-------------------|
| `owner` | المالك | Full system access, all approvals, payroll, settings |
| `admin` | مدير النظام | Near-full access, user management, system config |
| `manager` | مدير | Operational approvals, reports, staff management |
| `accountant` | محاسب | Financial reports, invoices, expenses, approvals |
| `cashier` | كاشير | POS, appointments, customers, basic invoices |
| `barber` | حلاق | Own appointments, schedule, commissions |

**Role Hierarchy:** owner > admin > manager > accountant/cashier/barber

## 5. Key Business Workflows

### 5.1 POS Sales Flow
1. Cashier opens shift → `POST /api/v1/pos-shifts/open`
2. Add services/products to cart → Client-side
3. Select customer (optional) → Search/create
4. Process payment (multi-method) → `POST /api/v1/pos/sell` (idempotent)
5. Invoice created automatically → `invoices` + `invoice_items` + `payments`
6. Inventory decremented → `inventory_log` entries
7. Commission calculated → Stored on `invoice_items`
8. Close shift → Reconciliation → Settlement → Approval

### 5.2 Appointment Booking Flow
1. Receptionist/Client books → `POST /api/v1/appointments`
2. Conflict detection (employee, time, resource)
3. Status: `scheduled` → `confirmed` (reminder sent)
4. Check-in at reception → `in_service`
5. Service completion → `at_cashier`
6. Payment → `completed` + Invoice generation
7. Reminders: 24h & 2h via WhatsApp (scheduler)

### 5.3 Walk-in / Reception Flow
1. Walk-in arrives → Added to `walk_in_queue` with sequence number
2. Waitlist management → Estimated wait times
3. Called by expert → `in_service`
4. Payment at cashier → `at_cashier` → `completed`

### 5.4 Maker-Checker Approval Flow
1. Requester (cashier) submits: Invoice void/refund, Expense > threshold, Discount override
2. Creates `approval_request` with `pending` status + SLA deadline
3. Appears in Approvals Center for Manager/Owner/Admin
4. Approver reviews context → Approve (with notes) or Reject (mandatory reason)
5. Action executed + Audit trail in `approval_requests`
6. SLA escalation if overdue (daily scheduler)

### 5.5 Customer Lifecycle
1. New customer (walk-in or booking) → `segment: new`
2. First completed visit → `segment: regular`
3. Spend/frequency threshold met → `segment: vip`
4. Loyalty points earned on payments → Tier upgrades
5. Archive (soft delete) → `archived_at` timestamp
6. Merge duplicates → Preserves history

## 6. Database Schema Highlights

### Core Tables
- **Users & Auth:** `users`, `user_totp`, `refresh_tokens`, `audit_logs`
- **Business:** `business_settings`, `branches`, `public_site_content`
- **HR:** `employees`, `employee_attendance`, `employee_vacations`, `payroll_periods`, `salary_discharges`
- **Catalog:** `services`, `service_categories`, `products`, `offers`, `inventory_log`
- **Operations:** `appointments`, `walk_in_queue`, `pos_shifts`, `cashbox_accounts`, `cashbox_settlements`
- **Financial:** `invoices`, `invoice_items`, `payments`, `expenses`, `expense_categories`, `daily_rollup`
- **CRM:** `customers`, `customer_loyalty`, `loyalty_tiers`, `appointment_templates`
- **Governance:** `approval_requests`, `invoice_modifications`, `discount_authorizations`, `saved_views`

### Key Design Patterns
- **Soft Deletes:** `archived_at` / `deleted_at` timestamps
- **Audit Trail:** `inventory_log` for stock, `approval_requests` for governance
- **Idempotency:** `idempotency_key` on mutating endpoints
- **Multi-tenancy Ready:** `branch_id` on most operational tables
- **Timezone Awareness:** `salon_timezone` (Africa/Cairo) for all wall-clock operations

## 7. API Architecture

### Structure
```
/api/v1/
  ├── auth/           # Login, logout, refresh, 2FA, register
  ├── users/          # User management, roles, permissions
  ├── business/       # Settings, branches, public site
  ├── employees/      # HR, attendance, payroll, onboarding
  ├── services/       # Catalog, categories, pricing
  ├── products/       # Inventory, stock, categories
  ├── appointments/   # Booking, calendar, waitlist, templates
  ├── walk_in_queue/  # Reception queue management
  ├── pos/            # Sales, shifts, cashbox
  ├── invoices/       # Invoice CRUD, archive, modifications
  ├── customers/      # CRM, loyalty, segments, merge
  ├── expenses/       # Expense management, approvals, recurring
  ├── payroll/        # Periods, discharges, signatures
  ├── approvals/      # Unified approval queue
  ├── reports/        # Financial, operational, scheduled
  ├── notifications/  # WebSocket, in-app, WhatsApp
  └── saved_views/    # Personalized filter presets
```

### Conventions
- **Pagination:** `page`, `page_size` (default 20, max 1000)
- **Filtering:** Query params (`status`, `date_from`, `date_to`, `segment`)
- **Sorting:** `sort=field`, `order=asc|desc`
- **Envelope Responses:** `{ data: [], meta: { total, page, page_size } }`
- **Error Format:** `{ detail: "Arabic message", code: "ERROR_CODE" }`
- **Idempotency:** `Idempotency-Key` header for POST/PATCH

## 8. Security Posture

### Implemented
- ✅ Argon2id password hashing (OWASP baseline)
- ✅ JWT with short-lived access (1h) + refresh (7d)
- ✅ Mandatory TOTP 2FA for owner/admin/manager (7-day grace)
- ✅ Account lockout (5 attempts, 15-min lockout)
- ✅ Rate limiting (per-endpoint, in-memory/Redis)
- ✅ RBAC on all endpoints (`require_roles`)
- ✅ Maker-checker for sensitive operations
- ✅ Audit logging on financial/governance actions
- ✅ Security headers (CSP, HSTS, COOP, CORP)
- ✅ CORS restricted to localhost:5173
- ✅ Input validation (Pydantic)
- ✅ SQL injection prevention (SQLAlchemy ORM)

### Gaps/Concerns
- ⚠️ No penetration testing evidence
- ⚠️ Dependency scanning not visible in CI
- ⚠️ Secret rotation strategy (SECRET_KEY rotation breaks TOTP seeds)
- ⚠️ File upload validation (type, size, malware scan)
- ⚠️ CSP allows `http://localhost:8000` for images (dev only)

## 9. Performance Baseline

### Observed Metrics (from browser audit)
- **Page Load Network Requests:** ~100 per page (includes WS, polling, static assets)
- **API Response Times:** Not measured (no load test)
- **Bundle Size:** Not measured
- **Database:** SQLite (dev) - no query plan analysis

### Known Optimization Opportunities
1. **Catalog Loading:** POS/Appointments load 1000+ services/products/employees upfront
2. **N+1 Queries:** Dashboard makes 5+ parallel API calls
3. **Missing Indexes:** Composite indexes on `appointments`, `invoices`, `approval_requests`
4. **No Caching:** No Redis cache for reference data (services, employees, categories)
5. **No Virtualization:** Large lists (500 appointments, 1000 products) rendered without windowing

## 10. Redesign Priority Matrix

| Page | Redesign Level | Critical Issues | Recommended Phase |
|------|----------------|-----------------|-------------------|
| **POS** | Level 2 | Shift closed no CTA, Cart hidden, 4000 records upfront | **Phase 1** |
| **Approvals** | Level 2 | Empty state useless, No decision UI, 6 fragmented tabs | **Phase 1** |
| **Owner Dashboard** | Level 2 | -100% KPIs, Alerts buried, No drill-down | **Phase 1** |
| **Reception Board** | Level 2 | Empty state, No pipeline viz, Walk-in buried | **Phase 2** |
| **Appointments** | Level 2 | Filter overload, No detail drawer, No bulk actions | **Phase 2** |
| **Invoices** | Level 1 | Missing amount/date/status columns | **Phase 2** |
| **Customers** | Level 1 | No avatars, No tier badges, Ambiguous actions | **Phase 3** |

## 11. Cross-Cutting Technical Debt

### Frontend
1. **API Client:** No request deduplication, no caching layer (React Query/TanStack Query recommended)
2. **State Management:** Prop drilling in complex pages; Context overuse
3. **Component Library:** Inconsistent patterns; no Storybook/docs
4. **Design Tokens:** Defined in CSS but not consumed systematically
5. **Accessibility:** Color-only state indicators, missing ARIA, no focus management
6. **Internationalization:** Hardcoded Arabic strings; no i18n framework

### Backend
1. **Service Layer:** Some business logic in endpoints; inconsistent separation
2. **Validation:** Duplicate validation in Pydantic schemas and service layer
3. **Error Handling:** Inconsistent error codes; some internal errors leak to client
4. **Background Jobs:** APScheduler in-process; no distributed lock for multi-replica
5. **Observability:** Structured logs but no metrics/tracing (Prometheus/OpenTelemetry)

### Database
1. **Indexes:** Missing composite indexes on high-query tables
2. **Migrations:** Some migrations not idempotent; manual intervention noted
3. **Partitioning:** `daily_rollup` and `inventory_log` will grow large - no partitioning strategy
4. **Audit Trail:** `audit_logs` table exists but not consistently populated

## 12. Quick Wins (Immediate, Low Risk)

| Item | Effort | Impact |
|------|--------|--------|
| Add composite DB indexes | 2h | Query performance |
| Fix Owner Dashboard -100% KPI bug | 2h | Data credibility |
| POS "Open Shift" banner | 2h | Workflow unblock |
| Approvals smart empty state | 2h | Approver onboarding |
| Customer avatar/initials | 2h | Visual identification |
| Invoice amount/date columns | 3h | Data visibility |
| Consolidate Approvals tabs (6→3) | 2h | Navigation clarity |
| Add SLA urgency badges | 3h | SLA compliance |
| Keyboard shortcuts overlay (all pages) | 4h | Power user speed |
| Phone masking for cashier role | 2h | Privacy compliance |

## 13. Strategic Recommendations

### Architecture
1. **Adopt TanStack Query** for server state management (caching, deduplication, optimistic updates)
2. **Introduce Design System** with Storybook (consume `tokens.css` systematically)
3. **Implement i18n** (react-i18next) for Arabic/English + future languages
4. **Add OpenTelemetry** for distributed tracing (frontend + backend)
5. **Migrate Background Jobs** to Celery/Redis for horizontal scaling

### Process
1. **Establish Definition of Done** including: tests, accessibility, RTL, performance budget
2. **Design Review Gate** before implementation (as per MASTER prompt)
3. **Automated Visual Regression** (Playwright + pixelmatch)
4. **Load Testing** in CI for critical endpoints (POS sell, Appointments, Approvals)

### Product
1. **Unified Notification Center** (in-app + WhatsApp + Email preferences)
2. **Advanced Reporting Builder** (drag-drop, scheduled, multi-format)
3. **Mobile PWA** for cashiers/barbers (offline-capable POS)
4. **Multi-branch Dashboard** (roll-up + drill-down)

## 14. Audit Artifacts Created

| File | Description |
|------|-------------|
| `PAGE_AUDITS/owner-dashboard.md` | Owner Dashboard detailed audit |
| `PAGE_AUDITS/pos.md` | POS detailed audit |
| `PAGE_AUDITS/reception-board.md` | Reception Board detailed audit |
| `PAGE_AUDITS/appointments.md` | Appointments detailed audit |
| `PAGE_AUDITS/customers.md` | Customers detailed audit |
| `PAGE_AUDITS/invoices.md` | Invoices detailed audit |
| `PAGE_AUDITS/approvals.md` | Approvals Center detailed audit |
| `PROJECT_DISCOVERY.md` | This file |

## 15. Next Steps (Per MASTER Prompt)

1. ✅ **Discovery Complete** - Project mapped, pages audited
2. ⏳ **Architecture Audit** - Deep dive into boundaries, dependencies, tech debt
3. ⏳ **Page-by-Page Audit** - **COMPLETED** for 7 core pages
4. ⏳ **Security & Performance** - Requires load test, penetration test authorization
5. ⏳ **Database & ERP Logic** - Schema review, business logic verification
6. ⏳ **Redesign Proposals** - **COMPLETED** (Design A/B for each page)
7. ⏳ **Consolidated Report & Roadmap** - This document + prioritization
8. ⏳ **Approval Gate** - **AWAITING USER APPROVAL** for Phase 1 implementation
9. ⏳ **Controlled Implementation** - After approval only
10. ⏳ **Regression & Verification** - Post-implementation

---

**Status:** Discovery & Page Audits complete. Awaiting approval to proceed with Phase 1 implementation (POS, Approvals, Owner Dashboard critical fixes).