# FINDINGS — سجل النتائج المُرتّب حسب الأولوية

> **READ-ONLY.** كل بند = وصمة دليل + مرجع + توصية. الأرقام `CA/IA/HR/HRA/ATT/INV-xx` تُستخدم في `APPROVAL.md`.
> الأولويات: 🔴 Critical · 🟠 High · 🟡 Medium · 🟢 Low.

---

## 🔴 Critical (يجب إصلاحها قبل أي شيء)

### CA-01 — تسريب PII في سجلات نشاط أرشيف العملاء
- **الوصف:** عند الاستعادة أو الحذف النهائي لعميل، يكتب الـ Backend **الاسم ورقم الهاتف** داخل `ActivityLog` و `audit_log` snapshot.
- **المرجع:** `backend/app/api/v1/endpoints/customers_archive.py` — restore ~L123-129، permanent delete ~L163-175، L191-197.
- **الأثر:** ضد GDPR/الامتثال؛ سجلات النشاط قد تُصدَّر أو تُ参加 تقارير.
- **التوصية:** استبدال PII بـ `customer_id` فقط (أو تجزئة)، مع الإبقاء على الـ actor والتاريخ.
- **الدليل:** ✅ Verified (كود).

### CA-02 — الحذف النهائي لا يتأكد أن العميل مؤرشف أصلاً
- **الوصف:** `permanent_delete_customer` (فردي) **لا يشترط** `customer.is_deleted == True`، بينما الحذف الجماعي والفردي للاستعادة يشترطانه.这意味着 owner/admin يمكنه حذف عميل **نشط** نهائياً عبر هذا الـ endpoint.
- **المرجع:** `customers_archive.py` — single permanent delete L147-198 (لا يوجد فحص `is_deleted`) مقابل bulk delete L285-288 و single restore L80-81.
- **الأثر:** حذف بيانات نشطة بالخطأ/سوء استخدام.
- **التوصية:** إضافة `if not customer.is_deleted: raise 409` قبل الحذف.
- **الدليل:** ✅ Verified (كود).

---

## 🟠 High

