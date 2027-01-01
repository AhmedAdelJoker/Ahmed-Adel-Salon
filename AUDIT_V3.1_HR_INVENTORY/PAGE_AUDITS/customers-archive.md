# Page Audit — أرشيف العملاء (`/owner/customers/archive`) · ID: `CA-*`

> **READ-ONLY.** لم يُعدَّل أي كود. جميع التوصيات تنتظر موافقتك (`APPROVAL.md`).
> وسوم: ✅ Verified · 🔷 Likely · 🧪 Needs Testing · 💡 Recommendation.

---

## 1) Page Identity

| الحقل | القيمة |
|-------|--------|
| المسار | `/owner/customers/archive` |
| الأدوار | `ROLES.CUSTOMERS_ARCHIVE = ["OWNER","ADMIN","MANAGER","ACCOUNTANT"]` (`route-registry.tsx`) |
| المكوّن | `frontend/src/pages/owner/CustomerArchive.tsx` (~700 سطر) |
| العنوان | `أرشيف العملاء` (h1، ✅ Verified live) |
| الوظيفة | عرض العملاء المحذوفين (`is_deleted == True`)، استعادتهم، أو حذفهم نهائياً، مع بحث وتصفح وتصدير. |
| الحالة الحية | 7 عملاء مؤرشفين، 0 أخطاء، 0 طلبات فاشلة، axe = 0 violations. ✅ Verified |

---

## 2) Dependency Map

```
CustomerArchive.tsx
├── useAuth() → role (gates الأزرار)
├── useTranslation("owner") + useTranslation("customers")
├── useSearchParams() → q, page (URL sync)
├── features/customers/
│   ├── CustomerScopeTabs (نشط/مؤرشف)
│   ├── CustomerDetailsDialog
│   ├── CustomerPagination
│   └── getTierInfo
├── features/operational-reports/SavedViewsMenu (kind="customers_archive")
├── services/exportService → /exports/customers/archive/excel
└── services/api → GET /customers/archive, POST /customers/{id}/restore,
                  DELETE /customers/{id}/permanent,
                  POST /customers/bulk/restore, DELETE /customers/bulk/permanent
```

**Backend:**
- `endpoints/customers_archive.py` — list/restore/permanent-delete (فردي).
- `endpoints/customers_bulk.py` — bulk archive/restore/permanent-delete.
- `endpoints/exports.py` — `/exports/customers/archive/excel` (يدعم `q`).

---

## 3) Current State

- ✅ **يعمل وظيفياً:** تحميل، بحث (خادمي، debounce 400ms)، تصفح، استعادة فردي/جماعي، حذف نهائي فردي/جماعي، تصدير Excel.
- ✅ **207 Multi-Status** للحذف الجماعي الجزئي (`{deleted, blocked:[{id,name,related_records}], detail}`) — الواجهة تعالجه (L203-216).
- 🔴 **CA-01:** PII (اسم+هاتف) يُسجَّل في `ActivityLog`/`audit_log` عند الاستعادة/الحذف.
- 🔴 **CA-02:** الحذف النهائي الفردي لا يتحقق من `is_deleted`.
- 🟠 **CA-03:** تعارض صلاحيات UI/API (restore single/bulk).
- 🟡 **CA-04/05/06:** بطاقات مكررة، رسالة خطأ عامة، 3 نداءات جلب.

---

## 4) UI/UX

**نقاط القوة:**
- ✅ RTL صحيح، `dir="rtl"`، تخطيط بطاقات واضح.
- ✅ بحث مع زر مسح، pagination، تحديد جماعي مع «تحديد الظاهر».
- ✅ Confirm dialogs لكل إجراء خطير (استعادة/حذف فردي/جماعي) مع نصوص مخصصة.
- ✅ `CustomerDetailsDialog` قابل للوصول.

**نقاط الضعف:**
- 🟡 **CA-04:** بطاقتا «إجمالي الأرشيف» و«نتائج البحث» تعرضان نفس `totalCount` → تكرار بصري ومعلوماتي.
- 🟡 **CA-05:** رسالة استعادة فاشلة عامة (`custArch.restoreFailed`) تفقد `detail` (مثل تعارض هاتف 409).
- 🟢 تسميات الأزرار واضحة (`استعادة`، `عرض تفاصيل`، `حذف … نهائياً`) مع aria-labels.

---

## 5) Frontend

