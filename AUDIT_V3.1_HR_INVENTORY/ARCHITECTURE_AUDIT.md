# ARCHITECTURE AUDIT — عرضي

> READ-ONLY.

---

## 1) النمط العام

- **Frontend:** React SPA + React Query (جزئياً) + React Router + i18next + Tailwind/shadcn.
- **Backend:** FastAPI routers مقسّمة (facade pattern) + services + SQLAlchemy + Pydantic schemas.
- **طبقات واضحة:** endpoints (parse+authorize) → services (decide+write) → models.

---

## 2) خريطة الاعتماديات (الصفحات الست)

| الصفحة | Frontend feature | Backend endpoints | Services |
|--------|------------------|-------------------|----------|
| Customers Archive | `features/customers`, `operational-reports` | `customers_archive`, `customers_bulk`, `exports` | — |
| Invoices Archive | `features/invoice-archive` | `invoices` | `expense_governance` |
| Manager HR | `features/hr` | `employees`, `employee_documents`, `saved_views` | `services/hr/employee_service` |
| HR Archive | `features/hr` | `employees` | `services/hr/employee_service` |
| Attendance | `features/attendance` | `barber_presence_*`, `attendance`, `saved_views` | `attendance_service`, `absence_service` |
| Inventory | `features/inventory` | `products_*` | `_inventory_common` |

---

## 3) نقاط القوة المعمارية

- ✅ **facade routers** (barber_presence.py يجمع board/analytics/leaves/penalties/register/imports) — تنظيم نظيف.
- ✅ **service boundary** للموظف (`employee_service.py`) — قابل للاختبار دون إقلاع router.
- ✅ **`_inventory_common`** يجمع `MANAGEMENT_ROLES`/`_require_management`/`ensure_entity_version`/`_unit_cost_of`.
- ✅ **`ensure_page_access`** يزامن صلاحيات الواجهة مع API (revocations).
- ✅ **camelCase aliases** في schemas (توحيد الشكل بين backend/frontend).

---

## 4) المشاكل المعمارية

### 🟡 عدم اتساق إدارة الحالة (Frontend)
- بعض الصفحات تستخدم **React Query** (HR, Attendance, Inventory list) وبعضها **useState + api مباشر** (Customers Archive, Invoice Archive, Inventory insights).
- **الأثر:** نداءات مكررة (StrictMode)، غياب dedupe/caching موحد، منطق refresh متكرر.
- **التوصية:** توحيد على React Query مع `staleTime`/`queryKey` موحدة.

### 🟡 i18n غير مطبق بشكل كامل
- `features/invoice-archive` لا يستخدم i18n إطلاقاً؛ HR/Attendance مفاتيح ناقصة.
- **التوصية:** توحيد الترجمة + اختبار parity في CI.

### 🟢 بعض المنطق مكرر
- `getApiErrorMessage`/`loadErrorMessage`/`apiErrorDetail` — ثلاثة أدوات لأهداف متشابهة.
- **التوصية:** توحيد (اختياري).

---

## 5) الأمان المعماري

- ✅ بوابات `require_*` مركزية في `deps.py`.
- ✅ `ensure_page_access` يزامن UI/API.
- ✅ `can_access` (rbac) للـ hierarchy.
- 🟢 مراجعة: بعض الـ endpoints تستخدم `require_any_staff` ثم تفحص الدور داخلياً (leaves/penalties) — يعمل لكن كان الأفضل بوابة أصرح.

---

## 6) الأداء المعماري

- ✅ React Query في أغلب القراءات الحساسة.
- ✅ `compute_roster_stats` استعلام واحد.
- ✅ `_work_days_by_employee` استعلام واحد (بدل per-employee).
- 🟡 `useInventoryInsights` + `useInvoiceArchive` + `CustomerArchive` جلب مباشر → نداءات مكررة.

---

## 7) التوصيات المعمارية (💡)

1. توحيد **React Query** عبر الصفحات الست.
2. توحيد **i18n** + parity test.
3. توحيد أدوات أخطاء API.
4. بوابات أصرح لـ leaves/penalties (بدل فحص داخلي).

---

## 8) الحكم

> معمارية **نضجة ومنظمة** (facade + service + rbac مركزي). المشاكل الرئيسيّة: **اتساق إدارة الحالة** و**اكتمال i18n** — كلاهما قابل للإصلاح دون إعادة بناء.