### CA-03 — تعارض صلاحيات UI/API في أرشيف العملاء
- **الوصف:**
  - `canRestoreSingle = ["owner","admin"]` لكن `restore_customer` يستخدم `require_archive_manager` (= admin/owner/**manager**) → المدير محجوب في UI رغم أن API يسمح.
  - `canBulkRestore = ["owner","admin","manager","cashier"]` لكن `bulk_restore_customers` يستخدم `require_archive_manager` → **الكاشير يرى الزر وسيتلقى 403**.
- **المرجع:** `frontend/src/pages/owner/CustomerArchive.tsx` L56-58 مقابل `customers_archive.py` L72 و `customers_bulk.py` L159.
- **التوصية:** توحيد البوابة: إما تضييق API إلى owner/admin، أو توسيع UI ليطابق `require_archive_manager` (owner/admin/manager) وإزالة cashier.
- **الدليل:** ✅ Verified (كود + route-registry).

### X-I18N — مفاتيح i18n ناقصة تُعرض كمفاتيح خام (عبر HR + Attendance)
- **الوصف:** **50+ مفتاح** مستخدم في الكود لكنه **غير موجود** في `owner.json` (ar/en) → يظهر نص خام مثل `hr.contractsSoonFilter`، `attendance.tabRecords`، `attendance.yesterdaySummary`، `attendance.statusAll`.
- **المرجع:** فحص آلي للمفاتيح المستخدمة مقابل `frontend/src/i18n/locales/{ar,en}/owner.json`:
  - **attendance:** 27 مفتاح ناقص (منها `tabRecords`, `tabFinancial`, `statusAll`, `yesterdaySummary`, `savedViews`, `exportCsv`, `noRecordsForFilter`, `correctPunch`, `removePunch`, `timelineTitle`, `lateMinutesLabel`…).
  - **hr:** 23 مفتاح ناقص (منها `contractsSoonFilter`, `savedViews`, `noSavedViews`, `exportCsv`, `documentState`, `bulkArchiveTitle/Desc/Failed`, `activityTitle`, `contractsHistory`, `compensationHistory`…).
  - **inventory:** 1 (`inventoryTable`) — لكن له `defaultValue` فآمن.
  - **common:** 1 (`common.delete`).
- **الأثر:** واجهة مكسورة لغوياً؛ أداية/احترافية.
- **التوصية:** إضافة المفاتيح الناقصة للـ ar/en (مع مترجمات إنجليزية)، وإضافة اختبار parity يمسك النقص في الـ CI.
- **الدليل:** ✅ Verified (live: المفاتيح الخام ظاهرة في `manager-hr` و `attendance`؛ + فحص آلي).

### IA-01 — كسر تباين لوني (WCAG serious) في أرشيف الفواتير
- **الوصف:** `axe` سجّل انتهاك `color-contrast` (impact: **serious**) على عقدتين: `.bg-warning-bg` و `.py-1.5 > span[dir="ltr"]` — على الأرجح شارة «مقفل»/نص مهلة إعادة الفتح.
- **المرجع:** `evidence/live/live-audit-summary.json` → `invoices-archive.axe`.
- **التوصية:** تفتيح/تغميق لون النص على خلفية `warning-bg` ليحقق 4.5:1.
- **الدليل:** ✅ Verified (axe live).

### IA-02 — نصوص عربية مكتوبة يدوياً (hardcoded) في أرشيف الفواتير
- **الوصف:** صفحات ومكونات أرشيف الفواتير **لا تستخدم i18n إطلاقاً**؛ النصوص عربية ثابتة → في وضع English تبقى عربية.
- **المرجع:** `pages/cashier/InvoiceArchive.tsx` (L83-110)، `features/invoice-archive/components/{ArchiveSummaryCards,ArchiveToolbar,CloseReopenDialogs,MonthArchiveRow}.tsx`، `hooks/useInvoiceArchive.ts` (L42-46 statusLabel).
- **التوصية:** نقل النصوص إلى `owner.json` (أو namespace `invoices`) بمفاتيح ar/en.
- **الدليل:** ✅ Verified (كود).

### ATT-01 — الحضور: مفاتيح ناقصة + تبويبات خام (يرتبط بـ X-I18N)
- **الوصف:** نفس مشكلة X-I18N لكن أوسع في هذه الصفحة: `attendance.tabRecords`, `attendance.tabFinancial`, `attendance.statusAll`, `attendance.yesterdaySummary`, `attendance.savedViews`, `attendance.exportCsv`, `attendance.noRecordsForFilter` كلها تظهر خام.
- **المرجع:** `features/attendance/utils/attendance.ts` L144-167 (تعريفات `labelKey`) + `components/AttendanceDashboardView.tsx` L101,189,194,347.
- **الدليل:** ✅ Verified (live).

---

## 🟡 Medium

### CA-04 — بطاقات إحصائية مكررة (نفس الرقم مرتين)
- **الوصف:** `statTotal` و `statSearchResults` كلاهما يعرض `totalCount` → عند البحث تتحول بطاقة «إجمالي الأرشيف» إلى «نتائج البحث» وت become مكررتين.
- **المرجع:** `CustomerArchive.tsx` L418-439.
- **التوصية:** جعل «إجمالي الأرشيف» ثابتاً (إجمالي غير مفلتر) و«نتائج البحث» = العدد المفلتر، أو دمج البطاقتين.
- **الدليل:** ✅ Verified (كود).

### CA-05 — رسالة استعادة تفقد تفاصيل الخطأ
- **الوصف:** `handleRestore` يعرض `custArch.restoreFailed` العام فقط، متجاهلاً `detail` من الـ Backend (مثل تعارض هاتف 409). مسارات الحذف/Bulk تعرض `detail`.
- **المرجع:** `CustomerArchive.tsx` L143-144 مقابل L165, L189, L225.
- **التوصية:** استخراج `detail` comme في المسارات الأخرى.
- **الدليل:** ✅ Verified (كود).

### CA-06 — نداءات جلب مكررة لأرشيف العملاء (3×)
- **الوصف:** `GET /customers/archive?limit=12&offset=0` يُطلق **3 مرات** عند التحميل.
- **المرجع:** `CustomerArchive.tsx` L82-126 (effect chain) + live evidence.
- **السبب المرجّح:** `fetchArchive` يعتمد على `t` (from `useTranslation`) الذي يتغير هويته بعد تهيئة i18n، + `React.StrictMode` يضاعف الـ effect في dev.
- **التوصية:** إزالة `t` من deps (استخدام ref) أو النقل إلى React Query؛ التحقق في build إنتاجي.
- **الدليل:** ✅ Verified (live: 3 نداءات) / 🔷 Likely (السبب).

### HR-01 — نداءات مكررة في صفحة HR
- **الوصف:** `/employees/expiring?days=15`، `/employees/departments`، `/employees/contracts-expiring?days=30` كل منها **مرتان**.
- **المرجع:** `HRManagement.tsx` L259-274 (useEffects بـ `[]` deps) + `useEmployeeDocuments`؛ live evidence.
- **السبب المرجّح:** `React.StrictMode` double-invoke في dev (لا يتكرر في الإنتاج).
- **التوصية:** Acceptable في dev؛ النقل إلى React Query مع `staleTime` يوحّد السلوك.
- **الدليل:** ✅ Verified (live) / 🔷 Likely (StrictMode).

### INV-01 — مرجع صورة 404 (بيانات يتيمة)
- **الوصف:** المنتج `id=6` («شامبو») له `image_url=/uploads/products/8111d20ac29947588defaed126b9084c.jpg` لكن **الملف غير موجود** على القرص (`backend/uploads/products/` غير موجود أصلاً) → console 404.
- **المرجع:** API probe حيّ + `ProductThumb.tsx` (يعالجها بـ `onError` fallback → لا كسر مرئي، لكن ضوضاء console).
- **التوصية:** تنظيف المراجع اليتيمة (migration/endpoint) أو إرجاع `image_url=null` عند فشل التحميل.
- **الدليل:** ✅ Verified (API probe + disk check).

### INV-02 — نداءات insights مكررة (2×)
- **الوصف:** `/products/insights?days=60&limit=4` مرتان.
- **المرجع:** `useInventoryInsights.ts` (useEffect + api.get مباشر، ليس React Query) + StrictMode.
- **التوصية:** النقل إلى React Query (dedupe) مثل بقية استعلامات المخزون.
- **الدليل:** ✅ Verified (live) / 🔷 Likely (StrictMode).

### IA-03 — نداء `/invoices/archive/monthly` مكرر (2×)
- **المرجع:** `useInvoiceArchive.ts` L96-116 + StrictMode.
- **التوصية:** React Query أو `useEffect` لمرة واحدة.
- **الدليل:** ✅ Verified (live).

### EMP-01 — `/payroll/expected-net` يعيد تقييد accountant إلى نفسه (سلوك كامن)
- **الوصف:** الـ endpoint gate = `require_any_staff`، لكن لغير owner/manager/admin يُستبدل `target_id` بملف المستخدم نفسه. صفحة `/manager/hr/:id` (management فقط) تستدعيه بـ `employee_id` → لو وصل accountant للصفحة سيعرض **راتبه هو** مُعنوناً كموظف آخر (بيانات خاطئة صامتة، ليس IDOR).
- **المرجع:** `backend/app/api/v1/endpoints/payroll.py` L424-447.
- **التوصية:** توثيق القصد أو إرجاع 403 صريح لغير المصرّح بدل إعادة التوجيه الصامت.
- **الدليل:** 🔷 Likely (كود؛ لم يُختبر بدور accountant حيّاً).

### INV-03 — إنشاء منتج متاحة لـ cashier/accountant (سياسة)
- **الوصف:** `POST /products` (إنشاء بكمية 0) gate = `require_cashier_manager_owner` **بدون** `_require_management`، بينما كل تعديلات المخزون الحساسة تتطلب management. سياسة `_inventory_common` تقول إن front-desk «تستلم توريد لكن لا تعدّل منتجات مخزّنة».
- **المرجع:** `products_catalog.py` L160-181 (لا `_require_management`) مقابل `products_stock.py` (كلها `_require_management`).
- **التوصية:** تأكيد القصد؛ إن كان الإنشاء قراراً إدارياً إضافة `_require_management`.
- **الدليل:** ✅ Verified (كود) / 🧪 Needs Testing (هل这是我们نتيجة مقصودة؟).

---

## 🟢 Low

### CA-07 — تعليق قديم في bulk archive
- **الوصف:** تعليقات `customers_bulk.py` تذكر «cashier/manager…» بينما البوابة الفعلية `require_archive_manager`.
- **التوصية:** تحديث التعليقات.
- **الدليل:** ✅ Verified (كود).

### HRA-01 — أرشيف الموظفين فارغ + لا Explainer كافٍ
- **الوصف:** الحالة فارغة (0 مؤرشف) برسالة جيدة، لكن لا رابط مباشر للفهم من أين يأتي الأرشيف.
- **التوصية:** إضافة سطر «يُملأ الأرشيف عند أرشفة موظف من صفحة الفريق».
- **الدليل:** ✅ Verified (live).

### ATT-02 — `month-register` يتطلب year/month (موثّق)
- **الوصف:** الـ endpoint يفشل 422 بدون `year`&`month`؛ الواجهة تمررهما بشكل صحيح (`month-register?year=2026&month=12`).
- **التوصية:** لا إجراء (ملاحظة توثيقية فقط).
- **الدليل:** ✅ Verified (live + كود).

### INV-04 — تسميات لوحات المخزون الفرعية
- **الوصف:** `InventoryTable` يستخدم `t("inventory.inventoryTable", { defaultValue: t("inventory.title") })` → آمن لأن المفتاح ناقص لكن له fallback.
- **التوصية:** إضافة المفتاح للنظافة.
- **الدليل:** ✅ Verified (كود).

### X-PERF — StrictMode double-fetch (dev فقط)
- **الوصف:** معظم النداءات المكررة (HR، attendance، inventory insights، invoices archive) سببها `React.StrictMode` في dev → **تختفي في الإنتاج**. استثناء: أرشيف العملاء (3×) قد يتكرر جزئياً في الإنتاج بسبب `t` في deps.
- **التوصية:** التحقق بـ `npm run build && preview`؛ إصلاح `t`-dependency في `CustomerArchive`.
- **الدليل:** 🔷 Likely (StrictMode معروف في `main.tsx` L25).

### X-A11Y — `axe` نظيف عدا invoices-archive
- **الوصف:** 5 من 6 صفحات: **0 violations**. invoices-archive: 1 (IA-01).
- **الدليل:** ✅ Verified (axe live).

---

## ملخص العدّ

| الخطورة | البنود |
|---------|--------|
| 🔴 Critical | 2 |
| 🟠 High | 5 (CA-03, X-I18N, IA-01, IA-02, ATT-01) |
| 🟡 Medium | 11 |
| 🟢 Low | 6 |
| **الإجمالي** | **24** |

> التفاصيل الكاملة لكل بند (18 قسماً) في تقارير الصفحات `PAGE_AUDITS/*.md`.
