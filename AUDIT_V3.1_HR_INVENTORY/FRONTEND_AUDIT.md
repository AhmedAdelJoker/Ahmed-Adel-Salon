# FRONTEND AUDIT — عرضي

> READ-ONLY. التفاصيل لكل صفحة في `PAGE_AUDITS/*.md` (قسم Frontend).

---

## 1) إدارة الحالة / الجلب

| الصفحة | الجلب | React Query؟ | نداءات مكررة |
|--------|-------|--------------|--------------|
| Customers Archive | `useState` + `api.get` | ❌ | 3× (CA-06) |
| Invoices Archive | `useState` + `api.get` | ❌ | 2× (IA-03) |
| Manager HR | `useHrData` (RQ) + useEffects | جزئي | 2× لكل من departments/expiring/contracts (HR-01) |
| HR Archive | `useEmployeesArchive` (useApi hook) | ✅ | لا |
| Attendance | `useAttendanceData` (RQ، 7 استعلامات) | ✅ | لا |
| Inventory | `useInventoryData` (RQ) + `useInventoryInsights` (مباشر) | جزئي | insights 2× (INV-02) |

**المشكلة:** عدم اتساق. بعض الصفحات RQ، بعض مباشر → نداءات مكررة + غياب caching موحد.

---

## 2) i18n

| Namespace | مفاتيح مستخدمة | ناقصة |
|-----------|----------------|-------|
| `custArch` | 57 | 0 ✅ |
| `empArch` | 33 | 0 ✅ |
| `inventory` | 177 | 1 (له fallback) ✅ |
| `inventoryArchive` | 62 | 0 ✅ |
| `hr` | 305 | **23** 🟠 |
| `attendance` | 246 | **27** 🟠 |
| `common` | 1 | 1 🟢 |
| `invoices` (customers tab) | 9 | 9 🟢 |

**+ أرشيف الفواتير:** hardcoded AR (لا i18n إطلاقاً) 🟠.

---

## 3) الصلاحيات في الواجهة

| الصفحة | نمط الصلاحيات | متوافق مع API؟ |
|--------|----------------|-----------------|
| Customers Archive | `canRestoreSingle/canBulkRestore/canPermanentDelete` | 🟠 CA-03 (تعارض) |
| Invoices Archive | `canManageArchive`/`canReopenArchive` | ✅ |
| Manager HR | route-gated (owner/admin/manager) | ✅ |
| Attendance | `canApproveLeaves` = OWNER/ADMIN/MANAGER/ACCOUNTANT | ✅ |
| Inventory | `isManagement` = OWNER/ADMIN/MANAGER | ✅ |

---

## 4) معالجة الأخطاء

- ✅ `getApiErrorMessage`/`loadErrorMessage`/`apiErrorDetail` تعالج `detail` (string/array).
- 🟡 **CA-05:** الاستعادة في Customers Archive لا تعرض `detail`.
- ✅ `secondaryError` في Attendance يفشل بأناقة (degradation).

---

## 5) Optimistic Locking (الواجهة)

- ✅ Inventory يرسل `version` مع كل تعديل (useInventoryForm).
- ✅ يعالج 409 (تعارض) برسالة.

---

## 6) الأداء

- ✅ debounce بحث (300-400ms).
- ✅ lazy expand (أرشيف الفواتير يجلب فواتير الشهر عند التوسيع فقط).
- ✅ stable empty fallbacks (تجنب update-depth loop) في Attendance/Inventory.
- 🟡 نداءات مكررة (StrictMode dev + جلب مباشر).

---

## 7) التوصيات (💡)

1. توحيد **React Query** (CA-06, IA-03, HR-01, INV-02).
2. إكمال **i18n** (X-I18N) + ترجمة أرشيف الفواتير (IA-02).
3. إصلاح **CA-03** (صلاحيات) + **CA-05** (رسائل).
4. 🟢 توحيد أدوات أخطاء API.

---

## 8) الحكم

> واجهات **نضجة ومتجاوبة ومتاحة**؛ المشاكل الرئيسيّة: **اتساق الجلب** و**اكتمال i18n**.
