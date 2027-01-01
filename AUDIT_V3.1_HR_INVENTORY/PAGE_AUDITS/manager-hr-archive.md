# Page Audit — أرشيف الموظفين (`/manager/hr/archive`) · ID: `HRA-*`

> **READ-ONLY.** لم يُعدَّل أي كود. جميع التوصيات تنتظر موافقتك (`APPROVAL.md`).
> وسوم: ✅ Verified · 🔷 Likely · 🧪 Needs Testing · 💡 Recommendation.

---

## 1) Page Identity

| الحقل | القيمة |
|-------|--------|
| المسار | `/manager/hr/archive` |
| الأدوار | `[...ROLES.OWNER, "MANAGER"]` = OWNER/ADMIN/MANAGER |
| المكوّن | `frontend/src/pages/manager/EmployeeArchive.tsx` (587 سطر) |
| العنوان | `أرشيف الموظفين` (h1، ✅ Verified live) |
| الوظيفة | عرض الموظفين المسترشفين (`status == resigned`)، بحث/فلترة بالسبب، استعادة، إرجاع للفريق. |
| الحالة الحية | 0 مؤرشف (فارغ)، 0 أخطاء، axe = 0. |

---

## 2) Dependency Map

```
EmployeeArchive.tsx
├── useEmployeesArchive() → /employees/archive?skip=&limit=
├── useEmployeeStats() → /employees/stats (رئيسية الأرقام)
├── useInvalidateEmployees()
├── features/hr/api/employees.ts → restoreEmployee()
├── features/hr/utils/helpers.ts (archiveReasonLabel, formatEmployeeDate, tenureBetween, normalizeEmployeeRecord)
├── features/hr ARCHIVE_REASON_VALUES
└── components: ConfirmDialog, EmptyState, PageHeader, Pagination
```

**Backend:** `endpoints/employees.py` → `GET /employees/archive` (L179), `POST /employees/{id}/restore` (L971).

---

## 3) Current State

- ✅ **يعمل وظيفياً:** قائمة مؤرشفين (أحدث رحيل أولاً)، بحث، فلترة بالسبب، استعادة مع ConfirmDialog، pagination.
- ✅ **Empty state** واضحة تشرح أن الأرشيف لمن تركوا العمل فقط.
- ✅ **sort** بالـ `archived_at` (غير المؤرخة في الآخر) + `X-Total-Count` للترقيم.
- 🟢 **HRA-01:** لا Explainer كافٍ لكيفية امتلاء الأرشيف.
- 🟢 **HRA-02:** لا تصدير للأرشيف.

---

## 4) UI/UX

**نقاط القوة:**
- ✅ RTL، جدول/كروت متجاوبة، مدة العمل (tenure) محسوبة.
- ✅ سبب الأرشفة معروض (أو «غير مسجل»).
- ✅ ConfirmDialog للاستعادة مع وصف.
- ✅ Empty state تعليمي.

**نقاط الضعف:**
- 🟢 لا رابط/توضيح «يُملأ الأرشيف من صفحة الفريق».
- 🟢 لا تصدير.
- 🟢 زر «العودة إلى الفريق» فقط (لا إجراءات جماعية).

---

## 5) Frontend

| البند | الحالة | مرجع |
|-------|--------|------|
| data | `useEmployeesArchive` (useApi hook) | L~40-60 |
| search/filter | client-side + server `q`/`reason` | L216-260 |
| restore | `restoreEmployee` + ConfirmDialog + `detail` error | L117-130 |
| pagination | `createPaginationState` + `X-Total-Count` | L561-570 |
| i18n | ✅ كل مفاتيح `empArch.*` موجودة (33/33) | فحص آلي |
| error handling | ✅ يعرض `detail` | L126-129 |

---

## 6) Backend

| Endpoint | Gate | الملاحظات |
|----------|------|-----------|
| `GET /employees/archive` | `require_view_employees` (admin/owner/manager/accountant) | L179-183؛ يفلتر `status in ["resigned"]` (L203-206) |
| `POST /employees/{id}/restore` | `require_manage_employees` (admin/owner/manager) | L971-976 |