| البند | الحالة | مرجع |
|-------|--------|------|
| manage state | `useState` متعددة + `useSearchParams` | L60-80 |
| data fetching | `api.get` مباشر (ليس React Query) | L82-106 |
| debounced search | `setTimeout` 400ms | L113-116 |
| URL sync | effect يزامن `q`/`page` | L119-126 |
| permissions | `canRestoreSingle/canBulkRestore/canPermanentDelete` | L56-58 |
| error handling | مختلط (بعضها يعرض `detail`، الاستعادة لا) | L143 vs L165/189/225 |
| i18n | ✅ كل مفاتيح `custArch.*` موجودة (57/57) | فحص آلي |

**🟡 CA-06 — نداءات مكررة (3×):** `fetchArchive` (useCallback) يعتمد على `[debouncedSearch, currentPage, t]`. الهويّة المتغيرة لـ `t` بعد تهيئة i18n + `StrictMode` (dev) → 3 نداءات. 💡 نقل إلى React Query أو إزالة `t` من deps. ✅ Verified (live) / 🔷 Likely (السبب).

---

## 6) Backend

| Endpoint | Gate | الملاحظات |
|----------|------|-----------|
| `GET /customers/archive` | `require_owner_or_manager` (admin/owner/manager/accountant) | L36؛ يفلتر `is_deleted == True` (L44) |
| `POST /customers/{id}/restore` | `require_archive_manager` (admin/owner/manager) | L72؛ يفحص `is_deleted` (L80) |
| `DELETE /customers/{id}/permanent` | `require_owner` (admin/owner) | L152؛ **لا يفحص `is_deleted`** 🔴 CA-02 |
| `POST /customers/bulk/restore` | `require_archive_manager` + `ensure_page_access("/customers")` | L159,162 |
| `DELETE /customers/bulk/permanent` | `require_owner` | L279؛ يفحص السجلات المرتبطة (207) |

**🔴 CA-01 — PII في السجلات:** restore يسجّل الاسم/الهاتف (~L123-129)، permanent delete يسجّل PII في `ActivityLog` (L169-175) و `audit_log` snapshot (L163-166,191-197). 💡 استبدال بـ `customer_id`/تجزئة. ✅ Verified.

---

## 7) Database

- الجدول: `customers` مع `is_deleted` (soft delete) + `deleted_at` + `deleted_by`.
- ✅ لا تغيير schema مطلوب للإصلاحات المقترحة.
- 🟢 مراجعة: فهرسة `is_deleted` للأداء (🧪 Needs Testing — لم تُقَس).

---

## 8) Security

| البند | الحالة |
|-------|--------|
| Authentication | ✅ مطلوب (كل الـ endpoints خلف `get_current_active_user`) |
| Authorization | 🟠 **CA-03:** UI/API غير متطابقين (restore/bulk) |
| 🔴 CA-02 | حذف نهائي لنشط عميل ممكن عبر API |
| 🔴 CA-01 | PII في سجلات التدقيق |
| IDOR | ✅ الـ endpoints تستخدم `customer_id` من المسار مع فحص الصلاحية |
| Rate limiting | 🟢 غير مطبّق على هذه المسارات (🧪) |

---

## 9) ERP Logic

- ✅ **Soft delete → Archive → Restore/Purge** دورة حياة صحيحة.
- ✅ الحذف الجماعي يتحقق من السجلات المرتبطة (فواتير/مدفوعات) ويمنع الحذف المرتجع (207).
- 🔴 **CA-02** يثقب الضمان «الأرشيف للعملاء المحذوفين فقط».
- 💡 **ERP:** «إجمالي الأرشيف» يجب أن يبقى إجماليّاً ثابتاً مستقلاً عن البحث (CA-04).

---

## 10) Redesign Level

**Level 2 — تحسين/تنظيف (ليست إعادة بناء).** الصفحة بنية صحيحة بصرياً ووظيفياً؛ المطلوب إصلاح ثغرات + تنظيف UX (بطاقات، رسائل خطأ، نداءات).

---

## 11) Design A/B + Recommendation

| | **Design A (الحالي)** | **Design B (مقترح)** |
|---|----------------------|----------------------|
| البطاقات | 3 بطاقات (إجمالي/محدد/نتائج البحث) — إجمالي ونتائج مكرران | بطاقتان: «إجمالي الأرشيف» (ثابت) + «المحدد»؛ «نتائج البحث» كسطر نصي تحت البحث |
| رسائل الخطأ | مختلطة | توحيد: عرض `detail` دائماً + fallback مترجم |
| الجلب | api مباشر + 3 نداءات | React Query مع dedupe + `staleTime` |
| الصلاحيات | أزرار معطلة جزئياً | توحيد مع بوابة API + tooltip يشرح السبب |

