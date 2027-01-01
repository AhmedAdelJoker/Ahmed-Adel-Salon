# PROJECT DISCOVERY — Salon Management Pro

> READ-ONLY. اكتُشف أثناء تدقيق الصفحات الست.

---

## 1) نظرة عامة

| البند | القيمة |
|-------|--------|
| المشروع | Salon Management Pro — نظام ERP لصالات الحلاقة/التجميل |
| الواجهة | React + TypeScript + Vite (dev :5173)، RTL عربي + English، Tailwind + shadcn/Radix |
| الخادم | FastAPI + SQLAlchemy + SQLite/PostgreSQL (uvicorn :8000) |
| المصادقة | JWT (OAuth2PasswordRequestForm) + أدوار + `permissions` لكل مستخدم |
| الوقت | Salon-local clock (`app.core.clock`) — `Africa/Cairo`، تخزين UTC |
| الفتح | `AUDIT → REPORT → APPROVAL → IMPLEMENT → TEST → REPORT → STOP` |

---

## 2) هيكلFrontend

```
frontend/src/
├── app/route-registry.tsx      ← المسارات + الأدوار + permissionCategory
├── pages/
│   ├── owner/    CustomerArchive.tsx
│   ├── manager/  HRManagement.tsx, EmployeeArchive.tsx, EmployeeProfile.tsx, AttendanceManagement.tsx
│   └── cashier/  InvoiceArchive.tsx, Inventory.tsx
├── features/
│   ├── hr/            (hooks, api, components)
│   ├── attendance/    (hooks, api, components, utils)
│   ├── inventory/     (hooks, components, design-tokens, insights, print)
│   ├── invoice-archive/ (hooks, components)
│   ├── inventory-archive/
│   ├── customers/
│   └── operational-reports/ (SavedViewsMenu)
├── components/ (ui/, shared/)
├── context/ (Auth, Salon, UI, Socket, Preferences)
├── services/ (api, apiAdapter, exportService)
├── hooks/ (useApi.ts)
└── i18n/ (locales ar/en: common, owner, invoices, ...)
```

---

## 3) هيكلBackend

```
backend/app/
├── api/deps.py          ← بوابات require_* + ensure_page_access
├── api/v1/endpoints/
│   ├── employees.py + services/hr/employee_service.py
│   ├── customers_archive.py, customers_bulk.py
│   ├── invoices.py + services/expense_governance.py
│   ├── products_*.py + _inventory_common.py
│   ├── barber_presence_*.py + attendance.py + services/attendance_service.py
│   ├── employee_documents.py, payroll.py, saved_views.py, exports.py
│   └── ...
├── models/ (employee, customer, invoice, product, month_closure, ...)
├── schemas/ (pydantic, camelCase aliases)
├── core/ (clock, rbac, security, rate_limit, upload_security, audit)
└── services/ (attendance, absence, hr, notification, ...)
```

---

## 4) الصفحات المدقوقة (6)

انظر `README.md` للجدول الكامل. جميعها تعمل (HTTP 200) وظيفياً.

---

## 5)他发现 (اكتشافات رئيسية)

- ✅ بوابات صلاحيات **متينة وموثقة** (`require_*` + تعليقات policy).
- ✅ **Optimistic locking** + **audit atomic** + **rate limiting** + **PIN** + **idempotency**.
- ✅ **Salon-local time** يحل انزلاق UTC في التجميع الشهري/الحضور.
- 🟠 **i18n غير مكتمل** (50+ مفتاح ناقص في HR/Attendance).
- 🟠 **أرشيف الفواتير بلا i18n** (hardcoded AR).
- 🔴 **PII + ثغرة حذف** في أرشيف العملاء.
- 🟡 **نداءات مكررة** (معظمها StrictMode dev).

---

## 6) الحالة (Dirty Repo)

- مستودعك **dirty** بكثير من الملفات المعدلة/الجديدة — **لم يتم** reset/checkout/حذف أي شيء.
- كل مخرجات هذا التدقيق في `AUDIT_V3.1_HR_INVENTORY/` (تقارير + evidence).

---

## 7) الوثائق ذات الصلة

- `AUDIT_V3.1/`, `AUDIT_V3.1_MANAGER_SETTINGS/`, `PROJECT_DISCOVERY.md` (جذر)، `MODERNIZATION_ROADMAP.md` (جذر)، `DESIGN.md`.
- هذه الحزمة: `AUDIT_V3.1_HR_INVENTORY/`.