**منطق:**
- ✅ `restore_employee_record` يعيد `status=active`، `is_active=True`، يمسح `archived_at/reason/by`، يعيد فتح login، audit atomic (L198-245).
- ✅ «suspended ليس مؤرشف» — موثق (L190-196).
- 🔷 **ملاحظة:** restore يعيد إلى `active` دائماً — لو كان الموظف «موقوف» قبل الاستبعاد سيعود نشطاً. 🧪 Needs Testing (هل هذا مقصود؟).

---

## 7) Database

- `employees` مع `status`, `archived_at`, `archive_reason`, `archived_by_user_id`.
- ✅ لا تغيير schema مطلوب.

---

## 8) Security

| البند | الحالة |
|-------|--------|
| Authentication | ✅ |
| Authorization | ✅ (قراءة=view_employees، استعادة=manage_employees) |
| Audit | ✅ restore يسجّل audit atomic |
| PII | ✅ لا تسريب في هذه الصفحة |

---

## 9) ERP Logic

- ✅ الأرشيف = سجل من تركوا العمل (لا يُحذف).
- ✅ الاستعادة تعيد المفاتيح (show_in_pos/booking) كما كانت.
- 🟢 **ERP:** الاستعادة إلى `active` دائماً قد تتجاهل «موقوف سابقاً» — ملاحظة HRA.

---

## 10) Redesign Level

**Level 1 — لمسات.** الصفحة بسيطة ونظيفة؛ تحسينات اختيارية.

---

## 11) Design A/B + Recommendation

| | **Design A (الحالي)** | **Design B (مقترح)** |
|---|----------------------|----------------------|
| Explainer | رسالة فارغة فقط | سطر «يُملأ عند أرشفة موظف» + رابط الفريق |
| تصدير | لا | تصدير Excel للأرشيف |
| استعادة | فردية | + تحديد جماعي (اختياري) |

**💡 التوصية: Design B** (لمسات خفيفة).

---

## 12) Features Proposal

1. 💡 Explainer + رابط لصفحة الفريق عند الفراغ.
2. 💡 تصدير الأرشيف.
3. 💡 استعادة جماعية (اختياري).

---

## 13) Before/After

| الجانب | Before | After (مقترح) |
|-------|--------|---------------|
| الفراغ | رسالة فقط | رسالة + رابط |
| تصدير | لا | نعم |

---

## 14) Scores /10

| البعد | الدرجة | ملاحظة |
|-------|--------|--------|
| الوظيفة | 8/10 | بسيط |
| UX | 8/10 | نظيف |
| الأداء | 9/10 | نداء واحد |
| الأمان | 9/10 | متين |
| i18n | 10/10 | كامل |
| Accessibility | 9/10 | axe 0 |
| **الإجمالي** | **8.6/10** | |

---

## 15) Prioritized Findings

| ID | أولوية | ملخص |
|----|--------|------|
| HRA-01 | 🟢 | لا Explainer لكيفية الامتلاء |
| HRA-02 | 🟢 | لا تصدير |
| HRA-03 | 🟢 | restore يعيد إلى active دائماً |

---

## 16) Implementation Impact

| التغيير | الملفات | الخطورة | التراجع |
|---------|---------|---------|----------|
| HRA-01 | `EmployeeArchive.tsx` (empty state) | منخفضة | git revert |
| HRA-02 | `EmployeeArchive.tsx` + exports | منخفضة | git revert |

---

## 17) Tests & Rollback

- 🧪 `test_employees_archive.py` موجود.
- 🧪 إضافة: restore لموظف «موقوف سابقاً» → النتيجة المتوقعة.
- **Rollback:** git revert.

---

## 18) Approval Required

> ⛔ **لم يُنفَّذ شيء.** الصفحة سليمة؛ أي تحسينات اختيارية (HRA-01/02/03) تحتاج موافقتك.