**💡 التوصية: Design B** (أقل تغيير، أعلى قيمة: يزيل التكرار + يحسّن الوضوح + يوحّد الصلاحيات).

---

## 12) Features Proposal

1. 💡 **عمود «حذف بواسطة»** موجود بالفعل — إضافة tooltip بالتاريخ/الدور.
2. 💡 **فلترة بالسبب/النطاق** (إن وُجد `delete_reason`).
3. 💡 **تصدير مع الأعمدة المختارة** (اختياري).
4. 💡 **إشعار عند استعادة عميل مرتبط بحجز قادم** (ERP linkage).

---

## 13) Before/After

| الجانب | Before | After (مقترح) |
|-------|--------|---------------|
| بطاقات الإحصاء | «إجمالي» = «نتائج البحث» (مكرر) | «إجمالي» ثابت + «نتائج البحث» نصي |
| استعادة فاشلة | رسالة عامة | رسالة `detail` محددة |
| نداءات التحميل | 3× | 1× (React Query) |
| صلاحيات | تعارض UI/API | متطابقة |
| سجلات التدقيق | PII | `customer_id` فقط |
| حذف نهائي | بدون فحص `is_deleted` | يفحص ويرفض 409 |

---

## 14) Scores /10

| البعد | الدرجة | ملاحظة |
|-------|--------|--------|
| الوظيفة | 8/10 | يعمل، مع ثغرتين |
| UX | 7/10 | تكرار بطاقات + رسائل |
| الأداء | 6/10 | 3 نداءات مكررة |
| الأمان | 5/10 | CA-01/02/03 |
| i18n | 10/10 | كامل |
| Accessibility | 9/10 | axe 0 violations |
| **الإجمالي** | **7.2/10** | |

---

## 15) Prioritized Findings

| ID | أولوية | ملخص |
|----|--------|------|
| CA-01 | 🔴 | PII في سجلات التدقيق |
| CA-02 | 🔴 | حذف نهائي بدون فحص `is_deleted` |
| CA-03 | 🟠 | تعارض صلاحيات UI/API |
| CA-04 | 🟡 | بطاقات إحصائية مكررة |
| CA-05 | 🟡 | رسالة استعادة تفقد التفاصيل |
| CA-06 | 🟡 | 3 نداءات جلب مكررة |
| CA-07 | 🟢 | تعليقات قديمة في bulk |

---

## 16) Implementation Impact

| التغيير | الملفات | الخطورة | التراجع |
|---------|---------|---------|----------|
| CA-01 PII | `customers_archive.py` | متوسطة (يغير شكل السجل) | git revert |
| CA-02 فحص is_deleted | `customers_archive.py` | منخفضة | git revert |
| CA-03 صلاحيات | `CustomerArchive.tsx` و/أو `customers_bulk.py` | متوسطة | git revert |
| CA-04 بطاقات | `CustomerArchive.tsx` | منخفضة | git revert |
| CA-05 رسالة خطأ | `CustomerArchive.tsx` | منخفضة | git revert |
| CA-06 React Query | `CustomerArchive.tsx` | متوسطة | git revert |

**لا تغيير في API contracts العامة** (ما عدا CA-02 يضيف 409 لحالة حافة).

---

## 17) Tests & Rollback

- 🧪 **اختبارات مقترحة:** `test_customers_archive.py` → (أ) restore يسجّل بلا PII، (ب) permanent delete يرفض نشط بـ 409، (ج) bulk restore مع manager ينجح/مع cashier يُرفض.
- 🧪 **اختبار UI:** playwright → نداء `/customers/archive` مرة واحدة.
- **Rollback:** كل التغييرات في ملفات مصدر → `git revert` آمن؛ لا migration.

---

## 18) Approval Required

> ⛔ **لم يُنفَّذ شيء.** لإصلاح هذه الصفحة، وافق على البنود المطلوبة (مثلاً «CA-01 + CA-02 + CA-03»).
> نوصي بالأولوية: **CA-01, CA-02, CA-03** (أمان/صلاحيات) ثم **CA-04, CA-05, CA-06** (UX/أداء).
